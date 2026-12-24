/**
 * The parts of lib/typedText that only screens with a search box need. Kept
 * apart from it so they stay out of the first-load file (the boot step and
 * the address guard import lib/typedText alone).
 */
import { type TypedParam, splitTypedText, stateWithTypedText, typedTextOfState } from '@/lib/typedText'

/** A search string's parameters with the typed text put back in, as the
 *  screens read them. Text still in the address (the frame before it is
 *  moved) reads the same as text in the state, so nothing flashes empty. */
export function paramsWithTypedText(search: string, state: unknown): URLSearchParams {
  const split = splitTypedText(search)
  const params = new URLSearchParams(split.search)
  for (const [key, value] of Object.entries({ ...split.typed, ...typedTextOfState(state) })) params.set(key, value)
  return params
}

/** The live address's parameters with the typed text put back in, as the
 *  screens read them. Not captured by a render, so it is safe inside effects. */
export function liveParamsWithTypedText(): URLSearchParams {
  // `history.state.usr` is where the router keeps the entry's state.
  return paramsWithTypedText(window.location.search, (window.history.state as { usr?: unknown } | null)?.usr)
}

/**
 * Arguments for `navigate(...)` that open `path` with typed text:
 * `navigate(...toWithTypedText('/search', text))`.
 */
export function toWithTypedText(
  path: string,
  text: string | null | undefined,
  options: { param?: TypedParam; state?: Record<string, unknown>; replace?: boolean } = {},
): [string, { state: Record<string, unknown> | null; replace?: boolean }] {
  const trimmed = text?.trim() ?? ''
  const state = stateWithTypedText(options.state ?? null, trimmed ? { [options.param ?? 'q']: trimmed } : {})
  return [path, options.replace === undefined ? { state } : { state, replace: options.replace }]
}
