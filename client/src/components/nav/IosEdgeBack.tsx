import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Capacitor } from '@capacitor/core'
import { EDGE_ZONE, currentDetailBack, currentEdgeDrag, edgeBackAllowed, edgeBackCommits, isEntryPath, type EdgeDrag } from '@/lib/edgeBack'
import { backGuardHoldsSwipe, backOverlayCount, pressEscape, runBackGuard } from '@/lib/nativeBack'
import { SHEET_VELOCITY_WINDOW_MS, sheetDragVelocity } from '@/lib/sheetDrag'
import { barsAreHidden, keepBars } from '@/hooks/useHideOnScroll'
import { useAuthStore } from '@/lib/auth'
import { focusQuietly } from '@/lib/focusQuietly'
import { clearStills, dropStill, historyIndex, keepStills, showStill, showsLoading, stillFor, takeStill, waitsForPhotos, type Still } from '@/lib/screenStills'
import { SPRING, animateSpring, prefersReducedMotion, springFrames, springValue, stopSpring, type SpringValue } from '@/lib/spring'

/** The copy of the previous screen goes by now, whatever the real one is doing (UX lead, 2026-12-19). */
const HOLD_MAX_MS = 1000
/** The last copy fades to the real screen. */
const REVEAL_MS = 160
/** Over the page and its bars, under the toasts. */
const LAYER = 'position:fixed;inset:0;touch-action:none;overflow:hidden;transform:translate3d(0,0,0);z-index:'

interface Slide {
  under: HTMLDivElement
  dim: HTMLDivElement
  over: HTMLDivElement | null
  found: { still: Still; steps: number } | null
}

/**
 * iOS edge swipe back on detail screens (lib/edgeBack.ts has the rules).
 *
 * Two still copies move, never the page: the screen being left follows the
 * finger, and the previous one, kept from when the member left it
 * (lib/screenStills.ts), slides in from 30 % on the left under a light dim.
 * Past 35 % of the width or on a flick it goes back at once, under the copies;
 * they leave when the slide is over and the real screen is drawn at its place,
 * one second after the release at most. Otherwise it springs back, and the
 * page was never touched. With no copy to show (a cold open, a back only the
 * screen knows) a plain page-coloured layer slides in, as before.
 * With an overlay open the swipe closes the overlay instead and nothing moves;
 * a screen with unsaved changes stays put too and asks.
 * Reduce Motion: nothing follows the finger; a commit fades the screen.
 */
