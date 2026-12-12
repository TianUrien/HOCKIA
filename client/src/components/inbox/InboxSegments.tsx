import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { useInboxT } from '@/i18n/ns/inbox'
import { InboxRequests } from '@/components/inbox/InboxRequests'
import { useInboxSegmentDots } from '@/hooks/useInboxSegmentDots'
import { useInboxRequests } from '@/hooks/useInboxRequests'
import { useMarkInboxRequestsSeen } from '@/hooks/useMarkInboxRequestsSeen'
import type { InboxSegment } from '@/lib/inboxSegments'

/** Messages · Requests · Activity with a red dot (never a number) on what's new. */
export function InboxSegmentControl({ value, onChange }: { value: InboxSegment; onChange: (next: InboxSegment) => void }) {
  const dots = useInboxSegmentDots()
  const t = useInboxT()
  return (
    <SegmentedControl<InboxSegment>
      ariaLabel={t('segments.ariaLabel')}
      value={value}
      onChange={onChange}
      options={[
        { value: 'messages', label: t('segments.messages'), dot: dots.messages },
        { value: 'requests', label: t('segments.requests'), dot: dots.requests },
        { value: 'activity', label: t('segments.activity'), dot: dots.activity },
      ]}
    />
  )
}

function RequestsList({ data, limit }: { data: ReturnType<typeof useInboxRequests>; limit?: number }) {
  const { requests, clubInvitations, clubInvite } = data
  return (
    <InboxRequests
      incoming={requests.incoming}
      outgoing={requests.outgoing}
      loading={requests.loading}
      pendingId={requests.pendingId}
      respond={requests.respond}
      clubInvitations={clubInvitations}
      clubInvitePendingId={clubInvite.pendingId}
      respondToClubInvite={clubInvite.respond}
      limit={limit}
    />
  )
}

/**
 * The full Requests list (phone: /inbox/requests, "See all" from Activity).
 * Opening it marks the shown requests seen (they stay pending), which clears
 * the dot (founder spec 2026-10-09).
 */
export function InboxRequestsSegment() {
  const data = useInboxRequests()
  useMarkInboxRequestsSeen(
    !data.requests.loading,
    data.requests.incoming.map((r) => r.friendshipId),
    data.clubInvitations.map((i) => i.clubMemberId),
  )
  return <RequestsList data={data} />
}

/**
 * Activity's Requests block (nav v2 decision 8): one or two rows and "See all".
 * Nothing when no request is waiting. Showing them marks them seen.
 */
export function ActivityRequestsBlock({ data, onSeeAll }: { data: ReturnType<typeof useInboxRequests>; onSeeAll: () => void }) {
  const t = useInboxT()
  const ids = data.requests.incoming.map((r) => r.friendshipId)
  const inviteIds = data.clubInvitations.map((i) => i.clubMemberId)
  useMarkInboxRequestsSeen(!data.requests.loading, ids, inviteIds)
  const total = ids.length + inviteIds.length
  if (data.requests.loading || total === 0) return null
  return (
    <section className="pb-2" data-testid="activity-requests">
      <div className="flex items-center justify-between px-5 pb-1 pt-2">
        <h2 className="text-micro font-semibold uppercase tracking-[0.06em] text-ink-3">{t('segments.requests')}</h2>
        <button type="button" onClick={onSeeAll} className="flex h-11 items-center text-secondary font-semibold text-hockia-primary" data-testid="activity-requests-see-all">
          {t('activity.seeAllRequests')}
        </button>
      </div>
      <RequestsList data={data} limit={2} />
    </section>
  )
}
