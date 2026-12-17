import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/lib/auth'
import { logger } from '@/lib/logger'
import { getImageUrl } from '@/lib/imageUrl'
import { extractCrestColors, type CrestColors } from '@/lib/crestColor'
import { isCurrentPalette, type CrestPalette } from '@/lib/crestPalette'
import { createTickBatcher } from '@/lib/tickBatcher'

/**
 * Crest colour + palette per club (Community club cards, home role covers,
 * Opportunities v2 generated covers). ONE extractor (lib/crestPalette.ts)
 * gives both from one canvas pass.
 *
 * 1. Stored: one read of club_crest_colors for the clubs on screen.
 * 2. Missing, stale (the club changed its crest) or palette older than the
 *    extractor: worked out on the phone from the crest image, cached for the
 *    session. When the viewer IS that club, the result is saved so nobody has
 *    to compute it again — and only then (write guard), so a view never
 *    rewrites a row that is already current.
 * 3. Nothing usable → null: cards keep the brand purple, covers the Hockia
 *    violet fallback (coverBackground(null)).
 */
type Club = { id: string; avatar_url: string | null }
type Stored = { url: string; color: string; palette: CrestPalette | null }

/**
 * Colours worked out on this phone, kept across launches (localStorage), so a
 * club without a stored row is computed once per device, not on every open:
 * the cover used to show the Hockia violet for ~2.5 s and then switch to the
 * club's colours (simulator, 2026-11-28). Keyed by crest URL, so a new crest
 * is a new entry; the palette version is checked again on read.
 */
const STORAGE_KEY = 'hockia-crest-colors-v1'
const STORAGE_MAX = 300
function loadSaved(): Map<string, CrestColors> {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(STORAGE_KEY)
    const parsed = raw ? (JSON.parse(raw) as Array<[string, CrestColors]>) : []
    return new Map(parsed.filter(([, c]) => c && typeof c.color === 'string' && isCurrentPalette(c.palette)))
  } catch {
    return new Map()
  }
}
function persist(map: Map<string, CrestColors | null>): void {
  try {
    const entries = [...map].filter((e): e is [string, CrestColors] => e[1] !== null).slice(-STORAGE_MAX)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries))
  } catch { /* private mode or full: the session cache still works */ }
}
const computed = new Map<string, CrestColors | null>(loadSaved())
function remember(url: string, colors: CrestColors | null): void {
  computed.set(url, colors)
  if (colors) persist(computed)
}

/** Stored rows for the clubs asked for in the same tick, in one `.in()` read. */
const crestRowsBatcher = createTickBatcher<Stored>(async (ids) => {
  const { data, error } = await supabase.from('club_crest_colors').select('profile_id, crest_url, color, palette').in('profile_id', ids)
  if (error) throw error
  return new Map((data ?? []).map((r) => [r.profile_id, { url: r.crest_url, color: r.color, palette: isCurrentPalette(r.palette) ? r.palette : null }]))
}, { max: 100 })

/** Save a club's own crest colour + palette (crest upload, or self-heal on view). */
export async function saveOwnCrestColor(profileId: string, crestUrl: string, colors: CrestColors): Promise<void> {
  const { error } = await supabase
    .from('club_crest_colors')
    .upsert({ profile_id: profileId, crest_url: crestUrl, color: colors.color, palette: colors.palette, updated_at: new Date().toISOString() })
  if (error) logger.debug('[useClubCrestColors] save failed', error)
}

/** After a crest upload: pick the colours from the file itself (no network) and save them. */
export function rememberCrestColor(profileId: string, crestUrl: string, file: Blob): void {
  void extractCrestColors(file).then((colors) => {
    remember(crestUrl, colors)
    if (colors) void saveOwnCrestColor(profileId, crestUrl, colors)
  })
}

function needsCompute(row: Stored | undefined, crestUrl: string): boolean {
  return !row || row.url !== crestUrl || !isCurrentPalette(row.palette)
}

