/**
 * Moves focus from code, with no focus ring when the member is using touch.
 * iOS takes a focus moved from code for a keyboard's: after a swipe back the
 * menu opened with a violet box on its first button (UX lead, 2026-12-19).
 * VoiceOver follows the focus all the same, and a key press brings the ring back.
 * A field keeps its ring: it shows where the typing goes.
 */
const FIELD = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])'

let touching = false

if (typeof document !== 'undefined') {
  document.addEventListener('touchstart', () => { touching = true }, { capture: true, passive: true })
  document.addEventListener('keydown', () => { touching = false }, { capture: true })
}

export function focusQuietly(el: HTMLElement | null | undefined): void {
  // `focusVisible` is newer than TypeScript's list; a browser without it ignores it.
  el?.focus({ preventScroll: true, ...(touching && !el.matches(FIELD) && { focusVisible: false }) } as FocusOptions)
}