export default function IosEdgeBack({ force = false }: { force?: boolean }) {
  const location = useLocation()
  const navigate = useNavigate()
  // Its identity changes with every screen: the copies must outlive that.
  const navigateRef = useRef(navigate)
  navigateRef.current = navigate
  // A PushStack (Edit profile and other profile sub-screens) takes the swipe
  // over and moves only its top layer; other detail screens move the page.
  const enabled = force || Capacitor.getPlatform() === 'ios'
  const pathRef = useRef(location.pathname)
  pathRef.current = location.pathname
  const searchRef = useRef(location.search)
  searchRef.current = location.search

  useEffect(() => {
    if (!enabled) return
    const root = document.getElementById('root')
    if (!root) return

    let start: { x: number; y: number; t: number; overlay: boolean; stack: EdgeDrag | null } | null = null
    let horizontal: boolean | null = null
    let dx = 0
    let moved = false
    let samples: Array<{ y: number; t: number }> = []
    let slide: Slide | null = null
    let spring: SpringValue | null = null
    /** A committed swipe still on screen: ends it now if the real screen is there. */
    let settle: (() => boolean) | null = null
    /** This touch landed on a copy: it does nothing, whatever is under it now. */
    let swallow = false
    let frame = 0
    let revealing = 0
    const releaseStills = keepStills(root)

    const goBack = (): boolean => {
      const detail = currentDetailBack()
      if (detail) { detail.back(); return true }
      const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0
      if (idx > 0) { navigateRef.current(-1); return true }
      return false
    }

    /** A copy on a layer of its own. */
    const layer = (z: number) => {
      const el = document.createElement('div')
      el.setAttribute('aria-hidden', 'true')
      el.dataset.still = ''
      el.style.cssText = LAYER + z
      document.body.appendChild(el)
      return el
    }

    /** The previous screen, ready but unseen: a finger landed in the edge zone. */
    const prepare = () => {
      const detail = currentDetailBack()
      const under = layer(9998)
      under.dataset.testid = 'edge-back-under'
      under.style.visibility = 'hidden'
      const found = stillFor(detail ? detail.target() : -1)
      if (found) showStill(under, found.still)
      else under.style.background = getComputedStyle(document.body).backgroundColor || '#fff'
      const dim = document.createElement('div')
      dim.style.cssText = 'position:absolute;inset:0;z-index:2147483647;background:#000;opacity:0.1'
      under.appendChild(dim)
      slide = { under, dim, over: null, found }
    }

    /** It is a swipe: the screen being left becomes a copy under the finger. */
    const begin = () => {
      if (!slide) prepare()
      const s = slide as unknown as Slide
      s.over = layer(9999)
      showStill(s.over, takeStill(root))
      s.under.style.visibility = ''
    }

    const setOffset = (off: number) => {
      if (!slide?.over) return
      const p = Math.min(1, Math.max(0, off / window.innerWidth))
      slide.over.style.transform = `translate3d(${Math.max(0, off)}px,0,0)`
      // The page lifts off: a soft shadow on its left edge that fades out as it commits.
      slide.over.style.boxShadow = `0 0 24px rgba(0,0,0,${(0.12 * (1 - p)).toFixed(3)})`
      slide.under.style.transform = `translate3d(${-30 * (1 - p)}%,0,0)`
      slide.dim.style.opacity = String(0.1 * (1 - p))
    }

    const reset = () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(revealing)
      if (spring) stopSpring(spring)
      spring = null
      settle = null
      slide?.over?.remove()
      slide?.under.remove()
      slide = null
      root.style.opacity = ''
      root.style.transition = ''
    }

    /**
     * The rest of a committed slide, handed to the system whole: the real screen
     * draws meanwhile, and a long Home keeps the page busy for half a second.
     */
    const slideOut = (frames: number[]) => {
      if (!slide?.over) return
      const w = window.innerWidth
      const play = (el: HTMLElement, at: (p: number) => Keyframe) => {
        Object.assign(el.style, at(1))
        el.animate?.(frames.map(at), { duration: frames.length * 1000 / 60 })
      }
      play(slide.over, (p) => ({ transform: `translate3d(${p * w}px,0,0)` }))
      play(slide.under, (p) => ({ transform: `translate3d(${-30 * (1 - p)}%,0,0)` }))
      play(slide.dim, (p) => ({ opacity: String(0.1 * (1 - p)) }))
    }

    /** Back at once, under the copies; they go when the real screen is there. */
    const commitTo = ({ still, steps }: { still: Still; steps: number }, from: number, v: number) => {
      const released = performance.now()
      const wanted = historyIndex() + steps
      let slid = 0
      let steady = 0
      // Its copy is used up: the screen is live again.
      dropStill(wanted)
      const there = () => {
        if (historyIndex() !== wanted || showsLoading(root)) return false
        const page = document.documentElement
        if (barsAreHidden() !== still.barsHidden) { keepBars(still.barsHidden); return false }
        // A list that lost a row can end before the place it was left at.
        const top = still.changed ? Math.min(still.top, Math.max(0, page.scrollHeight - window.innerHeight)) : still.top
        if (top > 0 && page.scrollHeight < top + window.innerHeight - 2) return false
        if (Math.abs(window.scrollY - top) > 1) { window.scrollTo({ top, left: 0, behavior: 'instant' }); return false }
        return !waitsForPhotos(root)
      }
      const leave = () => {
        const drawn = steady >= 2
        // Read in Safari's timeline, and by the device lab.
        try { performance.measure('edge-back', { start: released, end: performance.now(), detail: { path: still.path, drawn, after: slid ? Math.round(performance.now() - slid) : null } }) } catch { /* old web view */ }
        // VoiceOver goes on from the real screen; a field it focused itself keeps the focus.
        if (!root.contains(document.activeElement)) {
          const to = root.querySelector<HTMLElement>('main') ?? root
          if (!to.hasAttribute('tabindex')) to.tabIndex = -1
          to.style.outline = 'none'
          focusQuietly(to)
        }
        // Anything that differs (a newer count) comes in softly.
        settle = () => { if (!drawn) return false; reset(); return true }
        slide?.over?.remove()
        if (slide) {
          slide.under.style.transition = `opacity ${REVEAL_MS}ms ease-out`
          slide.under.style.opacity = '0'
        }
        revealing = window.setTimeout(reset, REVEAL_MS)
      }
      settle = () => { if (!slid || steady < 2) return false; reset(); return true }
      const watch = () => {
        if (performance.now() >= over) slid ||= over
        steady = there() ? steady + 1 : 0
        if ((slid && steady >= 2) || performance.now() - released >= HOLD_MAX_MS) { leave(); return }
        frame = requestAnimationFrame(watch)
      }
      const frames = springFrames(from, 1, { ...SPRING.sheetClose, v })
      const over = performance.now() + frames.length * 1000 / 60
      slideOut(frames)
      // One frame for the slide to be under way before the real screen draws.
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          navigateRef.current(steps)
          frame = requestAnimationFrame(watch)
        })
      })
    }

    const onStart = (e: TouchEvent) => {
      const t = e.touches[0]
      swallow = false
      if (start && !moved) start.stack?.release()
      // The last swipe is still closing: this touch waits for the real screen.
      if (slide) {
        if (settle ? !settle() : spring !== null) { start = null; swallow = true; return }
        reset()
      }
      if (e.touches.length !== 1 || !t || t.clientX > EDGE_ZONE) { start = null; return }
      if (e.target instanceof Element && e.target.closest('[data-no-edge-back]')) { start = null; return }
      const stack = currentEdgeDrag()
      if (!stack && !edgeBackAllowed(pathRef.current, searchRef.current)) { start = null; return }
      start = { x: t.clientX, y: t.clientY, t: performance.now(), overlay: backOverlayCount() > 0 || backGuardHoldsSwipe(), stack }
      horizontal = null
      dx = 0
      moved = false
      samples = [{ y: 0, t: start.t }]
      if (start.overlay || prefersReducedMotion()) return
      if (stack) stack.prepare()
      else prepare()
    }

    const onMove = (e: TouchEvent) => {
      if (swallow && e.cancelable) e.preventDefault()
      const t = e.touches[0]
      if (!start || !t) return
      const mx = t.clientX - start.x
      const my = t.clientY - start.y
      if (horizontal === null) {
        if (Math.abs(mx) < 8 && Math.abs(my) < 8) return
        horizontal = mx > 0 && Math.abs(mx) > Math.abs(my)
        if (!horizontal) { start.stack?.release(); start = null; reset(); return }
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
      if (!moved) { moved = true; begin() }
      setOffset(dx)
    }

    const onEnd = (e: TouchEvent) => {
      // No click follows, so it cannot land on what is there by now.
      if (swallow) { if (e.cancelable) e.preventDefault(); return }
      const s = start
      start = null
      if (!s) return
      if (!horizontal) { s.stack?.release(); reset(); return }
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
      if (!slide) return
      const last = samples[samples.length - 1]
      const v = last && performance.now() - last.t < SHEET_VELOCITY_WINDOW_MS ? sheetDragVelocity(samples) / w : 0
      if (commit && slide.found) { commitTo(slide.found, dx / w, v); return }
      const value = springValue(dx / w, (p) => setOffset(p * w))
      spring = value
      if (!commit) { animateSpring(value, 0, { ...SPRING.sheetOpen, onDone: reset }); return }
      animateSpring(value, 1, {
        ...SPRING.sheetClose,
        v,
        onDone: () => {
          if (!goBack()) { animateSpring(value, 0, { ...SPRING.sheetOpen, onDone: reset }); return }
          frame = requestAnimationFrame(() => { frame = requestAnimationFrame(reset) })
        },
      })
    }

    document.addEventListener('touchstart', onStart, { passive: true, capture: true })
    document.addEventListener('touchmove', onMove, { passive: false, capture: true })
    document.addEventListener('touchend', onEnd, { passive: false, capture: true })
    document.addEventListener('touchcancel', onEnd, { capture: true })
    return () => {
      document.removeEventListener('touchstart', onStart, { capture: true })
      document.removeEventListener('touchmove', onMove, { capture: true })
      document.removeEventListener('touchend', onEnd, { capture: true })
      document.removeEventListener('touchcancel', onEnd, { capture: true })
      reset()
      releaseStills()
    }
  }, [enabled])

  // Signed out, or at the door: nothing of the account stays in memory.
  useEffect(() => { if (enabled && isEntryPath(location.pathname)) clearStills() }, [enabled, location.pathname])

  // Another account or language: no copy fits any more.
  const userId = useAuthStore((state) => state.user?.id)
  const { i18n } = useTranslation()
  useEffect(() => () => clearStills(), [userId, i18n.language])

  return null
}
