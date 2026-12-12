import { useMemo, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { ActivityListSkeleton } from '@/components/ScreenSkeletons'
import { useNotificationStore } from '@/lib/notifications'
import { useToastStore } from '@/lib/toast'
import type { NotificationRecord } from '@/lib/api/notifications'
import { getNotificationConfig, resolveNotificationRoute } from '@/components/notifications/config'
import { EntityAvatar } from '@/components/ui/EntityAvatar'
import { ActivityIconCircle, ActivityRow } from '@/components/ui/ActivityRow'
import { buttonClassName } from '@/components/ui/buttonClasses'
import { activityGroup, formatActivityAge } from '@/lib/inboxTime'
import { trackDbEvent } from '@/lib/trackDbEvent'
import { friendRequestToastType } from '@/lib/friendshipErrors'
import { useRespondToClubInvite } from '@/hooks/useRespondToClubInvite'
import { ActivityCards } from '@/components/pulse/ActivityCards'
import { useInboxT } from '@/i18n/ns/inbox'

const GROUP_KEYS = {
  Today: 'activity.groups.today',
  'This week': 'activity.groups.thisWeek',
  Earlier: 'activity.groups.earlier',
} as const

/**
 * Inbox › Activity (Figma 100:531): profile views, club replies, expired
 * applications, references — one list, newest first. Rows are List item /
 * Activity (ui/ActivityRow): avatar 40 (or a brand-soft icon circle for a
 * system event), the sentence, the time under it, a chevron only when the
 * row leads somewhere, and a purple dot while unread. Same store the notifications drawer reads (profile_notifications),
 * so nothing is fetched twice.
 */
export function InboxActivity({ requestsBlock, hideIds, cardCap }: {
  /** Phone Activity (nav v2 decision 8): the Requests block between the cards and the notifications. */
  requestsBlock?: ReactNode
  /** Requests shown in that block: their notification rows would repeat them. */
  hideIds?: Set<string>
  /** At most this many "what needs you" cards, then "Show N more". */
  cardCap?: number
} = {}) {
  const t = useInboxT()
  const navigate = useNavigate()
  const addToast = useToastStore((s) => s.addToast)
  const notifications = useNotificationStore((s) => s.notifications)
  const loading = useNotificationStore((s) => s.loading)
  const unreadCount = useNotificationStore((s) => s.unreadCount)
  const markRead = useNotificationStore((s) => s.markRead)
  const markAllRead = useNotificationStore((s) => s.markAllRead)
  const respondToFriendRequest = useNotificationStore((s) => s.respondToFriendRequest)
  const pendingFriendshipId = useNotificationStore((s) => s.pendingFriendshipId)
  const clubInvite = useRespondToClubInvite()

  const rows = useMemo(
    () =>
      notifications
        .filter((n) => !n.clearedAt)
        .filter((n) => !(hideIds && n.sourceEntityId && (n.kind === 'friend_request_received' || n.kind === 'club_invitation_received') && hideIds.has(n.sourceEntityId)))
        .slice()
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
    [notifications, hideIds],
  )

  const open = (notification: NotificationRecord) => {
    if (!notification.readAt) void markRead(notification.id)
    trackDbEvent('notification_click', 'notification', notification.id, { kind: notification.kind })
    const route = resolveNotificationRoute(notification)
    if (route) navigate(route)
  }

  const answerFriendRequest = async (notification: NotificationRecord, action: 'accept' | 'decline') => {
    const friendshipId = notification.sourceEntityId
    if (!friendshipId) return
    const result = await respondToFriendRequest({ friendshipId, action })
    if (result !== true) { const msg = typeof result === 'string' ? result : t('activity.requestFailed'); addToast(msg, friendRequestToastType(msg)) }
  }

  if (loading && rows.length === 0) {
    return (
      <>
        <ActivityCards cap={cardCap} />
        {requestsBlock}
        <ActivityListSkeleton />
      </>
    )
  }

  return (
    <section aria-label={t('activity.label')}>
      {/* What needs you first, then what happened (founder 2026-11-24). */}
      <ActivityCards cap={cardCap} />
      {requestsBlock}
      {unreadCount > 0 && (
        <div className="flex justify-end px-5 pb-1">
          <button type="button" onClick={() => void markAllRead()} className="flex h-9 items-center text-secondary font-semibold text-hockia-primary">
            {t('activity.markAllRead')}
          </button>
        </div>
      )}
      {rows.length === 0 ? (
        <p className="px-5 py-8 text-center text-row text-ink-2">{t('activity.empty')}</p>
      ) : (
        <ul>
          {rows.map((notification, index) => {
            // Grouped by day (rebrand page 19): Today · This week · Earlier.
            const group = activityGroup(notification.createdAt)
            const header = index === 0 || activityGroup(rows[index - 1].createdAt) !== group
            const lastInGroup = index === rows.length - 1 || activityGroup(rows[index + 1].createdAt) !== group
            const config = getNotificationConfig(notification)
            const unread = !notification.readAt
            const actor = notification.actor
            const name = actor?.fullName || actor?.username || t('activity.memberFallback')
            const description = config.getDescription?.(notification)
            const route = resolveNotificationRoute(notification)
            const isFriendRequest = notification.kind === 'friend_request_received'
            // Squad invitations answer inline too (same buttons as a friend
            // request); the row itself still opens the club profile.
            const isClubInvite = notification.kind === 'club_invitation_received' && Boolean(notification.sourceEntityId)
            const busy = isClubInvite
              ? clubInvite.pendingId === notification.sourceEntityId
              : pendingFriendshipId === notification.sourceEntityId
            const answer = (action: 'accept' | 'decline') => {
              if (isClubInvite) void clubInvite.respond(notification.sourceEntityId!, action)
              else void answerFriendRequest(notification, action)
            }
            return (
              <li key={notification.id}>
                {header && <h3 className="px-5 pb-1 pt-4 text-micro font-semibold uppercase tracking-[0.06em] text-ink-3" data-testid="activity-group">{t(GROUP_KEYS[group])}</h3>}
                <ActivityRow
                  className={lastInGroup ? 'is-last' : undefined}
                  leading={
                    actor
                      ? <EntityAvatar src={actor.avatarUrl} name={name} role={actor.role} size={40} />
                      : <ActivityIconCircle icon={config.icon} />
                  }
                  text={config.getTitle(notification)}
                  detail={description}
                  when={formatActivityAge(notification.createdAt)}
                  onOpen={route ? () => open(notification) : undefined}
                  unread={unread}
                >
                  {(isFriendRequest || isClubInvite) && (
                    <span className="mt-2 flex gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={(e) => { e.stopPropagation(); answer('accept') }}
                        className={buttonClassName({ variant: 'primary', size: 'small', radius: 'rounded-full' })}
                      >
                        {t('activity.accept')}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={(e) => { e.stopPropagation(); answer('decline') }}
                        className={buttonClassName({ variant: 'secondary', size: 'small', radius: 'rounded-full' })}
                      >
                        {t('activity.decline')}
                      </button>
                    </span>
                  )}
                </ActivityRow>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
