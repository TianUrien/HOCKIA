/**
 * Keep an element where it sits on screen while the page above it re-lays out
 * (About save, 2026-12-13: the "next step" card at the top of the profile can
 * change once a bio exists). WebKit has no scroll anchoring, so for `ms` this
 * corrects window scroll each frame by how far the element drifted. The
 * member's own scroll or touch ends it at once.
 */
export function holdInView(el: Element | null, ms = 1500): () => void {
  if (!el || typeof window === 'undefined') return () => {}
  const top0 = el.getBoundingClientRect().top
  const end = performance.now() + ms
  let raf = 0
  let stopped = false
  const stop = () => {
    if (stopped) return
    stopped = true
    cancelAnimationFrame(raf)
    window.removeEventListener('touchstart', stop)
    window.removeEventListener('wheel', stop)
    window.removeEventListener('keydown', stop)
  }
  const tick = () => {
    if (stopped) return
    // While a sheet locks the page (body position: fixed), scrolling is moot.
    if (el.isConnected && getComputedStyle(document.body).position !== 'fixed') {
      const drift = el.getBoundingClientRect().top - top0
      if (Math.abs(drift) >= 1) window.scrollBy(0, drift)
    }
    if (performance.now() < end) raf = requestAnimationFrame(tick)
    else stop()
  }
  window.addEventListener('touchstart', stop, { passive: true })
  window.addEventListener('wheel', stop, { passive: true })
  window.addEventListener('keydown', stop)
  raf = requestAnimationFrame(tick)
  return stop
}
