import { useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from 'react'
import { formatDistanceToNow } from 'date-fns'
import { Bell, CheckCheck, MoreHorizontal, Search } from 'lucide-react'
import { useNavigate, useLocation } from 'react-router-dom'
import Avatar from './Avatar'
import { useNotificationStore } from '@/lib/notifications'
import { useToastStore } from '@/lib/toast'
import { cn } from '@/lib/utils'
import { isTopFocusTrap, useFocusTrap } from '@/hooks/useFocusTrap'
import { useBodyScrollLock } from '@/hooks/useBodyScrollLock'
import type { NotificationKind, NotificationRecord } from '@/lib/api/notifications'
import { getNotificationConfig, noticePicture, resolveNotificationRoute } from './notifications/config'
import { HOCKIA_LOGO } from '@/lib/orgImage'
import { ActivityIconCircle } from './ui/ActivityRow'
import { OrgLogo } from './ui/OrgLogo'
import { trackDbEvent } from '@/lib/trackDbEvent'
import { friendRequestToastType } from '@/lib/friendshipErrors'
import { useRespondToClubInvite } from '@/hooks/useRespondToClubInvite'
import { useNotificationsT } from '@/i18n/ns/notifications'
import { getDateFnsLocale } from '@/i18n/format'

const FRIEND_REQUEST_KINDS = new Set<NotificationKind>(['friend_request_received'])
const AMBASSADOR_REQUEST_KINDS = new Set<NotificationKind>(['ambassador_request_received'])
const CLUB_INVITE_KINDS = new Set<NotificationKind>(['club_invitation_received'])
// A squad invitation still waiting on an answer stays under "New" even once
// read — it must not sink under "Earlier" while it is actionable. (Answered or
// cancelled invitations are cleared server-side, so they drop out.)
const staysNew = (notification: NotificationRecord) =>
  !notification.readAt || CLUB_INVITE_KINDS.has(notification.kind)
const QUICK_FILTERS = [
  { id: 'all', labelKey: 'drawer.filters.all' },
  { id: 'unread', labelKey: 'drawer.filters.unread' },
] as const

type QuickFilter = (typeof QUICK_FILTERS)[number]['id']

const formatRelativeTime = (timestamp: string) =>
  formatDistanceToNow(new Date(timestamp), { addSuffix: true, locale: getDateFnsLocale() })

export default function NotificationsDrawer() {
  const t = useNotificationsT()
  const navigate = useNavigate()
  const location = useLocation()
  const locationKey = `${location.pathname}${location.search}`
  const lastLocationKey = useRef(locationKey)
  const drawerRef = useRef<HTMLElement>(null)
  const [activeFilter, setActiveFilter] = useState<QuickFilter>('all')
  const { addToast } = useToastStore()
  const isOpen = useNotificationStore((state) => state.isDrawerOpen)
  const toggleDrawer = useNotificationStore((state) => state.toggleDrawer)
  const notifications = useNotificationStore((state) => state.notifications)
  const markRead = useNotificationStore((state) => state.markRead)
  const markAllRead = useNotificationStore((state) => state.markAllRead)
  const unreadCount = useNotificationStore((state) => state.unreadCount)
  const respondToFriendRequest = useNotificationStore((state) => state.respondToFriendRequest)
  const pendingFriendshipId = useNotificationStore((state) => state.pendingFriendshipId)
  const respondToAmbassadorRequest = useNotificationStore((state) => state.respondToAmbassadorRequest)
  const pendingAmbassadorRequestId = useNotificationStore((state) => state.pendingAmbassadorRequestId)
  const { respond: respondToClubInvite, pendingId: pendingClubInviteId } = useRespondToClubInvite()

  useFocusTrap({ containerRef: drawerRef, isActive: isOpen })

  const sortedNotifications = useMemo(() => {
    return notifications
      .filter((notification) => !notification.clearedAt)
      .slice()
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
  }, [notifications])

  const unreadNotifications = useMemo(
    () => sortedNotifications.filter(staysNew),
    [sortedNotifications]
  )

  const earlierNotifications = useMemo(
    () => sortedNotifications.filter((notification) => !staysNew(notification)),
    [sortedNotifications]
  )

  const sectionedNotifications = useMemo(() => {
    if (activeFilter === 'unread') {
      return [
        {
          id: 'new',
          title: t('drawer.sections.new'),
          data: unreadNotifications,
        },
      ]
    }

    return [
      { id: 'new', title: t('drawer.sections.new'), data: unreadNotifications },
      { id: 'earlier', title: t('drawer.sections.earlier'), data: earlierNotifications },
    ]
  }, [activeFilter, unreadNotifications, earlierNotifications, t])

  useEffect(() => {
    if (lastLocationKey.current !== locationKey) {
      lastLocationKey.current = locationKey
      if (isOpen) {
        toggleDrawer(false)
      }
    }
  }, [isOpen, locationKey, toggleDrawer])

  useEffect(() => {
    if (typeof document === 'undefined') {
      return
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      // Another trapped overlay is on top: its Escape closes it, not this one.
      if (event.key === 'Escape' && !isTopFocusTrap(drawerRef.current)) return
      if (event.key === 'Escape' && isOpen) {
        toggleDrawer(false)
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, toggleDrawer])

  // Scroll lock — useBodyScrollLock pins scrollY so closing the drawer
  // returns the user to the same spot in the underlying page (often the
  // Home feed, opened from the global bell icon).
  useBodyScrollLock(isOpen)

  const handleFriendRequest = async (friendshipId: string, action: 'accept' | 'decline') => {
    const result = await respondToFriendRequest({ friendshipId, action })
    if (result !== true) {
      { const msg = typeof result === 'string' ? result : t('drawer.toasts.friendRequestFailed'); addToast(msg, friendRequestToastType(msg)) }
      return
    }

    addToast(
      action === 'accept' ? t('drawer.toasts.friendRequestAccepted') : t('drawer.toasts.friendRequestDeclined'),
      'success'
    )
  }

  const handleAmbassadorRequest = async (ambassadorId: string, action: 'accept' | 'decline') => {
    const success = await respondToAmbassadorRequest({ ambassadorId, action })
    if (!success) {
      addToast(t('drawer.toasts.ambassadorFailed'), 'error')
      return
    }

    addToast(
      action === 'accept' ? t('drawer.toasts.ambassadorAccepted') : t('drawer.toasts.ambassadorDeclined'),
      'success'
    )
  }

  // Shared with the phone Inbox (Requests + Activity): same RPC, same toasts,
  // same "no longer available" handling.
  const handleClubInvite = (clubMemberId: string, action: 'accept' | 'decline') => respondToClubInvite(clubMemberId, action)

  const resolvePublicProfilePath = (actor?: NotificationRecord['actor']) => {
    if (!actor?.id) {
      return null
    }

    const role = actor.role?.toLowerCase()
    if (role === 'club') return `/clubs/id/${actor.id}`
    if (role === 'umpire') return `/umpires/id/${actor.id}`
    if (role === 'brand') return `/brands/id/${actor.id}`
    return `/players/id/${actor.id}`
  }

  const navigateToRoute = (route: string | null) => {
    if (!route) {
      return
    }
    toggleDrawer(false)
    navigate(route)
  }

  const handleNotificationNavigate = (notification: NotificationRecord) => {
    if (!notification.readAt) {
      void markRead(notification.id)
    }
    trackDbEvent('notification_click', 'notification', notification.id, { kind: notification.kind })
    const route = resolveNotificationRoute(notification)
    navigateToRoute(route)
  }

  const renderFriendRequestActions = (notification: NotificationRecord) => {
    if (!FRIEND_REQUEST_KINDS.has(notification.kind)) {
      return null
    }

    const friendshipId = notification.sourceEntityId
    const disabled = !friendshipId || pendingFriendshipId === friendshipId

    const onActionClick = (action: 'accept' | 'decline') => (event: ReactMouseEvent<HTMLButtonElement>) => {
      event.stopPropagation()
      if (!friendshipId) {
        return
      }
      void handleFriendRequest(friendshipId, action)
    }

    return (
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onActionClick('accept')}
          disabled={disabled}
          className="inline-flex flex-1 items-center justify-center rounded-full bg-[#0866FF] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[#0a58d0] disabled:opacity-60 sm:flex-none"
        >
          {t('drawer.friendRequest.confirm')}
        </button>
        <button
          type="button"
          onClick={onActionClick('decline')}
          disabled={disabled}
          className="inline-flex flex-1 items-center justify-center rounded-full border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-50 disabled:opacity-60 sm:flex-none"
        >
          {t('drawer.friendRequest.remove')}
        </button>
      </div>
    )
  }

  const renderAmbassadorRequestActions = (notification: NotificationRecord) => {
    if (!AMBASSADOR_REQUEST_KINDS.has(notification.kind)) {
      return null
    }

    const ambassadorId = notification.sourceEntityId
    const disabled = !ambassadorId || pendingAmbassadorRequestId === ambassadorId

    const onActionClick = (action: 'accept' | 'decline') => (event: ReactMouseEvent<HTMLButtonElement>) => {
      event.stopPropagation()
      if (!ambassadorId) {
        return
      }
      void handleAmbassadorRequest(ambassadorId, action)
    }

    return (
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onActionClick('accept')}
          disabled={disabled}
          className="inline-flex flex-1 items-center justify-center rounded-full bg-[#0866FF] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[#0a58d0] disabled:opacity-60 sm:flex-none"
        >
          {t('drawer.ambassador.accept')}
        </button>
        <button
          type="button"
          onClick={onActionClick('decline')}
          disabled={disabled}
          className="inline-flex flex-1 items-center justify-center rounded-full border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-50 disabled:opacity-60 sm:flex-none"
        >
          {t('drawer.ambassador.decline')}
        </button>
      </div>
    )
  }

  const renderClubInviteActions = (notification: NotificationRecord) => {
    if (!CLUB_INVITE_KINDS.has(notification.kind)) {
      return null
    }

    const clubMemberId = notification.sourceEntityId
    const disabled = !clubMemberId || pendingClubInviteId === clubMemberId

    const onActionClick = (action: 'accept' | 'decline') => (event: ReactMouseEvent<HTMLButtonElement>) => {
      event.stopPropagation()
      if (!clubMemberId) {
        return
      }
      void handleClubInvite(clubMemberId, action)
    }

    return (
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onActionClick('accept')}
          disabled={disabled}
          className="inline-flex flex-1 items-center justify-center rounded-full bg-[#0866FF] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[#0a58d0] disabled:opacity-60 sm:flex-none"
        >
          {t('drawer.clubInvite.accept')}
        </button>
        <button
          type="button"
          onClick={onActionClick('decline')}
          disabled={disabled}
          className="inline-flex flex-1 items-center justify-center rounded-full border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-50 disabled:opacity-60 sm:flex-none"
        >
          {t('drawer.clubInvite.decline')}
        </button>
      </div>
    )
  }

  const renderNotificationItem = (notification: NotificationRecord) => {
    const config = getNotificationConfig(notification)
    const Icon = config.icon
    const actor = notification.actor
    const fullName = actor.fullName || actor.username || t('drawer.memberFallback')
    const initials = fullName.slice(0, 2).toUpperCase()
    const displayTime = formatRelativeTime(notification.createdAt)
    const description = config.getDescription?.(notification)
    const isUnread = !notification.readAt
    const profileRoute = resolvePublicProfilePath(actor)

    const onAvatarClick = (event: ReactMouseEvent<HTMLButtonElement>) => {
      event.stopPropagation()
      navigateToRoute(profileRoute)
    }

    const onCardClick = () => {
      handleNotificationNavigate(notification)
    }

    const onCardKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        handleNotificationNavigate(notification)
      }
    }

    const targetRoute = resolveNotificationRoute(notification)
    const picture = noticePicture(notification)
    const isInteractive = Boolean(targetRoute)
    const interactiveProps = isInteractive
      ? {
          role: 'button' as const,
          tabIndex: 0,
          onClick: onCardClick,
          onKeyDown: onCardKeyDown,
        }
      : {}

    return (
      <div
        key={notification.id}
        {...interactiveProps}
        className={cn(
          'group relative flex gap-3 rounded-3xl border p-4 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0866FF]/40',
          isUnread
            ? 'border-[#c9dafc] bg-[#eaf3ff] shadow-sm hover:shadow-md'
            : 'border-transparent bg-white/60 opacity-75 hover:opacity-100 hover:shadow-sm'
        )}
      >
        {picture === 'actor' ? (
          <button
            type="button"
            onClick={profileRoute ? onAvatarClick : undefined}
            disabled={!profileRoute}
            className="relative h-fit focus-visible:outline-none"
            aria-label={profileRoute ? t('drawer.viewProfile', { name: fullName }) : undefined}
          >
            <Avatar src={actor.avatarUrl ?? undefined} initials={initials} size="lg" className="shadow-sm" role={actor.role ?? undefined} />
            {/* Hockia's own notice, signed by its account: nothing covers the logo. */}
            {notification.kind !== 'system_announcement' && (
              <span className="absolute -bottom-1 -right-1 flex h-7 w-7 items-center justify-center rounded-full border border-white bg-white text-[#0866FF] shadow-md">
                <Icon className="h-3.5 w-3.5" />
              </span>
            )}
          </button>
        ) : picture === 'hockia' ? (
          <OrgLogo src={HOCKIA_LOGO} alt="Hockia" role="brand" className="h-16 w-16 shadow-sm" />
        ) : (
          <span className="flex w-16 shrink-0 justify-center self-start"><ActivityIconCircle icon={Icon} /></span>
        )}
        <div className="flex-1">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <p className={cn('text-[15px] leading-snug', isUnread ? 'font-semibold text-gray-900' : 'font-medium text-gray-700')}>{config.getTitle(notification)}</p>
              {description && <p className={cn('text-sm', isUnread ? 'text-gray-600' : 'text-gray-500')}>{description}</p>}
              <div className="flex flex-wrap items-center gap-2 text-xs text-gray-600">
                <span className="font-medium">{displayTime}</span>
                <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-gray-600">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#0866FF]" />
                  {config.badgeText}
                </span>
              </div>
            </div>
            <div className="flex items-start gap-2">
              {isUnread && <span className="mt-1 inline-block h-2.5 w-2.5 rounded-full bg-[#0866FF]" />}
              <button
                type="button"
                onClick={(event) => event.stopPropagation()}
                className="rounded-full min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-gray-400 transition hover:bg-gray-100 hover:text-gray-600"
                aria-label={t('drawer.moreOptions')}
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
            </div>
          </div>
          {renderFriendRequestActions(notification)}
          {renderAmbassadorRequestActions(notification)}
          {renderClubInviteActions(notification)}
        </div>
      </div>
    )
  }

  return (
    <>
      <div
        className={cn(
          'fixed inset-0 z-50 bg-gray-900/30 transition-opacity duration-200',
          isOpen ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
        )}
        aria-hidden="true"
        onClick={() => toggleDrawer(false)}
      />
      <aside
        ref={drawerRef}
        // The drawer stays mounted and slides off-screen via transform when
        // closed, so a permanent role="dialog" made useAnyModalOpen() think a
        // modal was always open — which hid the floating Hockia AI button on
        // every mobile page. Expose role + aria-modal ONLY while open (a
        // closed, off-screen, inert drawer is not a dialog).
        {...(isOpen ? { role: 'dialog' as const, 'aria-modal': true } : {})}
        // The drawer stays mounted while closed, so its ~5 controls (search,
        // settings, close, All, Unread) stayed in the TAB ORDER — on every
        // page, ahead of the header. Tabbing from the top parked focus on
        // invisible off-screen buttons with no visible ring. `inert` removes
        // the whole subtree from focus + a11y tree while closed. (React 19
        // passes the boolean through natively.)
        inert={!isOpen}
        aria-labelledby="notifications-drawer-title"
        tabIndex={-1}
        className={cn(
          'fixed inset-y-0 right-0 z-[60] flex w-full max-w-full transform bg-white transition-transform duration-200 focus:outline-none sm:max-w-md lg:max-w-lg',
          // The shadow only exists while open: off-screen it still spills a grey strip
          // along the right edge of every page (seen on the logged-out screens).
          isOpen ? 'translate-x-0 shadow-2xl' : 'pointer-events-none translate-x-full'
        )}
      >
        <div className="flex h-full w-full flex-col bg-[#f0f2f5]">
          <header className="border-b border-gray-100 bg-white px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-4 sm:px-6">
            <div className="flex items-center justify-between">
              <div>
                <p id="notifications-drawer-title" className="text-2xl font-semibold text-gray-900">{t('drawer.title')}</p>
                <p className="text-sm text-gray-600">{t('drawer.subtitle')}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="rounded-full bg-gray-100 min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-gray-600 transition hover:bg-gray-200 hover:text-gray-700"
                  aria-label={t('drawer.search')}
                  onClick={(event) => event.stopPropagation()}
                >
                  <Search className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  className="rounded-full bg-gray-100 min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-gray-600 transition hover:bg-gray-200 hover:text-gray-700"
                  aria-label={t('drawer.settings')}
                  onClick={(event) => event.stopPropagation()}
                >
                  <Bell className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={() => toggleDrawer(false)}
                  className="rounded-full bg-gray-100 min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-gray-600 transition hover:bg-gray-200 hover:text-gray-700"
                  aria-label={t('drawer.close')}
                >
                  ✕
                </button>
              </div>
            </div>
            <div className="mt-4 flex items-center gap-2">
              {QUICK_FILTERS.map((filter) => (
                <button
                  key={filter.id}
                  type="button"
                  onClick={() => setActiveFilter(filter.id)}
                  className={cn(
                    'rounded-full px-4 min-h-[44px] inline-flex items-center text-sm font-semibold transition',
                    activeFilter === filter.id
                      ? 'bg-[#0866FF] text-white shadow-sm'
                      : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                  )}
                >
                  {t(filter.labelKey)}
                </button>
              ))}
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void markAllRead()}
                  className="ml-auto inline-flex items-center gap-1.5 rounded-full px-3 min-h-[44px] text-sm font-medium text-brand-text transition hover:bg-hockia-soft"
                >
                  <CheckCheck className="h-4 w-4" />
                  {t('drawer.markAllRead')}
                </button>
              )}
            </div>
          </header>
          <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6">
            {sectionedNotifications.map((section) => (
              <div key={section.id} className="mb-6 last:mb-0">
                <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-gray-600">
                  {section.title}
                </p>
                {section.data.length > 0 ? (
                  <div className="space-y-3">
                    {section.data.map((notification) => renderNotificationItem(notification))}
                  </div>
                ) : (
                  <div className="rounded-3xl bg-white p-6 text-center text-sm text-gray-500 shadow-sm">
                    {activeFilter === 'unread'
                      ? t('drawer.emptyUnread')
                      : t('drawer.emptySection')}
                  </div>
                )}
              </div>
            ))}
            {sortedNotifications.length === 0 && (
              <div className="rounded-3xl bg-white p-6 text-center text-sm text-gray-500 shadow-sm">
                {t('drawer.emptyAll')}
              </div>
            )}
          </div>
        </div>
      </aside>
    </>
  )
}
