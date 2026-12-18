import { useCallback, useEffect, useMemo, useState } from 'react'
import { sortCareer } from '@/lib/careerOrder'
import { supabase } from '@/lib/supabase'
import { logger } from '@/lib/logger'
import type { Database } from '@/lib/database.types'
import { clearProfileScrollCache, peekCareerRows, type CareerRow as Row } from '@/hooks/useProfileScrollData'

/**
 * The complete career timeline (Figma Career — own / public). Same query
 * and order the profile preview and the legacy Journey tab use — newest
 * first — so the three surfaces can never disagree. Opened from a profile it
 * starts with the entries that profile already loaded and refreshes quietly.
 */
export type CareerHistoryRow = Database['public']['Tables']['career_history']['Row']

export type CareerTimelineEntry = {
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
  highlights: string[]
  representedCountryId: number | null
  crestUrl: string | null
  clubFlag: string | null
  /** D4: created by confirm_signing (server-set) — shows the "Signed through Hockia" pill. */
  signedViaHockia: boolean
  /** The stored row — what the Career entry editor loads. */
  row: CareerHistoryRow
}

/** The editor writes the row back — the joined club must not ride along. */
function stripJoin(r: Row): CareerHistoryRow {
  const copy: Partial<Row> = { ...r }
  delete copy.world_club
  return copy as CareerHistoryRow
}

function toEntry(r: Row): CareerTimelineEntry {
  return {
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
    highlights: Array.isArray(r.highlights) ? r.highlights.filter((h): h is string => typeof h === 'string' && h.trim().length > 0) : [],
    representedCountryId: r.represented_country_id,
    crestUrl: r.world_club?.avatar_url ?? null,
    clubFlag: r.world_club?.country?.flag_emoji ?? null,
    signedViaHockia: r.signed_via_hockia === true,
    row: stripJoin(r),
  }
}

const NO_ENTRIES: CareerTimelineEntry[] = []

/** Tagged with its profile, so a profile switch can never show the last one's entries. */
type Timeline = { profileId: string; entries: CareerTimelineEntry[]; partial: boolean; failed: boolean }

function fromProfile(profileId: string | null | undefined): Timeline | null {
  const loaded = profileId ? peekCareerRows(profileId) : null
  return profileId && loaded ? { profileId, entries: loaded.rows.map(toEntry), partial: loaded.partial, failed: false } : null
}

export function useCareerTimeline(profileId: string | null | undefined) {
  const [stored, setStored] = useState<Timeline | null>(null)
  const [nonce, setNonce] = useState(0)
  const seed = useMemo(() => fromProfile(profileId), [profileId])
  const timeline = stored && stored.profileId === profileId ? stored : seed

  // After an edit: the profile's copy is out of date too.
  const refresh = useCallback(() => {
    if (profileId) clearProfileScrollCache(profileId)
    setNonce((n) => n + 1)
  }, [profileId])

  useEffect(() => {
    if (!profileId) return
    let cancelled = false
    void (async () => {
      const { data, error } = await supabase
        .from('career_history')
        .select('*, world_club:world_clubs!career_history_world_club_id_fkey(id, club_name, avatar_url, country:countries(flag_emoji))')
        .eq('user_id', profileId)
        .order('start_date', { ascending: false, nullsFirst: false })
        .order('display_order', { ascending: false })
      if (cancelled) return
      if (error) {
        logger.error('[useCareerTimeline] failed', error)
        // Keep what is on screen; the screen says the rest did not load.
        setStored((s) => {
          const shown = s?.profileId === profileId ? s : seed
          return { profileId, entries: shown?.entries ?? [], partial: shown?.partial ?? false, failed: true }
        })
        return
      }
      setStored({ profileId, entries: sortCareer((data ?? []) as unknown as Row[]).map(toEntry), partial: false, failed: false })
    })()
    return () => { cancelled = true }
  }, [profileId, nonce, seed])

  return {
    entries: timeline?.entries ?? NO_ENTRIES,
    /** Nothing to show yet. A refresh over loaded entries is quiet. */
    loading: Boolean(profileId) && !timeline,
    failed: timeline?.failed ?? false,
    /** Only the profile's preview so far; there may be more entries. */
    partial: timeline?.partial ?? false,
    refresh,
  }
}
