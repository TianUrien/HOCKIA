/**
 * Where Back leaves Settings (2026-12-16). Settings opens from the menu, the
 * profile, Home or a notification, and its sub-screens come back by pushing
 * /settings again, so the entry right behind is not always where the member
 * was. This keeps the history position they came from; Back jumps to it, and
 * that screen is as they left it.
 */

/** Router state for moves inside Settings (hub to sub-screen and back). */
export const IN_SETTINGS = { inSettings: true } as const

let cameFrom: number | null = null

const historyIndex = () => (window.history.state as { idx?: number } | null)?.idx ?? 0

/** Call when a Settings screen opens. */
export function settingsOpened(state: unknown): void {
  if ((state as { inSettings?: boolean } | null)?.inSettings) return
  cameFrom = historyIndex() - 1
}

/** Steps back to where the member was; null when there is nothing behind (a cold start). */
export function settingsBackDelta(): number | null {
  const idx = historyIndex()
  return cameFrom !== null && cameFrom >= 0 && cameFrom < idx ? cameFrom - idx : null
}
