import { useEffect, useState, type RefObject } from 'react'

/**
 * True once `mark` (the page's own controls) has gone under `bar` (its
 * CompactBar). Measured from the bar itself: its height includes the room
 * under the phone's clock.
 */
export function usePassedTop(mark: RefObject<HTMLElement | null>, bar: RefObject<HTMLElement | null>, enabled: boolean): boolean {
  const [passed, setPassed] = useState(false)
  useEffect(() => {
    const el = mark.current
    if (!el || !enabled || typeof IntersectionObserver === 'undefined') { setPassed(false); return }
    const height = bar.current?.offsetHeight ?? 0
    const io = new IntersectionObserver(([entry]) => setPassed(!entry.isIntersecting && entry.boundingClientRect.top < height), { rootMargin: `-${height}px 0px 0px 0px` })
    io.observe(el)
    return () => io.disconnect()
  }, [mark, bar, enabled])
  return passed
}
