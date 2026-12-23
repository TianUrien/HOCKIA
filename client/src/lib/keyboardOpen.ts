/** A keyboard takes at least this much of the screen; a browser bar never does. */
const KEYBOARD_MIN = 150

/**
 * Is a keyboard up, so a bar fixed to the bottom would ride on top of it?
 * Two ways a keyboard shows itself:
 *  - the visual viewport shrinks inside the window (iOS Safari, Chrome), or
 *  - the window itself shrinks while a field is being edited: the Android
 *    app resizes its web view, so both heights fall together and the first
 *    test sees nothing (Samsung review 2026-12-22: the tab bar floated over
 *    the keyboard and covered the search results).
 */
export function keyboardIsOpen(m: { windowHeight: number; visualHeight: number | null; fullHeight: number; editing: boolean }): boolean {
  if (m.visualHeight !== null && m.windowHeight - m.visualHeight > KEYBOARD_MIN) return true
  return m.editing && m.fullHeight - m.windowHeight > KEYBOARD_MIN
}

/** A text field, a text area or an editable box has the focus. */
export function isEditing(el: Element | null): boolean {
  if (!el) return false
  if (el instanceof HTMLTextAreaElement) return !el.readOnly
  if (el instanceof HTMLInputElement) return !el.readOnly && !['button', 'checkbox', 'radio', 'range', 'file', 'submit', 'reset', 'color', 'image', 'hidden'].includes(el.type)
  return el instanceof HTMLElement && el.isContentEditable === true
}
