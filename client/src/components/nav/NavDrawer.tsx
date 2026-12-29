import { useEffect, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { BadgeCheck, ClipboardList, Menu, Eye, Flag, Handshake, Medal, Megaphone, MessageSquareQuote, Package, Shirt, Trophy } from 'lucide-react'
import {
  BenefitVisaIcon, CalendarIcon, ClubIcon, CommunityIcon, InfoIcon, LocationIcon, NewPostIcon,
  OpportunitiesIcon, SearchIcon, SettingsIcon,
} from '@/components/icons/HockiaIcons'
import Avatar from '@/components/Avatar'
import { isTopFocusTrap, useFocusTrap } from '@/hooks/useFocusTrap'
import { useBodyScrollLock } from '@/hooks/useBodyScrollLock'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuthStore } from '@/lib/auth'
import { useCommonT } from '@/i18n/ns/common'
import { positionLabel, roleLabel } from '@/lib/identity'
import { DRAWER_FOOTER, drawerGroups, drawerSwipeCloses, isDrawerRole, viewProfileKey, type DrawerIcon, type DrawerRow } from '@/lib/navDrawer'
import { SPRING, animateSpring, prefersReducedMotion, springValue, stopSpring } from '@/lib/spring'
import { cn } from '@/lib/utils'
import { useNavDrawer } from './navDrawerStore'

type IconC = React.ComponentType<{ className?: string; strokeWidth?: number }>
// Distinct icons per row (UX 2026-12-12: the Figma placeholders shared a tick
// and a plus box). Hockia icon set first, Lucide where the set has none.
const ICONS: Record<DrawerIcon, IconC> = {
  search: SearchIcon,
  post: NewPostIcon,
  squad: CommunityIcon,
  club: ClubIcon,
  viewers: Eye,
  applied: OpportunitiesIcon,
  availability: CalendarIcon,
  passports: BenefitVisaIcon,
  references: MessageSquareQuote,
  friends: CommunityIcon,
  partnerships: Trophy,
  myOpportunities: ClipboardList,
  campaigns: Megaphone,
  ambassadors: BadgeCheck,
  followers: CommunityIcon,
  products: Package,
  openToPartners: Handshake,
  matches: Flag,
  level: Medal,
  marketplace: Shirt,
  world: LocationIcon,
  settings: SettingsIcon,
  help: InfoIcon,
}

/**
 * Phone navigation v2, left drawer (Figma "32 Navigation v2", club 247:305,
 * player 247:708, coach 258:902, brand 258:1286, umpire 258:1652). Header:
 * photo or crest, name, role line, View profile. Then the role's group,
 * Explore, and Settings + Help and feedback at the foot. Phones only.
 *
 * Opens by tap only (no edge swipe, so it never fights the iOS back swipe).
 * A right-to-left drag moves it with the finger and closes it past a third
 * of its width or on a fast flick (UX 2026-12-12). Scrim, Escape and Android Back close it: it holds a focus trap, which is
 * what lib/nativeBack counts as an open overlay. Reduce Motion: it fades in
 * instead of sliding.
 */
