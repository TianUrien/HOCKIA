/**
 * One order for a member's career, everywhere it is listed: current entries
 * first (a start date and no end date), then past entries by end date, newest
 * first, then by start date; entries without dates go last. Ties keep the
 * member's own order (display_order, highest first).
 */
type Dated = { start_date: string | null; end_date: string | null; display_order?: number | null }

const time = (d: string | null) => (d ? new Date(d).valueOf() || 0 : 0)
const rank = (e: Dated) => (e.start_date && !e.end_date ? 0 : e.start_date || e.end_date ? 1 : 2)

export function compareCareer(a: Dated, b: Dated): number {
  return rank(a) - rank(b)
    || time(b.end_date) - time(a.end_date)
    || time(b.start_date) - time(a.start_date)
    || (b.display_order ?? 0) - (a.display_order ?? 0)
}

export function sortCareer<T extends Dated>(rows: readonly T[]): T[] {
  return [...rows].sort(compareCareer)
}
