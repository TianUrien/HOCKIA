import type { KeyboardEvent } from 'react'

/**
 * Return on a field moves to the next field instead of submitting the form.
 * Pair it with enterKeyHint="next" so the phone keyboard shows "Next".
 * Does nothing while an input method is composing, or when the next field
 * is not on the page.
 */
export function enterMovesTo(nextId: string) {
  return (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
    const next = document.getElementById(nextId)
    if (!next) return
    e.preventDefault()
    next.focus()
  }
}
