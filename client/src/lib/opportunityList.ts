import type { Profile, Vacancy } from '@/lib/supabase'
import { applyRoleFilters, countryCounts, type RoleFilters } from '@/lib/opportunityFilters'
import { isRelevantForViewer, type RelevanceContext } from '@/lib/opportunityRails'

/**
 * Phone Opportunities page (founder build go 2026-12-11): one list with no
 * repeats, "For you" then "More opportunities", and quick filters built from
 * what is open right now. Pure functions over the open list.
 *
 * Phones keep this list whatever the count (founder 2026-12-22): members see
 * the opportunities straight away. The featured card and the rails are
 * desktop only.
 */

export type TeamValue = 'Women' | 'Men' | 'Mixed'

/** The adult team a player belongs to, from their profile; null when unknown. */
export function ownTeam(profile: (Pick<Profile, 'role' | 'gender'> & Partial<Pick<Profile, 'playing_category'>>) | null | undefined): 'Women' | 'Men' | null {
  if (!profile || profile.role !== 'player') return null
  const g = (profile.gender ?? '').trim().toLowerCase()
  if (['women', 'woman', 'female', 'f'].includes(g)) return 'Women'
  if (['men', 'man', 'male', 'm'].includes(g)) return 'Men'
  // No gender on file (an older Girls or Boys category leaves it empty): read
  // the category, as opportunityMatch does. Mixed stays without a team.
  const category = profile.playing_category
  if (category === 'adult_women' || category === 'girls') return 'Women'
  if (category === 'adult_men' || category === 'boys') return 'Men'
  return null
}

const sameCountry = (a: string | null | undefined, b: string | null | undefined) => !!b && (a ?? '').trim().toLowerCase() === b.trim().toLowerCase()

export type QuickFilter =
  | { kind: 'team'; key: string; value: TeamValue; selected: boolean; count: number | null }
  | { kind: 'country'; key: string; value: string; selected: boolean; count: number | null }
  | { kind: 'package'; key: string; value: 'paid' | 'housing' | 'flights'; selected: boolean; count: null }
  | { kind: 'no-eu'; key: string; selected: boolean; count: null }

/**
 * The quick filter row after the Filters chip: team, every country that has
 * results (with its count; none is hidden, the row scrolls sideways), then Paid, Housing, Flights and "No EU passport
 * needed". A chip that would show nothing is left out; a selected chip always
 * stays so it can be turned off. Counts sit on unselected chips only and
 * reflect the other active filters.
 */
export function buildQuickFilters(base: Vacancy[], f: RoleFilters, opts: { ownTeam: 'Women' | 'Men' | null; viewerIsEuEligible: boolean }): QuickFilter[] {
  const count = (next: RoleFilters) => applyRoleFilters(base, next, opts.viewerIsEuEligible, opts.ownTeam).length
  const out: QuickFilter[] = []

  // Team: a player sees their own team; anyone else sees the teams that have results.
  const teams: TeamValue[] = opts.ownTeam ? [opts.ownTeam] : ['Women', 'Men', 'Mixed']
  if (f.gender && !teams.includes(f.gender as TeamValue) && ['Women', 'Men', 'Mixed'].includes(f.gender)) teams.push(f.gender as TeamValue)
  for (const team of teams) {
    const selected = f.gender === team
    const n = count({ ...f, gender: team })
    if (!selected && n === 0) continue
    out.push({ kind: 'team', key: `team-${team}`, value: team, selected, count: selected || opts.ownTeam ? null : n })
  }

  // Countries, most results first, under the other active filters.
  const others = applyRoleFilters(base, { ...f, country: '' }, opts.viewerIsEuEligible, opts.ownTeam)
  const countries = countryCounts(others)
  if (f.country && !countries.some(([name]) => sameCountry(name, f.country))) countries.unshift([f.country, 0])
  for (const [name, n] of countries) {
    const selected = sameCountry(name, f.country)
    out.push({ kind: 'country', key: `country-${name}`, value: name, selected, count: selected ? null : n })
  }

  for (const key of ['paid', 'housing', 'flights'] as const) {
    const selected = f.package.includes(key)
    if (!selected && count({ ...f, package: [...f.package, key] }) === 0) continue
    out.push({ kind: 'package', key: `package-${key}`, value: key, selected, count: null })
  }
  const noEu = f.noEuPassport === true
  // Worth a chip only while some open opportunity does ask for an EU passport.
  const asksEu = applyRoleFilters(base, { ...f, noEuPassport: false }, opts.viewerIsEuEligible, opts.ownTeam).some((v) => v.eu_passport_required)
  if (noEu || (asksEu && count({ ...f, noEuPassport: true }) > 0)) out.push({ kind: 'no-eu', key: 'no-eu', selected: noEu, count: null })
  return out
}

