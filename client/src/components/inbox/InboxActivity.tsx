import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { ActivityListSkeleton } from '@/components/ScreenSkeletons'
import { useNotificationStore } from '@/lib/notifications'
import { useToastStore } from '@/lib/toast'
import type { NotificationRecord } from '@/lib/api/notifications'
import { getNotificationConfig, noticePicture, resolveNotificationRoute } from '@/components/notifications/config'
import { HOCKIA_LOGO } from '@/lib/orgImage'
import { EntityAvatar } from '@/components/ui/EntityAvatar'
import { ActivityIconCircle, ActivityRow } from '@/components/ui/ActivityRow'
import { buttonClassName } from '@/components/ui/buttonClasses'
import { activityGroup, formatActivityAge } from '@/lib/inboxTime'
import { trackDbEvent } from '@/lib/trackDbEvent'
import { friendRequestToastType } from '@/lib/friendshipErrors'
import { useRespondToClubInvite } from '@/hooks/useRespondToClubInvite'
import { useAuthStore } from '@/lib/auth'
import { ActivityCards } from '@/components/pulse/ActivityCards'
import { keptActivityCards } from '@/lib/activityCardsMemory'
import { MESSAGE_NOTIFICATION_KINDS } from '@/lib/inboxSegmentDots'

import { useInboxT } from '@/i18n/ns/inbox'

const GROUP_KEYS = {
  Today: 'activity.groups.today',
  'This week': 'activity.groups.thisWeek',
  Earlier: 'activity.groups.earlier',
} as const


const isRequestKind = (kind: string) => kind === 'friend_request_received' || kind === 'club_invitation_received'
const OWN_OPPORTUNITY_KINDS: ReadonlySet<string> = new Set(['opportunity_still_open_prompt', 'opportunity_still_open_last_call', 'opportunity_closed_unconfirmed'])

/** The longest the list waits, on a first visit, for what sits above it (design, fault 66). */
export const ABOVE_LIST_WAIT_MS = 800

/**
 * Inbox › Activity (Figma 100:531): profile views, club replies, expired
 * applications, references — one list, newest first. Rows are List item /
 * Activity (ui/ActivityRow): avatar 40 (or a brand-soft icon circle for a
 * system event), the sentence, the time under it, a chevron only when the
 * row leads somewhere, and a purple dot while unread. Same store the notifications drawer reads (profile_notifications),
 * so nothing is fetched twice.
 */
