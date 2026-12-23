import { useEffect, useRef, useState, type RefObject } from 'react'
import { setStatusBarForBackground } from '@/lib/nativeUi'
import { afterPaint } from '@/lib/afterPaint'

/**
 * The clock and battery over a dark cover: light while any of the cover is
 * still behind them, dark once its lower edge has passed, with a white strip
 * so the page never runs bare under them. They used to turn dark 80 px early,
 * black on the dark cover (simulator, 2026-12-16).
 *
 * `cover` is the element that holds the cover. Works for a page that scrolls
 * the window and for one with its own scrolling box. On desktop and the web
 * the strip has no height.
 */
export function CoverStatusBar({ cover, covered }: { cover: RefObject<HTMLElement | null>; /** A screen whose own top bar takes over before the cover has gone says when: the clock turns dark with that bar. */ covered?: boolean }) {
  const strip = useRef<HTMLDivElement>(null)
  const [coverGone, setPast] = useState(false)
  const past = covered ?? coverGone
  useEffect(() => {
    const update = () => {
      const el = cover.current
      if (el) setPast(el.getBoundingClientRect().bottom <= (strip.current?.offsetHeight ?? 0))
    }
    update()
    // Captured: an inner box's scroll event does not bubble to the document.
    document.addEventListener('scroll', update, { passive: true, capture: true })
    return () => document.removeEventListener('scroll', update, { capture: true })
  }, [cover])
  useEffect(() => {
    if (past) { void setStatusBarForBackground('light-bg'); return }
    // Light glyphs only once the cover is painted behind them.
    return afterPaint(() => { void setStatusBarForBackground('dark-bg') })
  }, [past])
  useEffect(() => () => { void setStatusBarForBackground('light-bg') }, [])
  return (
    <div
      ref={strip}
      aria-hidden="true"
      className={`pointer-events-none fixed inset-x-0 top-0 z-30 h-[env(safe-area-inset-top)] bg-white lg:hidden ${past ? '' : 'invisible'}`}
      data-testid="cover-status-strip"
      data-past={past}
    />
  )
}