export function toggleQuickFilter(f: RoleFilters, chip: QuickFilter): RoleFilters {
  switch (chip.kind) {
    case 'team': return { ...f, gender: chip.selected ? '' : chip.value }
    case 'country': return { ...f, country: chip.selected ? '' : chip.value }
    case 'package': return { ...f, package: chip.selected ? f.package.filter((p) => p !== chip.value) : [...f.package, chip.value] }
    case 'no-eu': return { ...f, noEuPassport: !chip.selected }
  }
}

export interface ListSections { forYou: Vacancy[]; more: Vacancy[] }

/**
 * "For you" = what matches the member's position, team and passports and they
 * have not applied to yet, and did not post themselves (founder 2026-12-11); everything else, applied ones
 * included, is "More opportunities". No "For you" without a position on the
 * profile, for guests, or for roles that cannot apply. A player matches on
 * either of their two positions, and in "More" the ones already applied to
 * come after all the others, each group in the list's own order (fault 55).
 */
export function splitSections(list: Vacancy[], ctx: RelevanceContext, appliedIds: ReadonlySet<string>): ListSections {
  const p = ctx.profile
  const canHaveForYou = !!p && ((p.role === 'player' && !!p.position?.trim()) || p.role === 'coach')
  const forYou: Vacancy[] = []
  const more: Vacancy[] = []
  const applied: Vacancy[] = []
  // A member's own posting lives under Mine, never under "For you" (design review 2026-12-11).
  for (const v of list) (appliedIds.has(v.id) ? applied : canHaveForYou && v.club_id !== p?.id && isRelevantForViewer(v, ctx, true) ? forYou : more).push(v)
  return { forYou, more: more.concat(applied) }
}

export interface LoosenedSet { key: 'no-country' | 'no-position' | 'team-only'; filters: RoleFilters; count: number }

/**
 * Nothing matches: up to three wider filter sets that do have results (drop
 * the country, drop the position, keep only the team).
 */
export function loosenedSets(base: Vacancy[], f: RoleFilters, viewerIsEuEligible: boolean, ownTeam: string | null = null): LoosenedSet[] {
  const count = (next: RoleFilters) => applyRoleFilters(base, next, viewerIsEuEligible, ownTeam).length
  const candidates: { key: LoosenedSet['key']; filters: RoleFilters }[] = []
  if (f.country) candidates.push({ key: 'no-country', filters: { ...f, country: '' } })
  if (f.position) candidates.push({ key: 'no-position', filters: { ...f, position: '' } })
  candidates.push({ key: 'team-only', filters: { type: f.type, position: '', gender: f.gender, package: [], eligibleOnly: false, noEuPassport: false, country: '' } })
  const seen = new Set<string>()
  const out: LoosenedSet[] = []
  for (const c of candidates) {
    const x = c.filters
    const sig = JSON.stringify([x.type, x.position, x.gender, [...x.package].sort(), x.eligibleOnly, !!x.noEuPassport, (x.country ?? '').toLowerCase()])
    if (seen.has(sig)) continue
    seen.add(sig)
    const n = count(c.filters)
    if (n > 0) out.push({ ...c, count: n })
  }
  return out.slice(0, 3)
}

/**
 * Similar opportunities on the detail page: same position and team, open,
 * not applied to, never the one on screen. Two at most, newest first.
 */
export function similarRoles(current: Pick<Vacancy, 'id' | 'position' | 'gender' | 'opportunity_type'>, open: Vacancy[], appliedIds: ReadonlySet<string>, max = 2): Vacancy[] {
  if (!current.position) return []
  return open
    .filter((v) => v.id !== current.id && v.status === 'open' && v.opportunity_type === current.opportunity_type && v.position === current.position && v.gender === current.gender && !appliedIds.has(v.id))
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .slice(0, max)
}
