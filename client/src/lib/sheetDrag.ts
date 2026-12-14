/**
 * Drag a bottom sheet down to close it (motion spec: "Sheets: drag follows
 * the finger; close below 75 % or > 600 pt/s").
 *
 * A drag starts only when the finger moves down, more down than sideways, and
 * the scrolling list under it (if any) is already at its top, so scrolling a
 * long list inside the sheet still scrolls. Pure helpers here; the gesture
 * itself lives in components/ui/BottomSheet.tsx.
 */

/** Pixels the finger must move before we decide between drag and scroll. */
export const SHEET_DRAG_SLOP = 8
/** Fraction of the sheet's height pulled down that closes it on release. */
export const SHEET_CLOSE_FRACTION = 0.25
/** Downward speed (px/s) that closes it however far it moved. */
export const SHEET_CLOSE_VELOCITY = 600

/** True when a release at `dy` px down, moving at `velocity` px/s, should close the sheet. */
/** Release speed is measured over the last ~100 ms of the drag (the horizon
 *  Android's VelocityTracker uses), so a flick that slows in its final frame
 *  still reads as a flick. */
export const SHEET_VELOCITY_WINDOW_MS = 100

/** px/s from the first to the last of the recent touch samples. */
export function sheetDragVelocity(samples: ReadonlyArray<{ y: number; t: number }>): number {
  if (samples.length < 2) return 0
  const a = samples[0]
  const b = samples[samples.length - 1]
  const dt = b.t - a.t
  return dt > 0 ? ((b.y - a.y) / dt) * 1000 : 0
}

export function sheetDragCloses(dy: number, height: number, velocity: number): boolean {
  if (dy <= 0) return false
  if (velocity > SHEET_CLOSE_VELOCITY) return true
  return dy > Math.max(1, height) * SHEET_CLOSE_FRACTION
}

/**
 * The element between `target` and `panel` that scrolls vertically, nearest
 * first, or null. A drag only starts when that element is scrolled to its top.
 */
export function scrollerWithin(target: Element | null, panel: Element): Element | null {
  let el: Element | null = target
  while (el && el !== panel) {
    if (el instanceof HTMLElement && el.scrollHeight > el.clientHeight + 1) {
      const oy = window.getComputedStyle(el).overflowY
      if (oy === 'auto' || oy === 'scroll') return el
    }
    el = el.parentElement
  }
  return null
}

/**
 * Decide, once the finger has moved past the slop, whether this is a sheet
 * drag: downward, mostly vertical, and nothing under the finger can scroll up.
 */
export function startsSheetDrag(dx: number, dy: number, scrollerTop: number | null): boolean {
  if (dy <= 0 || Math.abs(dy) <= Math.abs(dx)) return false
  return scrollerTop === null || scrollerTop <= 0
}
