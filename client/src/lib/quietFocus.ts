import type { MouseEvent } from 'react'

/**
 * Tapping a field that sits in a fixed bar must not move the page behind it.
 * On iOS WebKit scrolls the page to "reveal" the field as it takes focus, even
 * though it is already on screen: the list jumped about 390 pt (2026-12-19).
 * The tap's mousedown comes before that, so the field takes focus here, with
 * the scroll turned off. A field that already has focus keeps the normal tap
 * (moving the caret).
 */
export function quietFocus(e: MouseEvent<HTMLInputElement>): void {
  const field = e.currentTarget
  if (document.activeElement === field) return
  e.preventDefault()
  field.focus({ preventScroll: true })
}
