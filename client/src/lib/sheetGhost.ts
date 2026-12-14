import { SPRING, animateSpring, springValue } from '@/lib/spring'

/** The sheet's drop shadow reaches this far above its top edge. */
export const SHEET_SHADOW_PX = 30
/** How far past "out of sight" a closing sheet's spring aims, so it leaves
 *  at speed instead of crawling its last pixels in view. */
export const SHEET_OVERSHOOT_PX = 120
/**
 * The sheetClose spring (cut where the sheet is out of sight) as a
 * cubic-bezier, least-squares fit to the solver. WebKit runs a transform
 * animation with a cubic-bezier on the compositor; with a linear() easing it
 * ran on the main thread, and a busy re-render after Save made the sheet
 * jump off in one frame (simulator, 2026-12-14).
 */
export const SHEET_CLOSE_EASING = 'cubic-bezier(0.2, 0, 0.5, 0.9)'

/**
 * Slide a static copy of a sheet off the bottom of the screen after its owner
 * unmounted it (UX lead, 2026-12-13: every app-triggered close slides down).
 * The copy takes no taps, keeps the scroll positions and field values it had,
 * and is removed within 2 px of off screen. `fade`: a 200 ms fade instead
 * (Reduce Motion, floating desktop dialog).
 */
export function slideOutGhost(panel: HTMLElement, scrim: HTMLElement | null, opts: { offset: number; screen: number; fade: boolean }): void {
  const frame = panel.parentElement
  if (!frame || !panel.isConnected) return
  const rect = panel.getBoundingClientRect()
  // Not laid out (hidden, or a test DOM): nothing to see slide away.
  if (rect.height === 0) return
  const copy = frame.cloneNode(true) as HTMLElement
  copy.removeAttribute('role')
  copy.setAttribute('data-sheet-ghost', '')
  copy.removeAttribute('data-closing')
  copy.setAttribute('aria-hidden', 'true')
  copy.style.pointerEvents = 'none'
  copy.querySelector('[role="dialog"]')?.removeAttribute('role')
  // Live state cloneNode doesn't copy: field values and scroll positions.
  const from = frame.querySelectorAll<HTMLElement>('*')
  const to = copy.querySelectorAll<HTMLElement>('*')
  document.body.appendChild(copy)
  from.forEach((el, i) => {
    const c = to[i]
    if (!c) return
    if ((el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && (c instanceof HTMLInputElement || c instanceof HTMLTextAreaElement)) c.value = el.value
    if (el.scrollTop) c.scrollTop = el.scrollTop
    if (el instanceof HTMLCanvasElement && c instanceof HTMLCanvasElement) c.getContext('2d')?.drawImage(el, 0, 0)
  })
  const ghostPanel = copy.children[1] as HTMLElement | undefined
  const ghostScrim = copy.children[0] as HTMLElement | undefined
  if (!ghostPanel) { copy.remove(); return }
  // The keyboard goes down while the copy slides, and the copy doesn't follow
  // it (UX review, 2026-12-13: the page showed through between the panel and
  // the keyboard). So the copy fills the whole screen: the frame drops its
  // keyboard lift, the panel's white grows down by the same amount (its top
  // stays put) and the scrim covers every pixel.
  const lift = parseFloat(getComputedStyle(frame).paddingBottom) || 0
  const panelPad = parseFloat(getComputedStyle(panel).paddingBottom) || 0
  Object.assign(copy.style, { top: '0px', bottom: 'auto', height: `${opts.screen}px`, paddingBottom: '0px' })
  if (lift > 0) Object.assign(ghostPanel.style, { paddingBottom: `${panelPad + lift}px`, maxHeight: `${rect.height + lift}px` })
  if (ghostScrim) Object.assign(ghostScrim.style, { position: 'fixed', inset: '0px', height: `${opts.screen}px` })
  const height = rect.height + lift
  const startScrim = scrim ? Number(scrim.style.opacity || 1) : 1
  if (opts.fade) {
    copy.style.transition = 'opacity 200ms ease'
    requestAnimationFrame(() => { copy.style.opacity = '0' })
    window.setTimeout(() => copy.remove(), 220)
    return
  }
  const gone = opts.offset + Math.max(height, opts.screen - rect.top) + SHEET_SHADOW_PX
  const target = gone + SHEET_OVERSHOOT_PX
  let done = false
  const finish = () => { if (done) return; done = true; copy.remove() }
  // On the compositor when the web view can: the owner's re-render after a
  // pick holds the main thread for a frame or two, and a rAF slide stood
  // still that long (UX review, 2026-12-13). The same spring, as a cubic-bezier.
  if (typeof ghostPanel.animate === 'function') {
    const { duration } = springToward(SPRING.sheetClose, opts.offset, gone, target)
    const timing: KeyframeAnimationOptions = { duration, easing: SHEET_CLOSE_EASING, fill: 'forwards' }
    const slide = ghostPanel.animate([{ transform: `translate3d(0, ${opts.offset}px, 0)` }, { transform: `translate3d(0, ${gone}px, 0)` }], timing)
    const fade = ghostScrim?.animate([{ opacity: startScrim * (1 - opts.offset / gone) }, { opacity: 0 }], timing)
    // Start the clock now, not at the first paint: the owner's re-render
    // still holds the main thread, and the first frame shown should already
    // be that far into the slide.
    const now = document.timeline?.currentTime
    if (typeof now === 'number') { slide.startTime = now; if (fade) fade.startTime = now }
    slide.onfinish = finish
    slide.oncancel = finish
    window.setTimeout(finish, duration + 200)
    return
  }
  const value = springValue(opts.offset, (y) => {
    ghostPanel.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0)`
    if (ghostScrim) ghostScrim.style.opacity = String(Math.max(0, startScrim * (1 - y / gone)))
    if (y >= gone - 2) finish()
  })
  value.onUpdate(opts.offset)
  animateSpring(value, target, { ...SPRING.sheetClose, onDone: finish })
}

/**
 * The spring from `from` aimed at `target`, cut where it reaches `stop`:
 * its duration and a linear() easing for a from→stop animation. Same solver
 * as lib/spring.ts.
 */
export function springToward(spring: { response: number; damping: number }, from: number, stop: number, target: number): { duration: number; easing: string } {
  const k = Math.pow((2 * Math.PI) / spring.response, 2)
  const c = (4 * Math.PI * spring.damping) / spring.response
  const h = 1 / 960
  let x = from
  let v = 0
  const xs: number[] = [x]
  let t = 0
  while (x < stop - 2 && t < 2) {
    for (let i = 0; i < 16; i++) { const a = -k * (x - target) - c * v; v += a * h; x += v * h }
    t += 16 * h
    xs.push(x)
  }
  const span = Math.max(1, stop - from)
  const N = 24
  const pts: string[] = []
  for (let i = 0; i <= N; i++) {
    const at = (i / N) * (xs.length - 1)
    const lo = Math.floor(at)
    const hi = Math.min(xs.length - 1, lo + 1)
    const y = xs[lo] + (xs[hi] - xs[lo]) * (at - lo)
    pts.push(Math.min(1, Math.max(0, (y - from) / span)).toFixed(4))
  }
  pts[N] = '1'
  return { duration: Math.round(t * 1000), easing: `linear(${pts.join(', ')})` }
}
