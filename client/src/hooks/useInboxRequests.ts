import { useMemo } from 'react'
import { useFriendRequests } from '@/hooks/useFriendRequests'
import { useMyClubInvitations } from '@/hooks/useClubInvitations'
import { useRespondToClubInvite } from '@/hooks/useRespondToClubInvite'

/** Requests data shared by the full Requests screen and Activity's Requests block. */
export function useInboxRequests() {
  const requests = useFriendRequests()
  const { invitations: clubInvitations } = useMyClubInvitations()
  const clubInvite = useRespondToClubInvite()
  return { requests, clubInvitations, clubInvite }
}

/** Ids of requests still waiting on the viewer: Activity hides their duplicate notification rows. */
export function usePendingRequestIds({ requests, clubInvitations }: ReturnType<typeof useInboxRequests>): Set<string> {
  const key = [...requests.incoming.map((r) => r.friendshipId), ...clubInvitations.map((i) => i.clubMemberId)].join(',')
  return useMemo(() => new Set(key ? key.split(',') : []), [key])
}

