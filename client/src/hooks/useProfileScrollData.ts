import { useCallback, useEffect, useRef, useState } from 'react'
import { sortCareer } from '@/lib/utils'
import { supabase } from '@/lib/supabase'
import { logger } from '@/lib/logger'
import type { Database } from '@/lib/database.types'
import { changeProfilePosts, onPostChange } from '@/lib/postChanges'
import type { UserPostFeedItem } from '@/types/homeFeed'

/**
 * Data for the phone profile long scroll (Figma 03 Player › Profile own /
 * public). One hook, one round of parallel reads, plain state — the
 * dashboard test tree has no QueryClient, and each section shows only a
 * preview (the number in the stats strip opens the complete collection).
 *
 * Every read is fenced by the same RLS the full tabs use: a visitor who
 * may not see recruiters-only full matches simply gets no rows.
 */

export type ScrollVideo = {
  id: string
  title: string
  kind: 'highlight' | 'full_match' | 'reel'
  visibility: string | null
  status: string | null
  durationSeconds: number | null
}

export type ScrollFullGameLink = Database['public']['Tables']['player_full_game_videos']['Row']

export type ScrollCareerEntry = {
  id: string
  entryType: string | null
  clubName: string
  positionRole: string | null
  divisionLeague: string | null
  locationCity: string | null
  locationCountry: string | null
  startDate: string | null
  endDate: string | null
  years: string | null
  representedLevel: string | null
  representedCountryId: number | null
  worldClub: { id: string; club_name: string; avatar_url: string | null; flag: string | null } | null
  /** D4: created by confirm_signing (server-set) — shows the "Signed through Hockia" pill. */
  signedViaHockia: boolean
}

export type ScrollPhoto = { id: string; url: string; caption: string | null; createdAt?: string | null }

export type ProfileScrollData = {
  loading: boolean
  highlights: ScrollVideo[]
  fullMatches: ScrollVideo[]
  fullGameLinks: ScrollFullGameLink[]
  reels: ScrollVideo[]
  career: ScrollCareerEntry[]
  photos: ScrollPhoto[]
  photoCount: number
  posts: UserPostFeedItem[]
  postCount: number
  refresh: () => void
}

const EMPTY: Omit<ProfileScrollData, 'loading' | 'refresh'> = {
  highlights: [], fullMatches: [], fullGameLinks: [], reels: [], career: [], photos: [], photoCount: 0, posts: [], postCount: 0,
}

/** A stored career row with its joined club, the shape both career reads select. */
export type CareerRow = Database['public']['Tables']['career_history']['Row'] & {
  world_club: { id: string; club_name: string; avatar_url: string | null; country: { flag_emoji: string | null } | null } | null
}

// One minute of memory per profile: crossing the phone/desktop breakpoint (or
// coming back from a leaf) remounts this tree, and that must not refetch.
const TTL = 60_000
const cache = new Map<string, { at: number; data: typeof EMPTY; careerRows: CareerRow[] }>()
onPostChange((postId, change) => cache.forEach((hit) => { hit.data = changeProfilePosts(hit.data, postId, change) }))
/** The profile previews this many career entries; the Career screen reads them all. */
const CAREER_PREVIEW = 4

const editListeners = new Map<string, Set<() => void>>()

/**
 * The profile's content changed (career, photos, videos): drop the copy and
 * tell any profile still on screen. On the phone the profile stays mounted
 * under a pushed sub-screen (PushStack), so it never re-reads by itself.
 */
export function clearProfileScrollCache(profileId: string) {
  cache.delete(profileId)
  editListeners.get(profileId)?.forEach((on) => on())
}

/** Run `on` after an edit to this profile's content. Edits in a row (several photos) count once. */
export function useProfileEdited(profileId: string | null | undefined, on: () => void) {
  const latest = useRef(on)
  useEffect(() => { latest.current = on })
  useEffect(() => {
    if (!profileId) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const edited = () => { clearTimeout(timer); timer = setTimeout(() => latest.current(), 150) }
    const set = editListeners.get(profileId) ?? new Set<() => void>()
    editListeners.set(profileId, set.add(edited))
    return () => {
      clearTimeout(timer)
      set.delete(edited)
      if (set.size === 0 && editListeners.get(profileId) === set) editListeners.delete(profileId)
    }
  }, [profileId])
}

/**
 * The career rows the profile already read, for the Career screen to show
 * while it reads the full timeline. Past the TTL they still count: the caller
 * always refetches. `partial` = the preview was cut, there may be more. Null
 * when nothing was loaded (or the read failed), never another profile's rows.
 */
export function peekCareerRows(profileId: string): { rows: CareerRow[]; partial: boolean } | null {
  const rows = cache.get(profileId)?.careerRows ?? []
  return rows.length > 0 ? { rows, partial: rows.length >= CAREER_PREVIEW } : null
}

