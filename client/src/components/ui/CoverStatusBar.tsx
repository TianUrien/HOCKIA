import { useEffect, useRef, useState, type RefObject } from 'react'
import { setStatusBarForBackground } from '@/lib/nativeUi'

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
export function CoverStatusBar({ cover }: { cover: RefObject<HTMLElement | null> }) {
  const strip = useRef<HTMLDivElement>(null)
  const [past, setPast] = useState(false)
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
  useEffect(() => { void setStatusBarForBackground(past ? 'light-bg' : 'dark-bg') }, [past])
  useEffect(() => () => { void setStatusBarForBackground('light-bg') }, [])
  return (
    <div
      ref={strip}
      aria-hidden="true"
      className={`pointer-events-none fixed inset-x-0 top-0 z-30 h-[env(safe-area-inset-top)] bg-white/95 backdrop-blur-[12px] lg:hidden ${past ? '' : 'invisible'}`}
      data-testid="cover-status-strip"
      data-past={past}
    />
  )
}
