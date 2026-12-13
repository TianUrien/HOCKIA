import { SPRING, animateSpring, springValue } from '@/lib/spring'

/** The sheet's drop shadow reaches this far above its top edge. */
export const SHEET_SHADOW_PX = 30
/** How far past "out of sight" a closing sheet's spring aims, so it leaves
 *  at speed instead of crawling its last pixels in view. */
export const SHEET_OVERSHOOT_PX = 120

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
  const startScrim = scrim ? Number(scrim.style.opacity || 1) : 1
  if (opts.fade) {
    copy.style.transition = 'opacity 200ms ease'
    requestAnimationFrame(() => { copy.style.opacity = '0' })
    window.setTimeout(() => copy.remove(), 220)
    return
  }
  const gone = opts.offset + Math.max(rect.height, opts.screen - rect.top) + SHEET_SHADOW_PX
  const target = gone + SHEET_OVERSHOOT_PX
  let done = false
  const finish = () => { if (done) return; done = true; copy.remove() }
  const value = springValue(opts.offset, (y) => {
    ghostPanel.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0)`
    if (ghostScrim) ghostScrim.style.opacity = String(Math.max(0, startScrim * (1 - y / gone)))
    if (y >= gone - 2) finish()
  })
  value.onUpdate(opts.offset)
  animateSpring(value, target, { ...SPRING.sheetClose, onDone: finish })
}
