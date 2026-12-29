import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { NotificationsIcon } from '@/components/icons/HockiaIcons'
import { useInboxSegmentDots } from '@/hooks/useInboxSegmentDots'
import { useAuthStore } from '@/lib/auth'
import { bellPointerDue, bellPointerSeen, campsPageOn } from '@/lib/campsSwitch'
import { isRootPath, tabForPath } from '@/lib/navDrawer'
import { trackDbEvent } from '@/lib/trackDbEvent'
import { useCommonT } from '@/i18n/ns/common'

/**
 * Notifications in the top bar of the five main pages on phones, second from
 * the right (founder 2026-12-28), while Camps & brands holds Activity's place
 * in the menu. Same dot and source as that tab. Draws nothing with the switch
 * off, on inner pages and for visitors. `compact`: the bar that stands in once
 * the page has scrolled; the one-time pointer stays with the page's own bar.
 */
export function HeaderBell({ compact = false }: { compact?: boolean }) {
  const { pathname } = useLocation()
  const signedIn = useAuthStore((s) => Boolean(s.user && s.profile))
  if (!campsPageOn() || !signedIn || !isRootPath(pathname)) return null
  return <Bell page={tabForPath(pathname)} compact={compact} />
}

function Bell({ page, compact }: { page: string | null; compact: boolean }) {
  const t = useCommonT()
  const navigate = useNavigate()
  const dots = useInboxSegmentDots()
  const createdAt = useAuthStore((s) => s.user?.created_at)
  const fresh = dots.activity || dots.requests
  const [pointing, setPointing] = useState(() => !compact && bellPointerDue(createdAt))
  useEffect(() => {
    if (!pointing) return
    const close = () => { bellPointerSeen(); setPointing(false) }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [pointing])
  return (
    <span className="relative shrink-0 lg:hidden">
      <button
        type="button"
        onClick={() => { trackDbEvent('bell_open', undefined, undefined, { page, dot: fresh }); navigate('/inbox/activity') }}
        aria-label={fresh ? t('bottomNav.bellNew') : t('bottomNav.bell')}
        className="flex h-[44px] w-[44px] items-center justify-center rounded-full text-ink-1 active:bg-surface-muted"
        data-testid={compact ? 'header-bell-compact' : 'header-bell'}
      >
        <span className="relative flex h-[24px] w-[24px] items-center justify-center">
          <NotificationsIcon className="h-[24px] w-[24px]" strokeWidth={1.75} />
          {fresh && <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-brand-primary ring-2 ring-white" data-testid="header-bell-dot" />}
        </span>
      </button>
      {pointing && (
        <span role="status" className="absolute -right-[44px] top-full z-40 mt-1 w-max max-w-[240px] rounded-[12px] bg-ink-1 px-3 py-2 text-[13px] font-semibold leading-[18px] text-white shadow-float" data-testid="bell-pointer">
          <span aria-hidden="true" className="absolute -top-1 right-[61px] h-2.5 w-2.5 rotate-45 rounded-[2px] bg-ink-1" />
          <span className="relative">{t('bottomNav.bellMoved')}</span>
        </span>
      )}
    </span>
  )
}
