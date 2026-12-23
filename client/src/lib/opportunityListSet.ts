/**
 * A counted set of opportunities that the list can open on (iPhone check of
 * 1.3.30, fault 22): the goal card's "N open opportunities abroad" and "in
 * <country>", and "N opportunities match you". The count and the list are the
 * same ids, so the number the member tapped is the number of cards they get.
 */
export type ListSet = 'abroad' | 'home' | 'matches'

const SETS: readonly ListSet[] = ['abroad', 'home', 'matches']

export function parseListSet(raw: string | null | undefined): ListSet | null {
  return SETS.includes(raw as ListSet) ? (raw as ListSet) : null
}

/**
 * Where a count leads. One opportunity opens directly; several open the list
 * on that set. With no ids (an older server function, or nothing counted) it
 * is the general list, as before.
 */
export function listSetPath(set: ListSet, ids: readonly string[] | null | undefined): string {
  if (!Array.isArray(ids) || ids.length === 0) return '/opportunities'
  return ids.length === 1 ? `/opportunities/${ids[0]}` : `/opportunities?set=${set}`
}

/** The ids as the server sent them, or null when it sent none (older function). */
export function idList(raw: unknown): string[] | null {
  return Array.isArray(raw) && raw.every((x) => typeof x === 'string') ? (raw as string[]) : null
}