function useCrestColorRows(clubs: Club[]): { withCrest: Club[]; stored: Map<string, Stored> | undefined; viewerId: string | null } {
  const viewerId = useAuthStore((s) => s.user?.id ?? null)
  const withCrest = useMemo(() => clubs.filter((c) => c.avatar_url), [clubs])
  const ids = useMemo(() => withCrest.map((c) => c.id).sort(), [withCrest])

  const { data: stored } = useQuery({
    queryKey: ['club-crest-colors', ids],
    enabled: ids.length > 0,
    staleTime: 10 * 60_000,
    placeholderData: (previous) => previous,
    // Through the tick batcher: every card on screen asks for its own club,
    // and they share one club_crest_colors read (N+1 on Home, 2026-10-21).
    queryFn: async () => {
      try {
        const rows = await Promise.all(ids.map((id) => crestRowsBatcher.load(id)))
        const out = new Map<string, Stored>()
        ids.forEach((id, i) => {
          const row = rows[i]
          if (!row) return
          out.set(id, row)
          // Keep stored colours on the device too: on the next launch the
          // cover has them before this read returns (the violet flash,
          // 2026-11-28).
          if (row.palette && !computed.has(row.url)) remember(row.url, { color: row.color, palette: row.palette })
        })
        return out
      } catch (error) {
        logger.debug('[useClubCrestColors] read failed', error)
        return new Map<string, Stored>()
      }
    },
  })

  const [, bump] = useState(0)
  useEffect(() => {
    if (!stored) return
    let cancelled = false
    const todo = withCrest.filter((c) => needsCompute(stored.get(c.id), c.avatar_url as string) && !computed.has(c.avatar_url as string))
    if (todo.length === 0) return
    // In parallel: one at a time, the club on the featured card could wait
    // for every crest before it.
    void Promise.all(todo.map(async (club) => {
      const url = club.avatar_url as string
      const colors = await extractCrestColors(getImageUrl(url, 'avatar-md') ?? url)
      remember(url, colors)
      if (colors && viewerId === club.id) void saveOwnCrestColor(club.id, url, colors)
      if (!cancelled) bump((n) => n + 1)
    }))
    return () => { cancelled = true }
  }, [stored, withCrest, viewerId])

  return { withCrest, stored, viewerId }
}

/** No entry while a club's colour is still being read; null when its crest gives none. */
export function useClubCrestColors(clubs: Club[]): Map<string, string | null> {
  const { withCrest, stored } = useCrestColorRows(clubs)
  const out = new Map<string, string | null>()
  for (const c of withCrest) {
    const url = c.avatar_url as string
    const row = stored?.get(c.id)
    if (row && row.url === url) out.set(c.id, row.color)
    else if (computed.has(url)) out.set(c.id, computed.get(url)?.color ?? null)
  }
  return out
}

/** Same rows, the palette side: null when none is usable (→ coverBackground(null)). */
export function useClubCrestPalettes(clubs: Club[]): Map<string, CrestPalette | null> {
  const { withCrest, stored } = useCrestColorRows(clubs)
  const out = new Map<string, CrestPalette | null>()
  for (const c of withCrest) {
    const row = stored?.get(c.id)
    out.set(c.id, row && row.url === c.avatar_url && row.palette ? row.palette : computed.get(c.avatar_url as string)?.palette ?? null)
  }
  return out
}

/**
 * Directory clubs (world_clubs): the same palette, read from
 * world_club_crest_colors. Clients never write it (admins backfill through
 * /admin/world); a missing or stale row is computed here for the session.
 */
type WorldClub = { id: string; avatar_url: string | null }
const worldComputed = new Map<string, CrestColors | null>()

export function useWorldClubCrestPalettes(clubs: WorldClub[]): Map<string, CrestPalette | null> {
  const withCrest = useMemo(() => clubs.filter((c) => c.avatar_url), [clubs])
  const ids = useMemo(() => withCrest.map((c) => c.id).sort(), [withCrest])
  const { data: stored } = useQuery({
    queryKey: ['world-club-crest-colors', ids],
    enabled: ids.length > 0,
    staleTime: 10 * 60_000,
    placeholderData: (previous) => previous,
    queryFn: async () => {
      const { data, error } = await supabase.from('world_club_crest_colors').select('world_club_id, crest_url, palette').in('world_club_id', ids)
      if (error) {
        logger.debug('[useWorldClubCrestPalettes] read failed', error)
        return new Map<string, { url: string; palette: CrestPalette | null }>()
      }
      return new Map((data ?? []).map((r) => [r.world_club_id, { url: r.crest_url, palette: isCurrentPalette(r.palette) ? r.palette : null }]))
    },
  })
  const [, bump] = useState(0)
  useEffect(() => {
    if (!stored) return
    let cancelled = false
    const todo = withCrest.filter((c) => { const row = stored.get(c.id); return (!row || row.url !== c.avatar_url || !row.palette) && !worldComputed.has(c.avatar_url as string) })
    if (todo.length === 0) return
    void (async () => {
      for (const club of todo) {
        const url = club.avatar_url as string
        worldComputed.set(url, await extractCrestColors(getImageUrl(url, 'avatar-md') ?? url))
        if (!cancelled) bump((n) => n + 1)
      }
    })()
    return () => { cancelled = true }
  }, [stored, withCrest])
  const out = new Map<string, CrestPalette | null>()
  for (const c of withCrest) {
    const row = stored?.get(c.id)
    out.set(c.id, row && row.url === c.avatar_url && row.palette ? row.palette : worldComputed.get(c.avatar_url as string)?.palette ?? null)
  }
  return out
}
