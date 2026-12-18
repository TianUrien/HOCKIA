import { useEffect, useState } from 'react'
import { pageScrollY } from '@/hooks/useBodyScrollLock'

/**
 * Phones: the strip behind the status bar (clock, battery) once content
 * scrolls under it: white 80 % with a 20 pt blur, fading in over the first
 * 24 pt of scroll, the same as Home's header strip (UX 2026-12-12). Shown as
 * soon as the page leaves the top, so text never runs bare under the clock.
 * On desktop and Android the inset is 0, so it takes no space.
 */
export function StatusBarStrip({ enabled = true, solid = false }: {
  enabled?: boolean
  /** Full-screen pages without a header (sign-in, sign-up): a page-coloured
   *  backdrop that is always there, so a field iOS scrolls into view after the
   *  keyboard or the password prompt never puts the title bare under the clock
   *  (founder's iPhone, 18 Dec). Tablets get the page's grey. */
  solid?: boolean
}) {
  const [edge, setEdge] = useState(0)
  useEffect(() => {
    if (!enabled || solid || typeof window === 'undefined') { setEdge(0); return }
    let frame = 0
    const update = () => { frame = 0; setEdge(Math.min(1, Math.max(0, pageScrollY()) / 24)) }
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update) }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => { window.removeEventListener('scroll', onScroll); cancelAnimationFrame(frame) }
  }, [enabled, solid])
  if (!enabled) return null
  return (
    <div
      aria-hidden="true"
      className={solid
        ? 'pointer-events-none fixed inset-x-0 top-0 z-[29] h-[env(safe-area-inset-top)] bg-white md:bg-surface-subtle lg:hidden'
        : 'pointer-events-none fixed inset-x-0 top-0 z-[29] h-[env(safe-area-inset-top)] bg-white/80 backdrop-blur-[20px] lg:hidden'}
      style={solid ? undefined : { opacity: edge }}
      data-testid="status-bar-strip"
    />
  )
}
