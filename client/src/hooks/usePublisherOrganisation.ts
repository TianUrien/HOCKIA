import { useAuthStore } from '@/lib/auth'
import { useLinkedWorldClub } from '@/hooks/useLinkedWorldClub'
import { publisherOrganisation, type OrganisationRole, type PublisherOrganisation } from '@/lib/coachRoles'

/**
 * The organisation a role's publisher recruits for, for the sheets that name
 * it (offer, mark as signed, invite note). A club account is its own
 * organisation. A coach who recruits is never the organisation: it is the
 * organisation typed on the role, else the linked world club, else the
 * club on the coach's profile — the "Recruiting for <club>" source.
 */
export function usePublisherOrganisation(role?: OrganisationRole | null): PublisherOrganisation {
  const profile = useAuthStore((s) => s.profile)
  const isCoach = profile?.role === 'coach'
  const worldClubId = isCoach ? role?.world_club_id ?? profile?.current_world_club_id ?? null : null
  const { data: worldClub = null } = useLinkedWorldClub(worldClubId)
  return publisherOrganisation(profile, role, worldClub)
}
