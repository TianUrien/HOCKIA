import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Capacitor } from '@capacitor/core'
import { registerEdgeDrag } from '@/lib/edgeBack'
import { StackCoveredContext, StackLeafContext, markStackNavigation, setStackBarStill, setStackBaseX, useNavChrome } from '@/lib/navChrome'
import { animateSpring, prefersReducedMotion, springValue, stopSpring, type SpringValue } from '@/lib/spring'

/**
 * A native-style navigation stack for screens pushed from a base screen
 * (UX polish I, 2026-12-15: Profile → Edit profile was an instant cut).
 *
 * The base stays mounted under its pushed screens, so the real screen shows
 * while a screen slides in or out and under the edge swipe, and comes back at
 * the scroll position it was left at. Pushed screens deeper in the stack stay
 * mounted too (Edit profile under Passports & permits).
 *
 * - iOS (and phone web): the new screen slides in from the right over the old
 *   one, which moves 30 % left under a light dim; back reverses it, and the
 *   edge swipe drags only the top screen (IosEdgeBack hands it over here).
 *   The tab bar slides with the base and the pushed screen covers it.
 * - Android: Material shared-axis X (a short slide and a fade).
 * - Reduce Motion: a 200 ms crossfade.
 *
 * Layers move as viewport-sized fixed boxes while they animate, the content
 * offset by its own scroll, so the window can scroll whichever screen is on
 * top once it settles, and a pushed screen's own fixed bars sit right during
 * the slide. The settled top layer is in normal flow; covered ones are
 * frozen in place and hidden.
 */

export interface StackScreen {
  key: string
  /** 1 for a screen pushed from the base, 2 for one pushed from that, … */
  depth: number
  node: ReactNode
  /** What the screen's own Back does; the edge swipe calls it on commit. */
  back: () => void
  /** False when Back leads somewhere else than the base (the member came from
   *  Activity or the menu): the edge swipe then moves the whole page instead of
   *  showing a base that is not what comes next. Default true. */
  swipe?: boolean
  /** Where the screen opens, in px from its top (Edit profile at one field).
   *  Gets the new layer, laid out. Default: the top. */
  openAt?: (layer: HTMLElement) => number
}

type Motion = 'ios' | 'android' | 'fade'
const IOS_SPRING = { response: 0.42, damping: 1 }
const FADE_MS = 200
const SETTLE_PX = 4

function motionKind(): Motion {
  if (prefersReducedMotion()) return 'fade'
  return Capacitor.getPlatform() === 'android' ? 'android' : 'ios'
}

interface LayerEls { outer: HTMLDivElement; inner: HTMLDivElement }