export function InboxActivity({ requestsBlock, requestsLoading = false, hideIds, cardCap }: {
  /** Phone Activity (nav v2 decision 8): the Requests block between the cards and the notifications. */
  requestsBlock?: ReactNode
  /** That block has not read its requests yet, so its height is not final. */
  requestsLoading?: boolean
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
  const role = useAuthStore((st) => st.profile?.role)
  const ownAvatar = useAuthStore((st) => st.profile?.avatar_url)
  const memberId = useAuthStore((st) => st.profile?.id)
  const [cardsSettled, setCardsSettled] = useState(() => keptActivityCards(memberId) !== undefined)
  const settleCards = useCallback(() => setCardsSettled(true), [])
  // What sits above the list is the cards and the Requests block. On a first visit there are at
  // most two moments, so nothing is pushed down piece by piece:
  //  waiting: the list's placeholder, until everything above has answered or ABOVE_LIST_WAIT_MS
  //    of the visit have passed, whichever comes first.
  //  partial: the wait ran out. The list shows, with what had answered by then drawn in the same
  //    frame and held: "applicants waiting" must not wait for one slow source.
  //  final: everything has answered. One update, then the screen is live as usual.
  // A later visit starts at final, from what the member last saw.
  const allAnswered = cardsSettled && !requestsLoading
  const [phase, setPhase] = useState<'waiting' | 'partial' | 'final'>(allAnswered ? 'final' : 'waiting')
  useLayoutEffect(() => { if (allAnswered) setPhase('final') }, [allAnswered])
  const requestsLoadingNow = useRef(requestsLoading)
  useEffect(() => { requestsLoadingNow.current = requestsLoading })
  const [requestsInTime, setRequestsInTime] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setRequestsInTime(!requestsLoadingNow.current)
      setPhase((now) => (now === 'waiting' ? 'partial' : now))
    }, ABOVE_LIST_WAIT_MS)
    return () => window.clearTimeout(timer)
  }, [])

  const rows = useMemo(
    () =>
      notifications
        .filter((n) => !n.clearedAt)
        // Messages have their own tab and dot (nav v2).
        .filter((n) => !MESSAGE_NOTIFICATION_KINDS.has(n.kind))
        // Phone: a request still waiting shows once, in the Requests block.
        .filter((n) => !(hideIds && n.sourceEntityId && isRequestKind(n.kind) && hideIds.has(n.sourceEntityId)))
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

  // The list waits for what sits above it on the first visit, so it is not pushed down (fault 66).
  const waiting = (loading && rows.length === 0) || phase === 'waiting'

  return (
    <section aria-label={t('activity.label')}>
      {/* What needs you first, then what happened (founder 2026-11-24). */}
      <ActivityCards cap={cardCap} onSettled={settleCards} phase={phase} />
      {phase === 'final' || (phase === 'partial' && requestsInTime) ? requestsBlock : null}
      {waiting ? <ActivityListSkeleton /> : rows.length === 0 ? (
        <p className="px-5 py-8 text-center text-row text-ink-2">{t(role === 'brand' ? 'activity.emptyBrand' : 'activity.empty')}</p>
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
            const picture = noticePicture(notification)
            const description = config.getDescription?.(notification)
            const route = resolveNotificationRoute(notification)
            // With the pending set known (phone), a request row is history: it
            // never shows Accept or Decline once it is no longer pending.
            const actionable = !hideIds
            const isFriendRequest = actionable && notification.kind === 'friend_request_received'
            // Squad invitations answer inline too (same buttons as a friend
            // request); the row itself still opens the club profile.
            const isClubInvite = actionable && notification.kind === 'club_invitation_received' && Boolean(notification.sourceEntityId)
            const busy = isClubInvite
              ? clubInvite.pendingId === notification.sourceEntityId
              : pendingFriendshipId === notification.sourceEntityId
            const answer = (action: 'accept' | 'decline') => {
              if (isClubInvite) void clubInvite.respond(notification.sourceEntityId!, action)
              else void answerFriendRequest(notification, action)
            }
            return (
              <li key={notification.id}>
                {header && (
                  // "Mark all as read" sits on the first day header's line (UX 2026-12-12), 44 pt tall.
                  <div className="flex items-center justify-between px-5 pt-2">
                    <h3 className="py-3 text-micro font-semibold uppercase tracking-[0.06em] text-ink-3" data-testid="activity-group">{t(GROUP_KEYS[group])}</h3>
                    {index === 0 && unreadCount > 0 && (
                      <button type="button" onClick={() => void markAllRead()} className="-mr-2 flex h-11 items-center px-2 text-secondary font-semibold text-hockia-primary" data-testid="activity-mark-all-read">
                        {t('activity.markAllRead')}
                      </button>
                    )}
                  </div>
                )}
                <ActivityRow
                  className={lastInGroup ? 'is-last' : undefined}
                  leading={
                    // "Is this still open?" is about the club's own opportunity: its crest, not a person.
                    role === 'club' && ownAvatar && OWN_OPPORTUNITY_KINDS.has(notification.kind)
                      ? <EntityAvatar src={ownAvatar} name={null} role="club" size={40} />
                      : picture === 'actor'
                        ? <EntityAvatar src={actor?.avatarUrl} name={name} role={actor?.role} size={40} />
                        : picture === 'hockia'
                          ? <EntityAvatar src={HOCKIA_LOGO} name="Hockia" role="brand" size={40} />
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
