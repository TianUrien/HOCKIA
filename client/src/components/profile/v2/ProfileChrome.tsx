import { isPageScrollHeld, pageScrollY } from '@/hooks/useBodyScrollLock'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { chipTone } from '@/components/ui/chipClasses'
import { COMPACT_HEADER_PX, useHeroStatusBar } from './profileChromeHooks'
import { Share } from 'lucide-react'
import { cn } from '@/lib/utils'
import { FaceCircle } from '@/components/home/v1/FaceCircle'
import { BackGlyph } from '@/components/ui/BackGlyph'
import { useProfileT } from '@/i18n/ns/profile'
import { inFrozenStackLayer } from '@/lib/navChrome'

/**
 * Compact header (Figma PR10 / PR11): once the hero has scrolled away, a white
 * bar with back · name · share fades in; the section anchors stick under it.
 */
export function CompactHeader({ name, avatarUrl, role = 'player', visible, owner, onBack, onShare, right }: {
  name: string
  avatarUrl?: string | null
  role?: string
  visible: boolean
  owner: boolean
  onBack?: () => void
  onShare: () => void
  right?: ReactNode
}) {
  const t = useProfileT()
  // Light status-bar glyphs over the hero, dark once this header shows.
  useHeroStatusBar(visible)
  return (
    <div
      className={cn(
        'fixed inset-x-0 top-0 z-40 border-b border-line bg-white/95 pt-[env(safe-area-inset-top)] backdrop-blur-[20px] transition-[opacity,transform] duration-[250ms] ease-[cubic-bezier(.2,0,0,1)] lg:hidden',
        visible ? 'translate-y-0 opacity-100' : 'pointer-events-none -translate-y-2 opacity-0',
      )}
      aria-hidden={!visible}
      data-testid="profile-compact-header"
    >
      <div className="flex items-center gap-1 px-2" style={{ height: COMPACT_HEADER_PX }}>
        {!owner ? (
          <button type="button" onClick={onBack} aria-label={t('profileChrome.back')} tabIndex={visible ? 0 : -1} className="flex h-11 w-11 items-center justify-center text-ink-1"><BackGlyph className="h-6 w-6" strokeWidth={1.8} /></button>
        ) : <span className="w-3" />}
        <FaceCircle url={avatarUrl} name={name} role={role} size="avatar-sm" initialsClassName="text-[11px]" className="mr-1.5 h-[30px] w-[30px] shrink-0" />
        <p className="min-w-0 flex-1 truncate text-body font-semibold text-ink-1">{name}</p>
        <button type="button" onClick={onShare} aria-label={t('profileChrome.share')} tabIndex={visible ? 0 : -1} className="flex h-11 w-11 items-center justify-center text-ink-1"><Share className="h-[22px] w-[22px]" strokeWidth={1.6} /></button>
        {right}
      </div>
    </div>
  )
}

/** Space between the chips and the title under them. */
const TITLE_GAP = 12
/** Where the pinned bars end: the chip row's own place on screen, clock and header included. */
const barsBottom = (nav: HTMLElement | null) => {
  const top = nav ? parseFloat(getComputedStyle(nav).top) : NaN
  return (Number.isFinite(top) ? top : COMPACT_HEADER_PX) + (nav?.getBoundingClientRect().height ?? 0)
}
/** Where a section's title starts, past the section's own space on top. */
const titleTop = (el: HTMLElement) => el.getBoundingClientRect().top + (parseFloat(getComputedStyle(el).paddingTop) || 0)

export interface AnchorItem { id: string; label: string }

/**
 * Sticky section anchors (chips 34 visual / 44 hit). The chip for the section
 * under the header is the dark one; tapping scrolls to that section.
 */
export function SectionAnchors({ items, refreshKey }: { items: AnchorItem[]; /** Change it when sections mount late (data loaded) so they get observed. */ refreshKey?: string | number | boolean }) {
  const t = useProfileT()
  const [active, setActive] = useState(items[0]?.id ?? null)
  const rowRef = useRef<HTMLDivElement>(null)
  const navRef = useRef<HTMLElement>(null)
  const ids = items.map((i) => i.id).join(',')
  // A tapped chip stays the current one while its smooth scroll runs, so
  // sections passing through the band don't steal the highlight (QA F1).
  const pinnedUntil = useRef(0)

  useEffect(() => {
    // The current section is the last one whose title has reached its
    // place under the sticky chip row. Worked out from positions on every scroll frame, so a
    // short section that left the screen never stays highlighted (an
    // IntersectionObserver band kept "Videos" over References and Career on
    // the founder's iPhone, 18 Dec).
    let frame = 0
    const pick = () => {
      frame = 0
      // Under a pushed screen the window scrolls that screen, not this profile.
      if (Date.now() < pinnedUntil.current || inFrozenStackLayer(rowRef.current) || !items.length) return
      // At the top of the page the first chip is the current one.
      if (pageScrollY() < 40) { setActive(items[0].id); return }
      // At the very bottom the last section can't reach the line (it's too
      // short to scroll up to the top), so the last chip becomes current.
      if (!isPageScrollHeld() && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) { setActive(items[items.length - 1].id); return }
      // The line a tap scrolls a title to, and the pixels a scroll may stop short.
      const line = barsBottom(navRef.current) + TITLE_GAP + 2
      let current = items[0].id
      for (const item of items) {
        const el = document.getElementById(item.id)
        if (el && titleTop(el) <= line) current = item.id
      }
      setActive(current)
    }
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(pick) }
    pick()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => { if (frame) cancelAnimationFrame(frame); window.removeEventListener('scroll', onScroll) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids, refreshKey])

  // Keep the active chip in view in the row: scroll the ROW only.
  // scrollIntoView also scrolled the page until the row was on screen, so a
  // profile opened ~80 px down by itself while its data landed (simulator,
  // 2026-11-28).
  useEffect(() => {
    const row = rowRef.current
    const chip = row?.querySelector<HTMLElement>(`[data-anchor="${active}"]`)
    if (!row || !chip) return
    const left = row.scrollLeft + (chip.getBoundingClientRect().left - row.getBoundingClientRect().left) - (row.clientWidth - chip.offsetWidth) / 2
    if (typeof row.scrollTo === 'function') row.scrollTo({ left: Math.max(0, left), behavior: 'smooth' })
    else row.scrollLeft = Math.max(0, left)
  }, [active])

  const go = (id: string) => {
    const el = document.getElementById(id)
    if (!el) return
    const top = titleTop(el) + window.scrollY - barsBottom(navRef.current) - TITLE_GAP
    pinnedUntil.current = Date.now() + 1000
    window.scrollTo({ top, behavior: 'smooth' })
    setActive(id)
  }

  // One section has nothing to jump to.
  if (items.length < 2) return null
  return (
    <nav
      ref={navRef}
      // Phone: under the compact header; desktop: under the app header.
      className="sticky top-[calc(env(safe-area-inset-top)+52px)] z-30 bg-white/95 backdrop-blur-[20px] lg:top-[77px]"
      aria-label={t('profileChrome.sections')}
      data-testid="profile-anchors"
    >
      <div ref={rowRef} className="flex gap-2 overflow-x-auto px-4 pb-1.5 pt-3.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            data-anchor={item.id}
            onClick={() => go(item.id)}
            aria-current={active === item.id ? 'true' : undefined}
            className="relative flex h-11 shrink-0 items-center"
          >
            <span className={cn('flex h-[34px] items-center rounded-full px-3.5 text-secondary font-semibold transition-colors duration-150', chipTone(active === item.id))}>
              {item.label}
            </span>
          </button>
        ))}
      </div>
    </nav>
  )
}