export default function PushStack({ base, top, enabled }: { base: ReactNode; top: StackScreen | null; enabled: boolean }) {
  // Mounted pushed screens, by depth, as keys only (the elements change every
  // render). Derived during render so the screen that leaves, or gets covered,
  // stays mounted across the change and never remounts.
  type Entry = { key: string; depth: number }
  const nodes = useRef(new Map<string, ReactNode>())
  if (top) nodes.current.set(top.key, top.node)
  const [prevTop, setPrevTop] = useState<Entry | null>(top ? { key: top.key, depth: top.depth } : null)
  const [stack, setStack] = useState<Entry[]>(top ? [{ key: top.key, depth: top.depth }] : [])
  const [exiting, setExiting] = useState<Entry | null>(null)
  const [covered, setCovered] = useState(Boolean(top))
  if ((top?.key ?? null) !== (prevTop?.key ?? null)) {
    const next = top ? { key: top.key, depth: top.depth } : null
    setPrevTop(next)
    if (!enabled) {
      setStack(next ? [next] : [])
      setExiting(null)
    } else if (next && (!prevTop || next.depth > prevTop.depth)) {
      setStack([...stack.filter((s) => s.depth < next.depth), next])
    } else {
      // Back (or a same-depth swap): the old top leaves on top of the new one.
      setExiting(prevTop)
      setStack(next ? [...stack.filter((s) => s.depth < next.depth), next] : [])
    }
  }

  const els = useRef(new Map<string, LayerEls>())
  const scrolls = useRef(new Map<string, number>())
  const dim = useRef<HTMLDivElement | null>(null)
  const spring = useRef<SpringValue | null>(null)
  const fadeRaf = useRef(0)
  const primeRaf = useRef(0)
  const lastKey = useRef<string | null>(top?.key ?? null)
  const lastDepth = useRef(top?.depth ?? 0)
  const gesturePopped = useRef(false)
  const barRaf = useRef(0)

  const ref = (key: string, part: 'outer' | 'inner') => (el: HTMLDivElement | null) => {
    const cur = els.current.get(key) ?? ({} as LayerEls)
    if (el) { cur[part] = el; els.current.set(key, cur) }
    else if (part === 'outer') els.current.delete(key)
  }

  const freeze = (key: string, y: number, z: number) => {
    const l = els.current.get(key)
    if (!l?.outer || !l.inner) return
    l.outer.style.cssText = `position:fixed;inset:0;overflow:hidden;z-index:${z};background:var(--stack-surface,#fff);will-change:transform`
    // An inner box scrolls itself to where the window was, so sticky chips
    // stay stuck where they were (a negative margin left them at their place
    // in the page). The scrolling box is not the moving one: fixed bars
    // inside (the compact header) take the moving box as their frame and
    // must not scroll away with the content.
    l.inner.style.cssText = 'position:absolute;inset:0;overflow:hidden'
    l.inner.scrollTop = y
    l.outer.removeAttribute('inert')
  }
  const hide = (key: string) => {
    const l = els.current.get(key)
    if (!l?.outer) return
    l.outer.style.visibility = 'hidden'
    l.outer.setAttribute('inert', '')
    l.outer.setAttribute('aria-hidden', 'true')
  }
  // While every layer is a fixed box the page has no height, and the iOS web
  // view clamps a later scrollTo(y) to 0 natively while JavaScript still reads
  // y (device lab 2026-12-15: back from Edit profile showed the profile's top
  // at scrollY 300). So the page keeps the height the landing screen needs and
  // the window moves there during the animation, where nothing shows it.
  const scrollAhead = (y: number) => {
    document.documentElement.style.minHeight = `${Math.round(y + window.innerHeight)}px`
    const go = () => { if (Math.round(window.scrollY) !== y) window.scrollTo({ top: y, behavior: 'instant' }) }
    go()
    requestAnimationFrame(() => { go(); requestAnimationFrame(go) })
  }
  const settle = (key: string, y: number) => {
    const l = els.current.get(key)
    if (!l?.outer || !l.inner) return
    l.outer.style.cssText = ''
    l.inner.style.cssText = ''
    l.outer.removeAttribute('inert')
    l.outer.removeAttribute('aria-hidden')
    if (Math.round(window.scrollY) !== y) window.scrollTo({ top: y, behavior: 'instant' })
    requestAnimationFrame(() => { document.documentElement.style.minHeight = '' })
  }

  const paint = (over: string, under: string, p: number, kind: Motion) => {
    // The status bar's glyphs follow whichever screen is under most of it.
    if (under === 'base') useNavChrome.getState().setLeafOverStatusBar(p > 0.5)
    const o = els.current.get(over)?.outer
    const u = els.current.get(under)?.outer
    const w = window.innerWidth
    if (kind === 'ios') {
      // Transforms and opacity only, so a moving frame never repaints a screen.
      if (o) o.style.transform = `translate3d(${(1 - p) * w}px,0,0)`
      if (u) u.style.transform = `translate3d(${-0.3 * w * p}px,0,0)`
      if (dim.current) {
        dim.current.style.opacity = p.toFixed(3)
        const edge = dim.current.firstElementChild as HTMLElement
        edge.style.transform = `translate3d(${(1 - p) * w}px,0,0)`
      }
      setStackBaseX(under === 'base' ? -0.3 * w * p : 0)
    } else if (kind === 'android') {
      if (o) { o.style.transform = `translate3d(${30 * (1 - p)}px,0,0)`; o.style.opacity = String(p) }
      if (u) { u.style.transform = `translate3d(${-30 * p}px,0,0)`; u.style.opacity = String(1 - p) }
    } else if (o) {
      o.style.opacity = String(p)
    }
  }

  const begin = (over: string, under: string, overY: number, underY: number, showBar = true) => {
    // Under the tab bar (z-40), which slides with the base; the dim and the moving screen go over it.
    freeze(under, underY, 1)
    freeze(over, overY, 43)
    if (!dim.current) {
      dim.current = document.createElement('div')
      dim.current.setAttribute('aria-hidden', 'true')
      dim.current.style.cssText = 'position:fixed;inset:0;z-index:42;pointer-events:none;opacity:0;background:rgba(0,0,0,0.1);will-change:opacity'
      // The moving screen's soft shadow, a strip that rides along its left edge.
      const edge = document.createElement('div')
      edge.style.cssText = 'position:absolute;top:0;bottom:0;left:-24px;width:24px;background:linear-gradient(to left,rgba(0,0,0,0.06),rgba(0,0,0,0));will-change:transform'
      dim.current.appendChild(edge)
      document.body.appendChild(dim.current)
    }
    // Career and other screens that keep the tab bar: it must not leave and come back.
    setStackBarStill(useNavChrome.getState().leafHide === 0)
    if (showBar) useNavChrome.getState().setStackShowBar(under === 'base')
  }
  const finish = () => {
    dim.current?.remove()
    dim.current = null
    setStackBaseX(0)
    setStackBarStill(false)
    useNavChrome.getState().setStackShowBar(false)
  }

  /** `v`: speed handed over by a finger, in progress per second. */
  const run = (from: number, to: number, kind: Motion, onFrame: (p: number) => void, onDone: () => void, v = 0) => {
    if (spring.current) stopSpring(spring.current)
    cancelAnimationFrame(fadeRaf.current)
    cancelAnimationFrame(primeRaf.current)
    if (kind === 'fade') {
      const t0 = performance.now()
      const step = () => {
        const k = Math.min(1, (performance.now() - t0) / FADE_MS)
        onFrame(from + (to - from) * k)
        if (k < 1) fadeRaf.current = requestAnimationFrame(step)
        else onDone()
      }
      onFrame(from)
      fadeRaf.current = requestAnimationFrame(step)
      return
    }
    // Settle once the screen is within ~4 pt of rest: the spring's tail creeps
    // 1 to 2 px for another ~300 ms, and the screen must take scrolls and
    // Back as soon as it looks done (UX review 2026-12-15).
    let finished = false
    const end = () => { if (finished) return; finished = true; onDone() }
    const s = springValue(from, (p) => {
      if (finished) return
      // A fast flick can carry the spring past rest: land there instead.
      const passed = to > from ? p >= to : p <= to
      if (passed || Math.abs(p - to) * window.innerWidth < SETTLE_PX) { stopSpring(s); onFrame(to); end(); return }
      onFrame(p)
    })
    spring.current = s
    onFrame(from)
    animateSpring(s, to, { ...IOS_SPRING, v, onDone: () => { onFrame(to); end() } })
  }

  // Opened straight on a pushed screen (deep link, reload): the base waits underneath.
  useLayoutEffect(() => {
    if (enabled && top) { freeze('base', 0, 0); hide('base'); useNavChrome.getState().setLeafOverStatusBar(true) }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- first mount only
  }, [])

  // Push and pop, set up before paint.
  useLayoutEffect(() => {
    const key = top?.key ?? null
    if (key === lastKey.current) return
    const fromKey = lastKey.current ?? 'base'
    const fromDepth = lastDepth.current
    lastKey.current = key
    lastDepth.current = top?.depth ?? 0
    if (!enabled) { setCovered(Boolean(top)); return }
    markStackNavigation()
    const kind = motionKind()

    if (top && top.depth > fromDepth) {
      // Push: the new screen comes in over the one that was on top.
      const under = fromKey
      const y0 = Math.max(0, Math.round((els.current.get(top.key)?.inner && top.openAt?.(els.current.get(top.key)!.inner)) || 0))
      scrolls.current.set(under, window.scrollY)
      begin(top.key, under, y0, window.scrollY)
      scrollAhead(y0)
      // One frame in place under the old screen first: WebKit decodes an
      // image only once it is painted on screen, so the photo of a screen
      // still off to the right showed blank for its first frame in view (UX
      // review 2026-12-15). Painted once underneath, it arrives decoded.
      const o = els.current.get(top.key)?.outer
      if (o) o.style.zIndex = '0'
      cancelAnimationFrame(primeRaf.current)
      primeRaf.current = requestAnimationFrame(() => {
        if (o) o.style.zIndex = '43'
        startPush()
      })
      const startPush = () => run(0, 1, kind, (p) => paint(top.key, under, p, kind), () => {
        const u = els.current.get(under)?.outer
        if (u) { u.style.transform = ''; u.style.opacity = '' }
        hide(under)
        settle(top.key, y0)
        finish()
        setCovered(true)
      })
      return
    }

    // Pop (or swap): the old top leaves over the screen now on top.
    const under = key ?? 'base'
    const over = fromKey
    const done = () => {
      settle(under, scrolls.current.get(under) ?? 0)
      finish()
      setExiting(null)
      if (!top) setCovered(false)
    }
    // The edge swipe already slid the screen away.
    if (gesturePopped.current) { gesturePopped.current = false; done(); return }
    begin(over, under, window.scrollY, scrolls.current.get(under) ?? 0)
    scrollAhead(scrolls.current.get(under) ?? 0)
    if (!top) setCovered(false)
    run(1, 0, kind, (p) => paint(over, under, p, kind), done)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the helpers only touch refs and the DOM
  }, [top, enabled])

  // The edge swipe drags the top screen and shows the real one underneath.
  const topKey = top?.key ?? null
  const swipe = top?.swipe !== false
  useLayoutEffect(() => {
    if (!enabled || !top || !swipe) return
    const over = top.key
    const under = stack.length > 1 ? stack[stack.length - 2].key : 'base'
    let overY = 0
    let prepared = false
    // React work (the tab bar, the base's own bar) waits for the frame after
    // the first moving one: rendering it there froze the swipe's start for 65
    // to 96 ms on an iPhone 16 (device pass 2026-12-15).
    let barsPending = false
    const showBars = () => {
      cancelAnimationFrame(barRaf.current)
      if (!barsPending) return
      barsPending = false
      useNavChrome.getState().setStackShowBar(under === 'base')
      if (under === 'base') setCovered(false)
    }
    return registerEdgeDrag({
      prepare: () => {
        const u = els.current.get(under)?.outer
        const o = els.current.get(over)?.outer
        // Not while a push or pop still runs: both layers are moving then.
        if (!u || !o || dim.current || o.style.position === 'fixed') return
        // Paint the screen underneath now, behind the top one, which stays in
        // the page's flow so a vertical scroll from the edge still works.
        o.style.cssText = 'position:relative;z-index:1;background:var(--stack-surface,#fff)'
        u.style.zIndex = '0'
        u.style.visibility = 'visible'
        prepared = true
      },
      release: () => {
        if (!prepared) return
        prepared = false
        const o = els.current.get(over)?.outer
        if (o) o.style.cssText = ''
        hide(under)
      },
      begin: () => {
        overY = window.scrollY
        scrolls.current.set(over, overY)
        prepared = false
        begin(over, under, overY, scrolls.current.get(under) ?? 0, false)
        barsPending = true
        barRaf.current = requestAnimationFrame(() => { barRaf.current = requestAnimationFrame(showBars) })
      },
      move: (dx) => {
        const kind = motionKind()
        paint(over, under, Math.max(0, 1 - dx / window.innerWidth), kind === 'android' ? 'ios' : kind)
      },
      end: (commit, velocity) => {
        showBars()
        const v = -velocity / window.innerWidth
        const kind = motionKind() === 'fade' ? 'fade' : 'ios'
        const o = els.current.get(over)?.outer
        const start = kind === 'fade' ? 1 : Math.max(0, 1 - (new DOMMatrix(o?.style.transform || 'none').m41 / window.innerWidth))
        scrollAhead(commit ? scrolls.current.get(under) ?? 0 : overY)
        if (commit) {
          run(start, 0, kind, (p) => paint(over, under, p, kind), () => {
            gesturePopped.current = true
            top.back()
          }, v)
        } else {
          run(start, 1, kind, (p) => paint(over, under, p, kind), () => {
            const u = els.current.get(under)?.outer
            if (u) u.style.transform = ''
            hide(under)
            settle(over, overY)
            finish()
            if (under === 'base') setCovered(true)
          }, v)
        }
      },
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-register per top screen and stack shape
  }, [enabled, topKey, stack.length, swipe])

  useLayoutEffect(() => () => {
    if (spring.current) stopSpring(spring.current)
    cancelAnimationFrame(fadeRaf.current)
    cancelAnimationFrame(barRaf.current)
    useNavChrome.getState().setLeafOverStatusBar(false)
    finish()
  }, [])

  if (!enabled) {
    return (
      <>
        {!top && base}
        {top && <StackLeafContext.Provider value>{top.node}</StackLeafContext.Provider>}
      </>
    )
  }

  const layers = exiting && !stack.some((s) => s.key === exiting.key) ? [...stack, exiting].sort((a, b) => a.depth - b.depth) : stack
  return (
    <>
      <div ref={ref('base', 'outer')} data-stack-layer="base">
        <div ref={ref('base', 'inner')}>
          <StackCoveredContext.Provider value={covered}>{base}</StackCoveredContext.Provider>
        </div>
      </div>
      {layers.map((s) => (
        <div key={s.key} ref={ref(s.key, 'outer')} data-stack-layer={s.key}>
          <div ref={ref(s.key, 'inner')}>
            <StackLeafContext.Provider value>{nodes.current.get(s.key)}</StackLeafContext.Provider>
          </div>
        </div>
      ))}
    </>
  )
}