export default function NavDrawer() {
  const open = useNavDrawer((s) => s.open)
  const close = useNavDrawer((s) => s.close)
  const t = useCommonT()
  // Plain auth + router hooks (not useNavigation, which starts the unread subscriptions).
  const profile = useAuthStore((st) => st.profile)
  const location = useLocation()
  const navigate = useNavigate()
  const handleNavigate = (to: string) => navigate(to)
  const panelRef = useRef<HTMLDivElement>(null)
  const scrimRef = useRef<HTMLDivElement>(null)
  useFocusTrap({ containerRef: panelRef, isActive: open })
  // Swipe to close: where the drag started, and whether it reads as horizontal.
  const drag = useRef<{ x: number; y: number; t: number; dx: number; horizontal: boolean | null } | null>(null)
  // A drag is never a tap: the click that follows a horizontal drag is swallowed.
  const draggedAt = useRef(0)
  useBodyScrollLock(open)

  // Any navigation (a row, Back, a link elsewhere) closes it.
  useEffect(() => { close() }, [location.pathname, location.search, close])

  useEffect(() => {
    if (!open) return
    document.dispatchEvent(new Event('hockia:overlay-opened'))
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isTopFocusTrap(panelRef.current)) close()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, close])

  useLayoutEffect(() => {
    if (!open) return
    const panel = panelRef.current
    const scrim = scrimRef.current
    if (!panel) return
    if (prefersReducedMotion()) {
      // Reduce Motion: a short fade, no slide.
      panel.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: 'ease-out' })
      scrim?.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: 'ease-out' })
      return
    }
    const from = panel.getBoundingClientRect().width || 320
    const value = springValue(1, (p) => {
      panel.style.transform = p <= 0.0005 ? '' : `translate3d(${(-p * from).toFixed(2)}px, 0, 0)`
      if (scrim) scrim.style.opacity = String(1 - Math.min(1, Math.max(0, p)))
    })
    value.onUpdate(1)
    animateSpring(value, 0, SPRING.sheetOpen)
    return () => {
      stopSpring(value)
      panel.style.transform = ''
      if (scrim) scrim.style.opacity = ''
    }
  }, [open])

  if (!open || !profile || !isDrawerRole(profile.role) || typeof document === 'undefined') return null
  const role = profile.role
  const groups = drawerGroups(role, { recruits: Boolean((profile as { coach_recruits_for_team?: boolean | null }).coach_recruits_for_team) })
  const go = (to: string) => { close(); handleNavigate(to) }

  const setOffset = (off: number) => {
    const panel = panelRef.current
    if (!panel) return
    const width = panel.getBoundingClientRect().width || 320
    panel.style.transform = off === 0 ? '' : `translate3d(${off.toFixed(2)}px, 0, 0)`
    if (scrimRef.current) scrimRef.current.style.opacity = off === 0 ? '' : String(Math.max(0, 1 + off / width))
  }
  const onTouchStart = (e: React.TouchEvent) => {
    const p = e.touches[0]
    drag.current = { x: p.clientX, y: p.clientY, t: performance.now(), dx: 0, horizontal: null }
  }
  const onTouchMove = (e: React.TouchEvent) => {
    const d = drag.current
    if (!d) return
    const p = e.touches[0]
    const dx = p.clientX - d.x
    const dy = p.clientY - d.y
    // Decide once, after 8 px: a leftward horizontal drag moves the drawer; anything else scrolls it.
    if (d.horizontal === null && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) d.horizontal = Math.abs(dx) > Math.abs(dy) && dx < 0
    if (!d.horizontal) return
    d.dx = Math.min(0, dx)
    setOffset(d.dx)
  }
  const onTouchEnd = () => {
    const d = drag.current
    drag.current = null
    if (!d?.horizontal) return
    draggedAt.current = performance.now()
    const width = panelRef.current?.getBoundingClientRect().width || 320
    if (drawerSwipeCloses(d.dx, performance.now() - d.t, width)) { close(); return }
    if (prefersReducedMotion()) { setOffset(0); return }
    // Not far enough: spring back to open.
    const value = springValue(-d.dx / width, (p) => setOffset(p <= 0.0005 ? 0 : -p * width))
    animateSpring(value, 0, SPRING.sheetOpen)
  }
  const place = (profile as { base_location?: string | null }).base_location
  // The stored position is our own enum: show its label in the member's language.
  const position = role === 'player' || role === 'coach' ? positionLabel((profile as { position?: string | null }).position) : null
  const roleLine = [roleLabel(role), position || (role === 'club' && place ? t('navDrawer.inPlace', { place }) : null)].filter(Boolean).join(role === 'club' ? ' ' : ', ')

  const renderRow = (r: DrawerRow) => {
    const Icon = ICONS[r.icon]
    return (
      <li key={r.id}>
        <button
          type="button"
          onClick={() => go(r.to)}
          className="flex min-h-11 w-full items-center gap-3.5 rounded-xl px-1 text-left text-[17px] font-medium leading-[22px] text-ink-1 active:bg-surface-muted"
          data-testid={`nav-drawer-${r.id}`}
        >
          <Icon className="h-6 w-6 shrink-0 text-ink-1" strokeWidth={1.75} />
          <span>{t(`navDrawer.rows.${r.labelKey}` as never)}</span>
        </button>
      </li>
    )
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[9000] lg:hidden"
      role="presentation"
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={onTouchEnd}
      onClickCapture={(e) => {
        if (performance.now() - draggedAt.current < 500) { e.preventDefault(); e.stopPropagation() }
      }}
    >
      <div ref={scrimRef} className="absolute inset-0 bg-black/40" onClick={close} aria-hidden="true" data-testid="nav-drawer-scrim" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={t('navDrawer.label')}
        tabIndex={-1}
        className="absolute inset-y-0 left-0 flex w-[min(81.5vw,340px)] flex-col overflow-y-auto rounded-r-[28px] bg-white pb-[max(env(safe-area-inset-bottom),12px)] pl-5 pr-4 pt-[calc(env(safe-area-inset-top)+16px)] shadow-[8px_0_30px_rgba(0,0,0,0.12)] focus:outline-none"
        data-testid="nav-drawer"
      >
        <div className="pb-4">
          <Avatar src={profile.avatar_url} size="lg" loading="eager" role={role} className="!h-14 !w-14" />
          <p className="mt-3 text-[20px] font-semibold leading-[26px] text-ink-1">{profile.full_name}</p>
          <p className="text-[14px] leading-[20px] text-ink-2">{roleLine}</p>
          <button type="button" onClick={() => go('/dashboard/profile')} className="-ml-1 mt-1 min-h-11 px-1 text-[16px] font-medium text-brand-text" data-testid="nav-drawer-view-profile">
            {t(`navDrawer.${viewProfileKey(role)}` as never)}
          </button>
        </div>

        {groups.map((g) => (
          <nav key={g.id} aria-label={t(`navDrawer.groups.${g.titleKey}` as never)} className="border-t border-line py-3">
            <p className="px-1 pb-1 text-[12px] font-semibold uppercase leading-[16px] tracking-[0.08em] text-ink-3">{t(`navDrawer.groups.${g.titleKey}` as never)}</p>
            <ul>{g.rows.map(renderRow)}</ul>
          </nav>
        ))}

        <div className="mt-auto border-t border-line pt-3">
          <ul>{DRAWER_FOOTER.map(renderRow)}</ul>
        </div>
      </div>
    </div>,
    document.body,
  )
}

