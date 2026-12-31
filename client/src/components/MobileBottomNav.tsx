import { useEffect, useLayoutEffect, useState, useRef } from 'react'
import { UserPlus } from 'lucide-react'
import { CampsIcon, CommunityIcon, HomeIcon, MessagesIcon, NotificationsIcon, OpportunitiesIcon } from '@/components/icons/HockiaIcons'
import { useNavigation } from '@/hooks/useNavigation'
import { hapticSelection } from '@/lib/haptics'
import { trackSignupCtaClick } from '@/lib/analytics'
import { useAuthStore } from '@/lib/auth'
import { cn } from '@/lib/utils'
import { useInboxSegmentDots } from '@/hooks/useInboxSegmentDots'
import { campsPageOn, refreshCampsSwitch } from '@/lib/campsSwitch'
import { isRootPath, tabForPath, type TabId } from '@/lib/navDrawer'
import { StatusBarStrip } from '@/components/nav/StatusBarStrip'
import { useNavChrome, tabBarHidden, placeStackBar } from '@/lib/navChrome'
import { ANDROID_CHROME } from '@/lib/platformChrome'
import { useCommonT } from '@/i18n/ns/common'
import { showBarsOnArrival, useHideOnScroll } from '@/hooks/useHideOnScroll'
import { isNativeIOSKeyboard } from '@/hooks/useKeyboardInset'
import { isEditing, keyboardIsOpen } from '@/lib/keyboardOpen'

const HIDE_ON_SCROLL_TABS = new Set(['home', 'community', 'opportunities', 'camps'])

interface NavItem {
  id: string
  label: string
  path: string
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }> // Hockia icon set (rebrand PR 4)
  /** Unread indicator: no counts, a violet dot (rebrand 2026-10-25: no red counters). */
  dot?: boolean
}

// iOS tab (rebrand 2026-10-25, Figma Nav / Tab bar 72:388): 24px icon,
// 12px medium label, violet = selected, tertiary ink otherwise.
// Items hug their label (8 px sides, 6 below 390; ≥ 48 wide) and spread with
// space-between and at least a 4 px gap, so "Opportunities" fits from 375 up.
const TAB_IOS = 'flex min-h-[50px] min-w-12 flex-none flex-col items-center gap-1 px-1.5 pb-1.5 pt-2.5 transition-colors min-[390px]:px-2'
// Android destination (Figma P14 24:1186): 64 tall, 24px icon inside a 64×32
// pill that fills brand-soft when selected, 11px semibold label.
const TAB_ANDROID = 'flex h-16 flex-1 flex-col items-center justify-center gap-1 transition-colors'
const TAB_FOCUS = 'focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-hockia-primary focus-visible:rounded-xl'

/** The room under the page and the fade behind the bar, in the page's own colour. */
const SURFACE = {
  white: { room: '', fade: 'from-white via-white/70' },
  subtle: { room: 'bg-surface-subtle', fade: 'from-surface-subtle via-surface-subtle/70' },
  muted: { room: 'bg-surface-grouped', fade: 'from-surface-grouped via-surface-grouped/70' },
} as const

/**
 * Tab bar v3, rebrand styling 2026-10-25 (Figma Nav / Tab bar 72:388 and
 * Android / Navigation bar 128:238): Home · Community ·
 * Opportunities · Inbox · Profile. No Clubs tab — clubs are members,
 * reached through Search and the Community role filter — and no floating
 * Hockia AI button — the assistant lives inside Search (founder rulings
 * 2026-09-20). 24px icons, 12px medium labels, violet = the selected tab.
 *
 * In the Android app the same five destinations wear the Material 3
 * navigation bar from Figma P14 (24:1184): an 80 pt bar on surface-subtle,
 * a brand-soft pill behind the selected icon, labels in ink.
 */
