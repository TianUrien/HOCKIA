import { useMemo } from 'react'
import type { CrestPalette } from '@/lib/crestPalette'
import { useLinkedWorldClub } from '@/hooks/useLinkedWorldClub'
import { useClubCrestPalettes, useWorldClubCrestPalettes } from '@/hooks/useClubCrestColors'

export interface OwnerCrest {
  /** The crest the publisher's roles wear: the club's own, or the directory club a coach recruits for. */
  crestUrl: string | null
  palette: CrestPalette | null
  clubName: string | null
  /**
   * The country of the directory club a coach is linked to. `undefined` while
   * it is still being read or the read failed, `null` when there is no linked
   * club or the club was read and has no country: a role's place is only decided once this is known.
   */
  clubCountryId?: number | null
}

type Owner = { id: string; role?: string | null; avatar_url?: string | null; full_name?: string | null; current_world_club_id?: string | null; current_club?: string | null } | null | undefined

/**
 * The publisher's crest + palette for generated covers on the recruiter
 * screens (O4 preview, O5 role cards, O6 applicants header, O8 first run).
 * A club = its own crest; a coach who recruits = the directory club they
 * recruit for (their face is never a cover). No crest → Hockia violet.
 */
export function useOwnerCrest(owner: Owner): OwnerCrest {
  const isCoach = owner?.role === 'coach'
  const worldClubId = isCoach ? owner?.current_world_club_id ?? null : null
  const { data: worldClub, isSuccess: clubRead } = useLinkedWorldClub(worldClubId)
  const clubs = useMemo(() => (owner && !isCoach ? [{ id: owner.id, avatar_url: owner.avatar_url ?? null }] : []), [owner, isCoach])
  const worldClubs = useMemo(() => (worldClubId ? [{ id: worldClubId, avatar_url: worldClub?.avatar_url ?? null }] : []), [worldClubId, worldClub?.avatar_url])
  const profilePalettes = useClubCrestPalettes(clubs)
  const worldPalettes = useWorldClubCrestPalettes(worldClubs)
  if (!owner) return { crestUrl: null, palette: null, clubName: null }
  if (isCoach) {
    // Known only once the club was read: still loading and a failed read both stay
    // undefined, so the place is left empty instead of falling back to where the coach lives.
    const clubCountryId = !worldClubId ? null : clubRead ? worldClub?.country_id ?? null : undefined
    return { crestUrl: worldClub?.avatar_url ?? null, palette: worldClubId ? worldPalettes.get(worldClubId) ?? null : null, clubName: worldClub?.club_name ?? owner.current_club ?? null, clubCountryId }
  }
  return { crestUrl: owner.avatar_url ?? null, palette: profilePalettes.get(owner.id) ?? null, clubName: owner.full_name ?? null }
}
