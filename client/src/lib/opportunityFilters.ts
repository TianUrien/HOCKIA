import type { Vacancy } from '@/lib/supabase'
import { isPaid, type PackageFilterKey } from '@/lib/opportunityCopy'
import { tOpportunities } from '@/i18n/ns/opportunities'
import { withLazyText } from '@/lib/opportunityLazyText'

/** Filters sheet state (Figma Opportunities — Filters). */
export interface RoleFilters {
  type: 'all' | 'player' | 'coach'
  position: string
  gender: string
  package: PackageFilterKey[]
  /** "Only roles my passports qualify for" — hides EU-only roles from non-EU players. */
  eligibleOnly: boolean
  /** Quick chip "No EU passport needed": roles with eu_passport_required = false. */
  noEuPassport?: boolean
  /** Country name as stored on the opportunity (location_country); '' = any. */
  country?: string
}

export const EMPTY_ROLE_FILTERS: RoleFilters = { type: 'all', position: '', gender: '', package: [], eligibleOnly: false }

export function countActiveRoleFilters(f: RoleFilters): number {
  return (f.type !== 'all' ? 1 : 0) + (f.position ? 1 : 0) + (f.gender ? 1 : 0) + f.package.length + (f.eligibleOnly ? 1 : 0) + (f.noEuPassport ? 1 : 0) + (f.country ? 1 : 0)
}

/**
 * `ownTeam` is the viewing player's own team (lib/opportunityList ownTeam).
 * While the team filter is that team, Mixed opportunities pass too: the
 * player can apply to them (fault 55). Any other team choice stays exact.
 */
export function applyRoleFilters(list: Vacancy[], f: RoleFilters, viewerIsEuEligible: boolean, ownTeam: string | null = null): Vacancy[] {
  return list.filter((v) => {
    if (f.type !== 'all' && v.opportunity_type !== f.type) return false
    if (f.position && v.position !== f.position) return false
    if (f.gender && v.gender !== f.gender && !(f.gender === ownTeam && v.gender === 'Mixed')) return false
    if (f.package.length > 0) {
      const benefits = (v.benefits ?? []).map((b) => b.toLowerCase())
      for (const key of f.package) {
        if (key === 'paid' ? !isPaid(v) : !benefits.includes(key)) return false
      }
    }
    if (f.eligibleOnly && v.eu_passport_required && !viewerIsEuEligible) return false
    if (f.noEuPassport && v.eu_passport_required) return false
    if (f.country && (v.location_country ?? '').trim().toLowerCase() !== f.country.trim().toLowerCase()) return false
    return true
  })
}

/**
 * Quick chips over the phone list (Figma 313:1417). Each maps onto the same
 * RoleFilters the sheet edits; "All" is selected while none of them is on.
 */
export type QuickChipKey = 'all' | 'women' | 'men' | 'mixed' | 'paid' | 'housing' | 'flights' | 'no-eu-passport'
export const QUICK_CHIPS: { key: QuickChipKey; label: string }[] = [
  withLazyText({ key: 'all' as const }, { label: () => tOpportunities('filters.chips.all') }),
  withLazyText({ key: 'women' as const }, { label: () => tOpportunities('filters.chips.women') }),
  withLazyText({ key: 'men' as const }, { label: () => tOpportunities('filters.chips.men') }),
  withLazyText({ key: 'mixed' as const }, { label: () => tOpportunities('filters.chips.mixed') }),
  withLazyText({ key: 'paid' as const }, { label: () => tOpportunities('filters.chips.paid') }),
  withLazyText({ key: 'housing' as const }, { label: () => tOpportunities('filters.chips.housing') }),
  withLazyText({ key: 'flights' as const }, { label: () => tOpportunities('filters.chips.flights') }),
  withLazyText({ key: 'no-eu-passport' as const }, { label: () => tOpportunities('filters.chips.noEuPassport') }),
]
const CHIP_PACKAGE: Partial<Record<QuickChipKey, PackageFilterKey>> = { paid: 'paid', housing: 'housing', flights: 'flights' }

export function isQuickChipOn(f: RoleFilters, key: QuickChipKey): boolean {
  switch (key) {
    case 'all': return !QUICK_CHIPS.some((c) => c.key !== 'all' && isQuickChipOn(f, c.key))
    case 'women': return f.gender === 'Women'
    case 'men': return f.gender === 'Men'
    case 'mixed': return f.gender === 'Mixed'
    case 'no-eu-passport': return f.noEuPassport === true
    default: return f.package.includes(CHIP_PACKAGE[key] as PackageFilterKey)
  }
}

export function toggleQuickChip(f: RoleFilters, key: QuickChipKey): RoleFilters {
  switch (key) {
    case 'all': {
      const chipPackages = Object.values(CHIP_PACKAGE)
      return { ...f, gender: f.gender === 'Women' || f.gender === 'Men' || f.gender === 'Mixed' ? '' : f.gender, package: f.package.filter((p) => !chipPackages.includes(p)), noEuPassport: false }
    }
    case 'women': return { ...f, gender: f.gender === 'Women' ? '' : 'Women' }
    case 'men': return { ...f, gender: f.gender === 'Men' ? '' : 'Men' }
    case 'mixed': return { ...f, gender: f.gender === 'Mixed' ? '' : 'Mixed' }
    case 'no-eu-passport': return { ...f, noEuPassport: !f.noEuPassport }
    default: {
      const pkg = CHIP_PACKAGE[key] as PackageFilterKey
      return { ...f, package: f.package.includes(pkg) ? f.package.filter((p) => p !== pkg) : [...f.package, pkg] }
    }
  }
}

/** Countries that have results, most first; the same country spelled in another case counts once. */
export function countryCounts(list: Vacancy[]): [string, number][] {
  const tally = new Map<string, [string, number]>()
  for (const v of list) {
    const name = v.location_country?.trim()
    if (!name) continue
    const key = name.toLowerCase()
    const seen = tally.get(key)
    if (seen) seen[1] += 1
    else tally.set(key, [name, 1])
  }
  return [...tally.values()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
}

/**
 * The list's filters as kept on its own history entry, so Back from an
 * opportunity returns to the same filtered list (iPhone check of 1.3.30,
 * fault 27). Anything that is not exactly this shape reads as "nothing kept".
 */
export function roleFiltersFromState(state: unknown): RoleFilters | null {
  const f = (state as { listFilters?: unknown } | null)?.listFilters as Partial<RoleFilters> | null | undefined
  if (!f || typeof f !== 'object') return null
  if (f.type !== 'all' && f.type !== 'player' && f.type !== 'coach') return null
  if (typeof f.position !== 'string' || typeof f.gender !== 'string' || typeof f.eligibleOnly !== 'boolean') return null
  if (!Array.isArray(f.package) || f.package.some((k) => typeof k !== 'string')) return null
  return {
    type: f.type,
    position: f.position,
    gender: f.gender,
    package: f.package,
    eligibleOnly: f.eligibleOnly,
    noEuPassport: f.noEuPassport === true,
    country: typeof f.country === 'string' ? f.country : '',
  }
}