/** Small round avatar button that opens the drawer (root top bar, phones). */
export function DrawerAvatarButton({ className }: { className?: string }) {
  const t = useCommonT()
  const show = useNavDrawer((s) => s.show)
  const profile = useAuthStore((st) => st.profile)
  if (!profile) return null
  return (
    <button
      type="button"
      onClick={show}
      aria-label={t('navDrawer.open')}
      aria-haspopup="dialog"
      className={cn('flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full', className)}
      data-testid="nav-drawer-open"
    >
      <Avatar src={profile.avatar_url} size="sm" loading="eager" role={profile.role} className="!h-[36px] !w-[36px]" />
    </button>
  )
}

/**
 * The menu icon on the member's own Profile (decision 11 of the Create with
 * Hockia AI spec, amending nav v2 decision 7): top-left, where a visitor sees
 * Back, it opens the same drawer. `className` carries the hero's glass style.
 */
export function DrawerMenuButton({ className }: { className?: string }) {
  const t = useCommonT()
  const show = useNavDrawer((s) => s.show)
  return (
    <button type="button" onClick={show} aria-label={t('navDrawer.open')} aria-haspopup="dialog" className={cn(className, 'lg:invisible')} data-testid="profile-menu">
      <Menu className="h-[22px] w-[22px]" strokeWidth={1.8} />
    </button>
  )
}
