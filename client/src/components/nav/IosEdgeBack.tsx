import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Capacitor } from '@capacitor/core'
import { EDGE_ZONE, currentDetailBack, currentEdgeDrag, edgeBackAllowed, edgeBackCommits, type EdgeDrag } from '@/lib/edgeBack'
import { backGuardHoldsSwipe, backOverlayCount, pressEscape, runBackGuard } from '@/lib/nativeBack'
import { SHEET_VELOCITY_WINDOW_MS, sheetDragVelocity } from '@/lib/sheetDrag'
import { SPRING, animateSpring, prefersReducedMotion, springValue } from '@/lib/spring'

/**
 * iOS edge swipe back on detail screens (lib/edgeBack.ts has the rules).
 *
 * The screen follows the finger; behind it a page-coloured layer slides in
 * from 30 % on the left under a light dim that lifts as the drag goes on (the
 * web view has no picture of the previous screen to show). Past 35 % of the
 * width or on a flick it commits and goes back; otherwise it springs back.
 * With an overlay open the swipe closes the overlay instead and nothing moves;
 * a screen with unsaved changes stays put too and asks.
 * Reduce Motion: nothing follows the finger; a commit fades the screen.
 */
export default function IosEdgeBack({ force = false }: { force?: boolean }) {
  const location = useLocation()
  const navigate = useNavigate()
  // A PushStack (Edit profile and other profile sub-screens) takes the swipe
  // over and moves only its top layer; other detail screens move the page.
  const enabled = force || Capacitor.getPlatform() === 'ios'
  const pathRef = useRef(location.pathname)
  pathRef.current = location.pathname

  useEffect(() => {
    if (!enabled) return
    const root = document.getElementById('root')
    if (!root) return

    let start: { x: number; y: number; t: number; overlay: boolean; stack: EdgeDrag | null } | null = null
    let horizontal: boolean | null = null
    let dx = 0
    let moved = false
    let samples: Array<{ y: number; t: number }> = []
    let under: HTMLDivElement | null = null
    let peek: HTMLDivElement | null = null

    const goBack = (): boolean => {
      const detail = currentDetailBack()
      if (detail) { detail(); return true }
      const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0
      if (idx > 0) { navigate(-1); return true }
      return false
    }

    const mountUnder = () => {
      if (under) return
      under = document.createElement('div')
      under.setAttribute('aria-hidden', 'true')
      under.dataset.testid = 'edge-back-under'
      under.style.cssText = 'position:fixed;inset:0;z-index:0;pointer-events:none;background:rgba(0,0,0,0.1)'
      peek = document.createElement('div')
      peek.style.cssText = `position:absolute;inset:0;background:${getComputedStyle(document.body).backgroundColor || '#fff'};transform:translate3d(-30%,0,0)`
      under.appendChild(peek)
      document.body.insertBefore(under, root)
      root.style.position = 'relative'
      root.style.zIndex = '1'
      root.style.background = getComputedStyle(document.body).backgroundColor || '#fff'
    }

    const setOffset = (off: number) => {
      const w = window.innerWidth
      const p = Math.min(1, Math.max(0, off / w))
      root.style.transform = off > 0 ? `translate3d(${off}px,0,0)` : ''
      if (peek) peek.style.transform = `translate3d(${-30 * (1 - p)}%,0,0)`
      if (under) under.style.background = `rgba(0,0,0,${0.1 * (1 - p)})`
      // The page lifts off: a soft shadow on its left edge that fades out as it commits.
      root.style.boxShadow = off > 0 ? `0 0 24px rgba(0,0,0,${(0.12 * (1 - p)).toFixed(3)})` : ''
    }

    const reset = () => {
      root.style.transform = ''
      root.style.position = ''
      root.style.zIndex = ''
      root.style.background = ''
      root.style.boxShadow = ''
      root.style.opacity = ''
      root.style.transition = ''
      under?.remove()
      under = null
      peek = null
    }

    const onStart = (e: TouchEvent) => {
      const t = e.touches[0]
      if (start && !moved) start.stack?.release()
      if (e.touches.length !== 1 || !t || t.clientX > EDGE_ZONE) { start = null; return }
      if (e.target instanceof Element && e.target.closest('[data-no-edge-back]')) { start = null; return }
      const stack = currentEdgeDrag()
      if (!stack && !edgeBackAllowed(pathRef.current)) { start = null; return }
      start = { x: t.clientX, y: t.clientY, t: performance.now(), overlay: backOverlayCount() > 0 || backGuardHoldsSwipe(), stack }
      horizontal = null
      dx = 0
      moved = false
      samples = [{ y: 0, t: start.t }]
      if (stack && !start.overlay && !prefersReducedMotion()) stack.prepare()
    }

    const onMove = (e: TouchEvent) => {
      const t = e.touches[0]
      if (!start || !t) return
      const mx = t.clientX - start.x
      const my = t.clientY - start.y
      if (horizontal === null) {
        if (Math.abs(mx) < 8 && Math.abs(my) < 8) return
        horizontal = mx > 0 && Math.abs(mx) > Math.abs(my)
        if (!horizontal) { start.stack?.release(); start = null; return }
      }
      e.preventDefault()
      dx = Math.max(0, mx)
      const now = performance.now()
      samples.push({ y: dx, t: now })
      while (samples.length > 2 && now - samples[1].t >= SHEET_VELOCITY_WINDOW_MS) samples.shift()
      if (start.overlay || prefersReducedMotion()) return
      if (start.stack) {
        if (!moved) { moved = true; start.stack.begin() }
        start.stack.move(dx)
        return
      }
      mountUnder()
      setOffset(dx)
    }

    const onEnd = () => {
      const s = start
      start = null
      if (!s) return
      if (!horizontal) { s.stack?.release(); return }
      const w = window.innerWidth
      const commit = edgeBackCommits(dx, performance.now() - s.t, w)
      if (s.overlay) { if (commit && !runBackGuard()) pressEscape(); return }
      if (s.stack) {
        const began = moved
        moved = false
        // Reduce Motion: nothing followed the finger; a commit pops with the stack's crossfade.
        if (!began) { if (commit) s.stack.begin(); else return }
        // A finger that stopped before lifting hands over no speed.
        const last = samples[samples.length - 1]
        s.stack.end(commit, last && performance.now() - last.t < SHEET_VELOCITY_WINDOW_MS ? sheetDragVelocity(samples) : 0)
        return
      }
      if (prefersReducedMotion()) {
        if (!commit) return
        root.style.transition = 'opacity 150ms ease-out'
        root.style.opacity = '0'
        window.setTimeout(() => {
          if (!goBack()) { reset(); return }
          requestAnimationFrame(() => { root.style.opacity = '1'; window.setTimeout(reset, 160) })
        }, 150)
        return
      }
      const value = springValue(dx / w, (p) => setOffset(p * w))
      if (commit) {
        animateSpring(value, 1, {
          ...SPRING.sheetClose,
          onDone: () => {
            if (!goBack()) { animateSpring(value, 0, { ...SPRING.sheetOpen, onDone: reset }); return }
            requestAnimationFrame(() => requestAnimationFrame(reset))
          },
        })
      } else {
        animateSpring(value, 0, { ...SPRING.sheetOpen, onDone: reset })
      }
    }

    document.addEventListener('touchstart', onStart, { passive: true, capture: true })
    document.addEventListener('touchmove', onMove, { passive: false, capture: true })
    document.addEventListener('touchend', onEnd, { capture: true })
    document.addEventListener('touchcancel', onEnd, { capture: true })
    return () => {
      document.removeEventListener('touchstart', onStart, { capture: true })
      document.removeEventListener('touchmove', onMove, { capture: true })
      document.removeEventListener('touchend', onEnd, { capture: true })
      document.removeEventListener('touchcancel', onEnd, { capture: true })
      reset()
    }
  }, [enabled, navigate])

  return null
}
