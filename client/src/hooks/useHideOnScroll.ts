import { useEffect, useState } from 'react'
import { pageScrollY } from '@/hooks/useBodyScrollLock'

/**
 * Home v1 motion (95:1012 §1): on phones the header slides away when the page
 * scrolls down > 8 pt and returns on any scroll up > 4 pt; always shown within
 * 48 pt of the top. Transform only, one passive listener, rAF-throttled.
 * Reduce Motion: the header stays put.
 *
 * Shared since nav v2 (decision 10): the Home header, the pill bar on Home,
 * Community and Opportunities, and Community's compact bar.
 */
export function useHideOnScroll(enabled: boolean) {
  const [hidden, setHidden] = useState(false)
  const [edge, setEdge] = useState(0)
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    let last = pageScrollY()
    let anchor = last // where the current scroll direction started
    let dir = 0
    let frame = 0
    const onScroll = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        const y = Math.max(0, pageScrollY())
        setEdge(Math.min(1, y / 24))
        const d = Math.sign(y - last)
        if (d !== 0 && d !== dir) { dir = d; anchor = last }
        if (y <= 48) setHidden(false)
        else if (dir > 0 && y - anchor > 8) setHidden(true)
        else if (dir < 0 && anchor - y > 4) setHidden(false)
        last = y
      })
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => { window.removeEventListener('scroll', onScroll); cancelAnimationFrame(frame) }
  }, [enabled])
  return { hidden: enabled && hidden, edge: enabled ? edge : 0 }
}
