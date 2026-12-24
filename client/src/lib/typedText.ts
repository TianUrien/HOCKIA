/**
 * What a member types into a search box never sits in the page address
 * (fault 78, founder + design 2026-12-24).
 *
 * The address is read by things we do not control: Google Analytics builds
 * its own events from it, Sentry's visit recordings store it, and neither
 * gives us a hook. So the typed text travels in the history entry's state
 * instead. Back, forward and reload keep it (the browser stores state with
 * the entry); copying the address does not carry it, which is accepted.
 *
 * Only typed text moves. Tabs, filters and sort stay in the address, so
 * those links can still be shared.
 */

/** Address parameters that hold typed text: `q` (Search, Community, Hockia AI)
 *  and `query` (the admin directory, where it can be a member's email). */
export const TYPED_PARAMS = ['q', 'query'] as const
export type TypedParam = (typeof TYPED_PARAMS)[number]
export type TypedText = Partial<Record<TypedParam, string>>

const STATE_KEY = 'typedText'

/** The typed text a history state carries, if any. */
export function typedTextOfState(state: unknown): TypedText {
  const held = (state as Record<string, Record<string, unknown> | undefined> | null)?.[STATE_KEY]
  const out: TypedText = {}
  for (const key of TYPED_PARAMS) {
    const value = held?.[key]
    if (value && typeof value === 'string') out[key] = value
  }
  return out
}

/** `state` with its typed text replaced by `typed`; everything else is kept. */
export function stateWithTypedText(state: unknown, typed: TypedText): Record<string, unknown> | null {
  const rest: Record<string, unknown> = { ...(state as Record<string, unknown> | null) }
  const kept = typedTextOfState({ [STATE_KEY]: typed })
  if (Object.keys(kept).length) rest[STATE_KEY] = kept
  else delete rest[STATE_KEY]
  return Object.keys(rest).length ? rest : null
}

/** A search string split into what may stay in the address and the typed text. */
export function splitTypedText(search: string): { search: string; typed: TypedText } {
  const params = new URLSearchParams(search)
  const typed: TypedText = {}
  for (const key of TYPED_PARAMS) {
    const value = params.get(key)
    if (value !== null) {
      if (value.trim()) typed[key] = value
      params.delete(key)
    }
  }
  const rest = params.toString()
  return { search: rest ? `?${rest}` : '', typed }
}

/** True when a search string still carries typed text. */
export function hasTypedText(search: string): boolean {
  return /[?&](q|query)=/.test(search)
}

/**
 * Run once, before the router, analytics and Sentry's recording start: an
 * address that arrives with typed text (an old link, a shared one) keeps
 * working, and the text leaves the address before anything else reads it.
 */
export function moveTypedTextOutOfAddress(): void {
  try {
    const { location, history } = window
    if (!hasTypedText(location.search)) return
    const { search, typed } = splitTypedText(location.search)
    const usr = stateWithTypedText(history.state?.usr, { ...typedTextOfState(history.state?.usr), ...typed })
    history.replaceState({ ...history.state, usr }, '', location.pathname + search + location.hash)
  } catch {
    // History blocked (very old or sandboxed web view): the app still works,
    // and the in-app guard cleans the address on the first render.
  }
}
