// Passports fill EMPTY slots only (ruling 2026-10-18): a profile holds two.
// What the reader found beyond the free slots is named back to the member,
// with the passports the profile already has, so it never just disappears
// (UX 2026-12-12).

export interface SlotCountry { id: number; name: string; common_name: string | null; code: string; flag_emoji: string | null }

export function fillPassportSlots(found: (SlotCountry | null)[], owned: (SlotCountry | null)[]) {
  const ownedIds = owned.filter((c): c is SlotCountry => Boolean(c)).map((c) => c.id)
  const fresh = [...new Map(found.filter((c): c is SlotCountry => Boolean(c) && !ownedIds.includes(c!.id)).map((c) => [c.id, c])).values()]
  const free = Math.max(0, 2 - ownedIds.length)
  const label = (c: SlotCountry) => c.common_name || c.name
  return {
    passports: fresh.slice(0, free).map((c) => ({ country_id: c.id, name: label(c), code: c.code, flag: c.flag_emoji })),
    leftOut: fresh.slice(free).map(label),
    owned: owned.filter((c): c is SlotCountry => Boolean(c)).map(label),
  }
}