export default function MobileBottomNav() {
  const { user, profile, location, isActive, handleNavigate } = useNavigation()
  // Decision 10: the pill slides away on scroll down on Home, Community and
  // Opportunities, and returns on scroll up; fixed on Activity, Messages and forms.
  const { hidden: scrolledAway } = useHideOnScroll(HIDE_ON_SCROLL_TABS.has(tabForPath(location.pathname) ?? ''))
  useLayoutEffect(() => { showBarsOnArrival() }, [location.pathname])
  const t = useCommonT()
  const pointerTapRef = useRef(false)
  const inboxDots = useInboxSegmentDots()
  const authLoading = useAuthStore((s) => s.loading)
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false)
  const [isHidden, setIsHidden] = useState(false)
  // A screen with its own bottom bar (Profile v2 action bar) hides this one.
  const chromeHidden = useNavChrome(tabBarHidden)
  const surface = SURFACE[useNavChrome((s) => s.pageSurfaces[s.pageSurfaces.length - 1]) ?? 'white']
  // The bar arrives with a page's header, never over the loader before it: on
  // launch, and after a screen without a bar such as sign-in (UX lead
  // 2026-12-17). Once on screen it stays put between pages.
  const pageLoading = useNavChrome((s) => s.pageLoading > 0)
  const [arrived, setArrived] = useState(false)
  const barAllowed = !isHidden && !isKeyboardOpen && !chromeHidden && !authLoading && !(user && !profile)
  useEffect(() => {
    if (!barAllowed) setArrived(false)
    // Read from the store: on the first commit the loader registers itself
    // after this component has rendered.
    else if (useNavChrome.getState().pageLoading === 0) setArrived(true)
  }, [barAllowed, pageLoading])

  // Asked once per visit; the answer applies the next time the app opens.
  const signedIn = Boolean(user)
  useEffect(() => { if (signedIn) void refreshCampsSwitch() }, [signedIn])

  // Keyboard detection: while a keyboard is up the bar would float above it
  // and cover what is being searched or written (lib/keyboardOpen).
  useEffect(() => {
    // iOS app: the web view keeps its full height (issue 841), so the
    // keyboard slides over the bar and off it again, in step, as over a
    // native tab bar. Unmounting it instead made it pop (UX review 2026-12-14).
    if (isNativeIOSKeyboard()) return
    if (typeof window === 'undefined') return
    // The tallest the window has been at this width: what it measures with no keyboard.
    let full = window.innerHeight
    let width = window.innerWidth
    const measure = () => {
      if (window.innerWidth !== width) { width = window.innerWidth; full = window.innerHeight }
      full = Math.max(full, window.innerHeight)
      setIsKeyboardOpen(keyboardIsOpen({ windowHeight: window.innerHeight, visualHeight: window.visualViewport?.height ?? null, fullHeight: full, editing: isEditing(document.activeElement) }))
    }
    // The Android app also says so itself, a little before the window has resized.
    const shown = () => setIsKeyboardOpen(true)
    const viewport = window.visualViewport
    viewport?.addEventListener('resize', measure)
    window.addEventListener('resize', measure)
    window.addEventListener('keyboardWillShow', shown)
    window.addEventListener('keyboardDidHide', measure)
    return () => {
      viewport?.removeEventListener('resize', measure)
      window.removeEventListener('resize', measure)
      window.removeEventListener('keyboardWillShow', shown)
      window.removeEventListener('keyboardDidHide', measure)
    }
  }, [])

  // Focused flows and immersive views have no tab bar: auth, onboarding,
  // and an open chat.
  useEffect(() => {
    const hiddenRoutes = ['/', '/signup', '/login', '/complete-profile']
    const searchParams = new URLSearchParams(location.search)
    const isConversationPath = location.pathname.startsWith('/messages/')
    const hasMessagesOverlayParam = searchParams.has('conversation') || searchParams.has('new')
    const isImmersiveMessagesView =
      location.pathname.startsWith('/messages') && (isConversationPath || hasMessagesOverlayParam)
    // Detail screens with their own fixed action bar (Figma Opportunity
    // detail: Message / Apply) carry no tab bar — back is the way out.
    const isOpportunityDetail = /^\/opportunities\/(?!applications$)[^/]+$/.test(location.pathname)
    // Modal flows with their own bottom action (Figma 04 Club · Link your club).
    const isModalFlow = location.pathname === '/dashboard/profile/link' ||
      // Confirm your club, for a club account: its own Register bar.
      (/^\/world\/clubs\/[^/]+$/.test(location.pathname) && searchParams.get('register') === '1') ||
      // D2 Cancel / Save screens: Passports & permits, Open to play (Figma D2.3, D2.4).
      location.pathname === '/dashboard/profile/passports' || location.pathname === '/dashboard/profile/open-to-play' ||
      // Post a role: a full-screen flow with its own Continue bar (Figma 04 Club 330:318),
      // and its Role posted screen (D1.26) with its own buttons.
      location.pathname === '/dashboard/opportunities/new' || /^\/dashboard\/opportunities\/[^/]+\/(edit|posted)$/.test(location.pathname) ||
      // Applicant review carries its own decision bar (Figma 04 Club 326:319).
      /^\/dashboard\/opportunities\/[^/]+\/applicants\/[^/]+$/.test(location.pathname) ||
      // Settings and every screen under it: a place to do one thing and come back
      // (founder 2026-12-22; the bar covered rows there).
      /^\/settings(\/|$)/.test(location.pathname) ||
      // Activity and Requests, once the bell opens them: inner pages (founder 2026-12-28).
      (campsPageOn() && /^\/inbox\/(activity|requests)$/.test(location.pathname)) ||
      // Brand offer editor: Cancel / Save draft with its own Send bar (Figma 08 Brands B2).
      /^\/offers\/[^/]+$/.test(location.pathname) ||
      // Campaigns and results (Create with Hockia AI slice 4, export 4): a pushed screen with its own New campaign bar.
      location.pathname === '/dashboard/offers' ||
      location.pathname === '/dashboard/offers/new' || /^\/dashboard\/offers\/[^/]+\/edit$/.test(location.pathname) ||
      // Edit club profile: back / Done, no tab bar (Figma 04 Club D1.27).
      location.pathname === '/dashboard/club/edit' ||
      // D5.2 Hockia AI refine over a role's suggestions: full screen with its own composer (Figma 398:291).
      /^\/dashboard\/opportunities\/[^/]+\/suggested\/ask$/.test(location.pathname) ||
      // D4.5 Confirm signing: full screen with its own Yes / Not yet (Figma 390:936).
      /^\/applications\/[^/]+\/signing$/.test(location.pathname)
    setIsHidden(hiddenRoutes.some((route) => location.pathname === route) || isImmersiveMessagesView || isOpportunityDetail || isModalFlow)
  }, [location.pathname, location.search])

  if (isHidden || isKeyboardOpen || chromeHidden) return null

  // While the session resolves, `user` is null for everyone — rendering the
  // guest bar would flash "Join" at a signed-in member. Wait it out.
  if (authLoading) return null

  // Signed in but no profile yet = mid-signup; no bar until onboarding ends.
  if (user && !profile) return null

  if (pageLoading && !arrived) return null

  // The icon (plus the unread dot) sits in a 26 pt box on iOS, or inside the
  // Material pill on Android. `selected` paints the pill; the icon and label
  // colours follow the platform.
  const iconSlot = (node: React.ReactNode, selected: boolean) =>
    ANDROID_CHROME ? (
      <span className={cn('flex h-8 w-16 items-center justify-center rounded-full transition-colors', selected && 'bg-hockia-soft')}>
        <span className="relative flex h-6 w-6 items-center justify-center">{node}</span>
      </span>
    ) : (
      <span className="relative flex h-6 w-6 items-center justify-center">{node}</span>
    )

  const tabClassName = (selected: boolean) =>
    cn(
      ANDROID_CHROME ? TAB_ANDROID : TAB_IOS,
      TAB_FOCUS,
      selected ? (ANDROID_CHROME ? 'text-ink-1' : 'text-brand-text') : (ANDROID_CHROME ? 'text-ink-2' : 'text-ink-3'),
    )

  const labelClassName = cn('hidden min-[360px]:inline', ANDROID_CHROME ? 'text-micro font-semibold' : 'text-[12px] font-medium leading-[16px]')

  const renderTab = (item: NavItem, active: boolean) => {
    const Icon = item.icon
    return (
      <button
        key={item.id}
        type="button"
        onPointerDown={() => { pointerTapRef.current = true }}
        onClick={(e) => {
          void hapticSelection()
          // A tap must not leave the tab focused (the global :focus-visible
          // outline would trail it); keyboard activation has no pointerdown
          // and keeps its focus ring.
          if (pointerTapRef.current) e.currentTarget.blur()
          pointerTapRef.current = false
          handleNavigate(item.path)
        }}
        aria-label={item.label}
        aria-current={active ? 'page' : undefined}
        className={tabClassName(active)}
      >
        {iconSlot(
          <>
            <Icon
              className={cn('h-6 w-6', ANDROID_CHROME && active && 'text-brand-primary')}
              strokeWidth={ANDROID_CHROME && active ? 2.2 : 1.75}
            />
            {item.dot && <span aria-label={t('bottomNav.unread')} className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-brand-primary ring-2 ring-white" />}
          </>,
          active,
        )}
        {/* Labels hide below 360px where five 10px labels no longer share a row. */}
        <span className={labelClassName}>{item.label}</span>
      </button>
    )
  }

  const barClassName = cn(
    'lg:hidden fixed bottom-0 left-0 right-0 z-40 border-t pb-[env(safe-area-inset-bottom)] [transform:translate3d(0,0,0)] [backface-visibility:hidden]',
    ANDROID_CHROME ? 'border-line' : 'border-surface-muted',
    ANDROID_CHROME ? 'bg-surface-subtle' : 'bg-white',
  )
  const rowClassName = ANDROID_CHROME ? 'flex h-20 items-center px-2' : 'flex items-stretch justify-between gap-1 px-3'

  // ── Guest exploration bar ────────────────────────────────────────────────
  // Guests keep a bar on the public explore surface (Community, Opportunities
  // and the profiles they open from there) plus a conversion slot. Anywhere
  // else — sign-in, verify-email, invite, terms — is a focused flow.
  if (!user) {
    const GUEST_BAR_ROUTES = [
      '/world', '/opportunities', '/community',
      '/players', '/coaches', '/clubs', '/umpires', '/brands', '/members', '/marketplace', '/post',
    ]
    const onExploreArea = GUEST_BAR_ROUTES.some((r) => location.pathname === r || location.pathname.startsWith(r + '/'))
    if (!onExploreArea) return null

    const guestItems: NavItem[] = [
      { id: 'community', label: t('bottomNav.community'), path: '/community', icon: CommunityIcon },
      { id: 'opportunities', label: t('bottomNav.opportunities'), path: '/opportunities', icon: OpportunitiesIcon },
    ]

    return (
      <>
        <div className={cn('h-20 lg:hidden', surface.room)} aria-hidden="true" />
        <nav className={barClassName} aria-label={t('bottomNav.guestLabel')}>
          <div className={rowClassName}>
            {guestItems.map((item) => renderTab(item, isActive(item.path)))}
            {/* Conversion slot: a filled pill reads as an action, so the two
                areas stay legible as "places". Log in lives in the header. */}
            <button
              type="button"
              onClick={() => {
                void hapticSelection()
                trackSignupCtaClick('guest_nav')
                handleNavigate('/signup')
              }}
              className={cn(ANDROID_CHROME ? TAB_ANDROID : TAB_IOS, 'text-hockia-primary active:scale-95')}
              aria-label={t('bottomNav.createProfile')}
            >
              {iconSlot(
                <span className={cn('flex items-center justify-center rounded-full bg-hockia-primary', ANDROID_CHROME ? 'h-6 w-6' : 'h-[26px] w-[26px]')}>
                  <UserPlus className="h-[15px] w-[15px] text-white" strokeWidth={2.5} />
                </span>,
                false,
              )}
              <span className={cn(labelClassName, 'font-semibold')}>{t('bottomNav.join')}</span>
            </button>
          </div>
        </nav>
      </>
    )
  }

  // Phone navigation v2 (founder 2026-12-10, decision 2): a floating pill,
  // the same on iOS and Android and for every role. Five icons, no labels
  // (each keeps its accessible name), a violet dot for unread, no counts.
  // With Camps & brands on (founder 2026-12-28) Activity leaves the bar for the
  // bell in the top bar (HeaderBell). Off:
  // Activity opens today's Inbox › Activity and Messages today's Inbox, until
  // slice 2 makes them their own roots. Profile left the bar for the drawer.
  const segmentDots = inboxDots
  const navItems: (NavItem & { tab: TabId })[] = [
    { id: 'home', tab: 'home', label: t('bottomNav.home'), path: '/home', icon: HomeIcon },
    { id: 'community', tab: 'community', label: t('bottomNav.community'), path: '/community', icon: CommunityIcon },
    { id: 'opportunities', tab: 'opportunities', label: t('bottomNav.opportunities'), path: '/opportunities', icon: OpportunitiesIcon },
    // Never a dot because of a camp or a brand.
    campsPageOn()
      ? { id: 'camps', tab: 'camps', label: t('bottomNav.camps'), path: '/marketplace', icon: CampsIcon }
      : { id: 'activity', tab: 'activity', label: t('bottomNav.activity'), path: '/inbox/activity', icon: NotificationsIcon, dot: segmentDots.activity || segmentDots.requests },
    { id: 'messages', tab: 'messages', label: t('bottomNav.messages'), path: '/inbox', icon: MessagesIcon, dot: segmentDots.messages },
  ]
  const current = tabForPath(location.pathname)

  return (
    <>
      {/* Spacer so content never ends behind the floating bar */}
      <div className={cn('h-24 lg:hidden', surface.room)} aria-hidden="true" data-testid="tab-bar-room" />

      {/* Strip under the clock on the root tabs once content scrolls under it.
          Home's header draws its own; detail screens carry their own top bars. */}
      <StatusBarStrip enabled={current !== null && current !== 'home' && isRootPath(location.pathname)} />

      {/* Soft fade to the surface behind the pill (decision 10). */}
      <div aria-hidden="true" className={`pointer-events-none fixed inset-x-0 bottom-0 z-[39] h-[calc(env(safe-area-inset-bottom)+88px)] bg-gradient-to-t to-transparent transition-opacity duration-[250ms] lg:hidden ${surface.fade}`} ref={placeStackBar} data-stack-bar style={{ opacity: scrolledAway ? 0 : 1 }} />
      <nav
        ref={placeStackBar}
        data-stack-bar
        aria-label={t('bottomNav.mainLabel')}
        // Clears the iOS home indicator and the Android gesture bar: the
        // WebView is not edge-to-edge, so the inset is 0 there and the 12 pt floor applies.
        className="fixed inset-x-4 bottom-[max(env(safe-area-inset-bottom),12px)] z-40 mx-auto max-w-[420px] rounded-full bg-white/95 shadow-[0_8px_28px_rgba(17,12,34,0.14),0_0_0_1px_rgba(17,12,34,0.05)] backdrop-blur-xl [backface-visibility:hidden] transition-transform duration-[250ms] ease-[cubic-bezier(.2,0,0,1)] lg:hidden"
        style={{ transform: scrolledAway ? 'translate3d(0, calc(100% + 24px + env(safe-area-inset-bottom)), 0)' : 'translate3d(0, 0, 0)' }}
        data-hidden={scrolledAway || undefined}
        data-testid="tab-bar-pill"
      >
        <div className="flex h-16 items-center justify-between px-2">
          {navItems.map((item) => {
            const Icon = item.icon
            const active = current === item.tab
            return (
              <button
                key={item.id}
                type="button"
                onPointerDown={() => { pointerTapRef.current = true }}
                onClick={(e) => {
                  void hapticSelection()
                  if (pointerTapRef.current) e.currentTarget.blur()
                  pointerTapRef.current = false
                  handleNavigate(item.path)
                }}
                aria-label={item.label}
                aria-current={active ? 'page' : undefined}
                className={cn('flex h-12 w-14 items-center justify-center rounded-full transition-colors', TAB_FOCUS, active ? 'bg-hockia-soft text-brand-primary' : 'text-ink-2')}
                data-testid={`tab-${item.id}`}
              >
                <span className="relative flex h-6 w-6 items-center justify-center">
                  <Icon className="h-6 w-6" strokeWidth={active ? 2 : 1.75} />
                  {item.dot && <span aria-label={t('bottomNav.unread')} className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-brand-primary ring-2 ring-white" />}
                </span>
              </button>
            )
          })}
        </div>
      </nav>
    </>
  )
}
