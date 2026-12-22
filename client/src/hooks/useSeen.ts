import { useEffect, useState } from 'react'

/**
 * True once the element has come into view, and from then on. For entrances
 * that play once. The ref is a function, so an element that arrives later
 * (after its data) is watched too. True from the start where there is no
 * observer, so nothing stays hidden.
 */
export function useSeen<T extends Element>(margin = '0px 0px -18% 0px') {
  const [element, ref] = useState<T | null>(null)
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    if (seen || !element) return
    const io = new IntersectionObserver(([entry]) => entry.isIntersecting && setSeen(true), { rootMargin: margin })
    io.observe(element)
    return () => io.disconnect()
  }, [seen, element, margin])
  return { ref, seen }
}
