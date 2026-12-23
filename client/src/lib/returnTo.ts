/**
 * "Back to <a list>" goes to the list the member left, not to a new copy of
 * it: a new one opens at the top (iPhone review 2026-12-19, the club's
 * Opportunities after View applicants). App records every history entry; a
 * screen asks how far back the list is and pops to it, so its scroll and
 * chosen tab come back.
 */
const ENTRIES = new Map<number, string>()

const currentIndex = (): number | null => (window.history.state as { idx?: number } | null)?.idx ?? null

/** App only: the entry now on screen. */
export function rememberEntry(path: string): void {
  const idx = currentIndex()
  if (idx !== null) ENTRIES.set(idx, path)
}

/** Steps to the nearest entry below showing `path` (negative), or null when
 *  there is none: a cold open from a notification or a link. */
export function stepsBackTo(path: string): number | null {
  const idx = currentIndex()
  if (idx === null) return null
  for (let i = idx - 1; i >= 0; i--) if (ENTRIES.get(i) === path) return i - idx
  return null
}

/** The screen right behind this one, or null when nothing is known to be there
 *  (a cold open, or the app was reloaded on this screen). */
export function entryBehind(): string | null {
  const idx = currentIndex()
  return idx ? ENTRIES.get(idx - 1) || null : null
}