export function useProfileScrollData(profileId: string | null | undefined, enabled = true): ProfileScrollData {
  const fresh = (id: string | null | undefined) => {
    const hit = id ? cache.get(id) : undefined
    return hit && Date.now() - hit.at < TTL ? hit.data : null
  }
  const [data, setData] = useState(() => fresh(profileId) ?? EMPTY)
  const [loading, setLoading] = useState(Boolean(profileId) && enabled && !fresh(profileId))
  const [nonce, setNonce] = useState(0)
  const refresh = useCallback(() => {
    if (profileId) cache.delete(profileId)
    setNonce((n) => n + 1)
  }, [profileId])
  useProfileEdited(enabled ? profileId : null, refresh)
  useEffect(() => onPostChange((postId, change) => setData((d) => changeProfilePosts(d, postId, change))), [])
  // Whose content is on screen: a re-read of it is quiet, with no placeholders.
  const shownFor = useRef(fresh(profileId) ? profileId : null)

  useEffect(() => {
    if (!profileId || !enabled) return
    const hit = cache.get(profileId)
    if (hit && Date.now() - hit.at < TTL) { shownFor.current = profileId; setData(hit.data); setLoading(false); return }
    let cancelled = false
    const quiet = shownFor.current === profileId
    if (!quiet) setLoading(true)
    void (async () => {
      const [videos, links, career, photos, photoCount, posts] = await Promise.all([
        supabase
          .from('player_videos')
          .select('id, title, kind, visibility, status, duration_seconds, created_at, display_order')
          .eq('user_id', profileId)
          .in('kind', ['highlight', 'full_match', 'reel'])
          .order('display_order', { ascending: false })
          .order('created_at', { ascending: false }),
        supabase
          .from('player_full_game_videos')
          .select('*')
          .eq('user_id', profileId)
          .order('match_date', { ascending: false, nullsFirst: false })
          .limit(6),
        supabase
          .from('career_history')
          .select('*, world_club:world_clubs!career_history_world_club_id_fkey(id, club_name, avatar_url, country:countries(flag_emoji))')
          .eq('user_id', profileId)
          // Current entries (no end date) first, then by end date: compareCareer in lib/utils.
          .order('end_date', { ascending: false, nullsFirst: true })
          .order('start_date', { ascending: false, nullsFirst: false })
          .order('display_order', { ascending: false })
          .limit(CAREER_PREVIEW),
        supabase
          .from('gallery_photos')
          .select('id, photo_url, caption, created_at')
          .eq('user_id', profileId)
          .order('order_index', { ascending: false })
          .limit(6),
        supabase.from('gallery_photos').select('id', { count: 'exact', head: true }).eq('user_id', profileId),
        supabase.rpc('get_profile_posts', { p_profile_id: profileId, p_limit: 6, p_offset: 0 }),
      ])
      if (cancelled) return
      for (const r of [videos, links, career, photos, photoCount, posts]) {
        if (r && 'error' in r && r.error) logger.debug('[useProfileScrollData] read failed', r.error)
      }
      // A failed quiet re-read keeps what is on screen instead of emptying it.
      if (quiet && [videos, links, career, photos, photoCount, posts].some((r) => r && 'error' in r && r.error)) return
      const allVideos = ((videos.data ?? []) as Array<{ id: string; title: string; kind: string; visibility: string | null; status: string | null; duration_seconds: number | null }>)
        .filter((v) => v.status === 'ready' || v.status === null)
        .map<ScrollVideo>((v) => ({ id: v.id, title: v.title, kind: v.kind as ScrollVideo['kind'], visibility: v.visibility, status: v.status, durationSeconds: v.duration_seconds }))
      const careerRows = sortCareer((career.data ?? []) as unknown as CareerRow[])
      const postsPayload = (posts.data ?? null) as { items?: UserPostFeedItem[]; total?: number } | null
      const next = {
        highlights: allVideos.filter((v) => v.kind === 'highlight'),
        fullMatches: allVideos.filter((v) => v.kind === 'full_match'),
        fullGameLinks: (links.data ?? []) as ScrollFullGameLink[],
        reels: allVideos.filter((v) => v.kind === 'reel'),
        career: careerRows.map((r) => ({
          id: r.id,
          entryType: r.entry_type,
          clubName: r.club_name,
          positionRole: r.position_role,
          divisionLeague: r.division_league,
          locationCity: r.location_city,
          locationCountry: r.location_country,
          startDate: r.start_date,
          endDate: r.end_date,
          years: r.years,
          representedLevel: r.represented_level,
          representedCountryId: r.represented_country_id,
          worldClub: r.world_club ? { id: r.world_club.id, club_name: r.world_club.club_name, avatar_url: r.world_club.avatar_url, flag: r.world_club.country?.flag_emoji ?? null } : null,
          signedViaHockia: r.signed_via_hockia === true,
        })),
        photos: ((photos.data ?? []) as Array<{ id: string; photo_url: string; caption: string | null; created_at?: string | null }>).map((p) => ({ id: p.id, url: p.photo_url, caption: p.caption, createdAt: p.created_at ?? null })),
        photoCount: photoCount.count ?? 0,
        posts: Array.isArray(postsPayload?.items) ? postsPayload!.items : [],
        postCount: postsPayload?.total ?? 0,
      }
      cache.set(profileId, { at: Date.now(), data: next, careerRows })
      shownFor.current = profileId
      setData(next)
      setLoading(false)
    })().catch((err) => {
      logger.debug('[useProfileScrollData] failed', err)
      if (!cancelled) setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [profileId, enabled, nonce])

  return { ...data, loading, refresh }
}
