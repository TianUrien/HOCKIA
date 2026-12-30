/** What a limited box keeps of `next`: pasted text is cut at `max`; a text already over it can always get shorter. */
export function fitText(next: string, current: string, max: number): string {
  if (next.length <= max || next.length < current.length) return next
  // Full already: an extra letter is refused, never traded for the last ones.
  return current.length >= max ? current : next.slice(0, max)
}

/** Rows a text needs, line breaks included, between `min` and `max`. */
export function rowsFor(text: string, perRow: number, min: number, max: number): number {
  const rows = text.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / perRow)), 0)
  return Math.min(max, Math.max(min, rows))
}
