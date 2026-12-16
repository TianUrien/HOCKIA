import { useEffect, useState } from 'react'
import { pageScrollY } from '@/hooks/useBodyScrollLock'

/**
 * Phones: the strip behind the status bar (clock, battery) once content
 * scrolls under it: white 80 % with a 20 pt blur, fading in over the first
 * 24 pt of scroll, the same as Home's header strip (UX 2026-12-12). Shown as
 * soon as the page leaves the top, so text never runs bare under the clock.
 * On desktop and Android the inset is 0, so it takes no space.
 */
export function StatusBarStrip({ enabled = true }: { enabled?: boolean }) {
  const [edge, setEdge] = useState(0)
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') { setEdge(0); return }
    let frame = 0
    const update = () => { frame = 0; setEdge(Math.min(1, Math.max(0, pageScrollY()) / 24)) }
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update) }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => { window.removeEventListener('scroll', onScroll); cancelAnimationFrame(frame) }
  }, [enabled])
  if (!enabled) return null
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-x-0 top-0 z-[29] h-[env(safe-area-inset-top)] bg-white/80 backdrop-blur-[20px] lg:hidden"
      style={{ opacity: edge }}
      data-testid="status-bar-strip"
    />
  )
}
