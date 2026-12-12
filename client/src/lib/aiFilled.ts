/** Create with Hockia AI, slice 6: which fields still hold what the screen fill wrote. */

/** Keys still holding the value the fill wrote (an edit drops the mark). */
export function stillFilled<T extends object>(current: T, written: Partial<Record<keyof T, string>>): Set<keyof T> {
  const out = new Set<keyof T>()
  for (const k of Object.keys(written) as (keyof T)[]) if (JSON.stringify(current[k]) === written[k]) out.add(k)
  return out
}
