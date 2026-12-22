/**
 * Phone Opportunities, fault 55 (founder 2026-12-22): the position on the
 * card, "For you" on both positions, applied ones last, and Mixed listed
 * with a player's own team.
 */
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
import type { Vacancy, Profile } from '@/lib/supabase'
import type { Country } from '@/hooks/useCountries'
import { EMPTY_ROLE_FILTERS, applyRoleFilters, countryCounts, type RoleFilters } from '@/lib/opportunityFilters'
import { buildQuickFilters, loosenedSets, splitSections } from '@/lib/opportunityList'
import { buildRails, isRelevantForViewer } from '@/lib/opportunityRails'
import { RoleCard } from '@/components/opportunities/RoleCard'

let n = 0
const day = (d: number) => new Date(Date.UTC(2026, 11, d, 12)).toISOString()
const vac = (p: Partial<Vacancy> = {}): Vacancy => ({
  id: `f${++n}`, club_id: 'c1', title: 'Join our first team', opportunity_type: 'player', position: 'midfielder', gender: 'Women', status: 'open',
  created_at: day(20), application_deadline: null, benefits: [], compensation: null, eu_passport_required: false,
  location_city: 'Rome', location_country: 'Italy', requirements: [], custom_benefits: [], specialist_skills_wanted: [], ...p,
} as unknown as Vacancy)
const f = (p: Partial<RoleFilters> = {}): RoleFilters => ({ ...EMPTY_ROLE_FILTERS, ...p })
const ids = (list: Vacancy[]) => list.map((v) => v.id)

const countries = [{ id: 1, code: 'AR' }, { id: 2, code: 'IT' }] as unknown as Country[]
const player = (p: Record<string, unknown> = {}) => ({
  id: 'p1', role: 'player', gender: 'female', position: 'midfielder', secondary_position: 'forward',
  nationality_country_id: 1, nationality2_country_id: 2, ...p,
} as unknown as Profile)

describe('Mixed is listed with a player’s own team', () => {
  const women = vac()
  const mixed = vac({ gender: 'Mixed', location_country: 'Spain' })
  const men = vac({ gender: 'Men', location_country: 'Belgium' })
  const base = [women, mixed, men]

  it('own team selected: Mixed passes too; the other team does not', () => {
    expect(ids(applyRoleFilters(base, f({ gender: 'Women' }), false, 'Women'))).toEqual([women.id, mixed.id])
    expect(ids(applyRoleFilters(base, f({ gender: 'Men' }), false, 'Men'))).toEqual([mixed.id, men.id])
  })

  it('everyone else (coach, umpire, brand, guest: no own team) keeps the team exact', () => {
    expect(ids(applyRoleFilters(base, f({ gender: 'Women' }), false))).toEqual([women.id])
    expect(ids(applyRoleFilters(base, f({ gender: 'Women' }), false, null))).toEqual([women.id])
  })

  it('Mixed alone still shows only Mixed, and a team that is not the player’s own stays exact', () => {
    expect(ids(applyRoleFilters(base, f({ gender: 'Mixed' }), false, 'Women'))).toEqual([mixed.id])
    expect(ids(applyRoleFilters(base, f({ gender: 'Men' }), false, 'Women'))).toEqual([men.id])
  })

  it('list, country chips and the wider sets agree on the same count', () => {
    const opts = { ownTeam: 'Women' as const, viewerIsEuEligible: false }
    const list = applyRoleFilters(base, f({ gender: 'Women' }), false, 'Women')
    const chips = buildQuickFilters(base, f({ gender: 'Women' }), opts)
    const countryChips = chips.filter((c) => c.kind === 'country')
    expect(countryChips.map((c) => c.value).sort()).toEqual(['Italy', 'Spain'])
    expect(countryChips.reduce((sum, c) => sum + (c.count ?? 0), 0)).toBe(list.length)
    expect(countryCounts(list)).toHaveLength(2)
    // Nothing in Spain for a midfielder… the whole-team suggestion counts Women's and Mixed.
    const none = f({ gender: 'Women', country: 'Belgium' })
    expect(applyRoleFilters(base, none, false, 'Women')).toHaveLength(0)
    const wider = loosenedSets(base, none, false, 'Women')
    expect(wider.find((w) => w.key === 'no-country')?.count).toBe(2)
  })
})

describe('"For you" uses both positions', () => {
  const mid = vac({ created_at: day(18) })
  const fwd = vac({ position: 'forward', created_at: day(21) })
  const gk = vac({ position: 'goalkeeper', created_at: day(19) })
  const list = [fwd, gk, mid] // the list's own order: newest first

  it('a player matches on the main or the second position, in the list’s order, not grouped', () => {
    const { forYou, more } = splitSections(list, { profile: player(), countries }, new Set())
    expect(ids(forYou)).toEqual([fwd.id, mid.id])
    expect(ids(more)).toEqual([gk.id])
  })

  it('without a second position only the main one matches', () => {
    const { forYou } = splitSections(list, { profile: player({ secondary_position: null }), countries }, new Set())
    expect(ids(forYou)).toEqual([mid.id])
  })

  it('desktop featured card and rail keep the main position, the one their "See all" filters by', () => {
    const ctx = { profile: player(), countries }
    expect(isRelevantForViewer(fwd, ctx)).toBe(false)
    expect(isRelevantForViewer(fwd, ctx, true)).toBe(true)
    const rail = buildRails([mid, vac(), fwd], ctx, null).find((r) => r.key === 'for-you')
    expect(rail?.roles.every((v) => v.position === 'midfielder')).toBe(true)
  })
})

describe('applied ones go last in "More opportunities"', () => {
  it('under any order: the others first, then the applied ones, each group in the list’s order', () => {
    const a = vac({ position: 'goalkeeper' }), b = vac({ position: 'goalkeeper' }), c = vac({ position: 'defender' }), d = vac({ position: 'goalkeeper' })
    const applied = new Set([a.id, c.id])
    const ctx = { profile: player(), countries }
    expect(ids(splitSections([a, b, c, d], ctx, applied).more)).toEqual([b.id, d.id, a.id, c.id])
    expect(ids(splitSections([d, c, b, a], ctx, applied).more)).toEqual([d.id, b.id, c.id, a.id])
  })

  it('an applied one that matches the player is never "For you": it sits with the applied ones', () => {
    const match = vac(), other = vac({ position: 'goalkeeper' })
    const { forYou, more } = splitSections([match, other], { profile: player(), countries }, new Set([match.id]))
    expect(forYou).toHaveLength(0)
    expect(ids(more)).toEqual([other.id, match.id])
  })

  it('coaches too, and members with no "For you" at all', () => {
    const coach = { id: 'co1', role: 'coach' } as unknown as Profile
    const x = vac({ opportunity_type: 'coach' }), y = vac({ opportunity_type: 'coach' })
    expect(ids(splitSections([x, y], { profile: coach, countries }, new Set([x.id])).forYou)).toEqual([y.id])
    const umpire = { id: 'u1', role: 'umpire' } as unknown as Profile
    expect(ids(splitSections([x, y], { profile: umpire, countries }, new Set([x.id])).more)).toEqual([y.id, x.id])
  })
})

describe('the design’s test case', () => {
  // A women's midfielder, second position forward, Argentine and Italian.
  const wMid = vac(), wFwdEu = vac({ position: 'forward', eu_passport_required: true }), mixedMid = vac({ gender: 'Mixed' })
  const mixedFwdEu = vac({ gender: 'Mixed', position: 'forward', eu_passport_required: true }), wGk = vac({ position: 'goalkeeper' })
  const mMid = vac({ gender: 'Men' }), appliedMid = vac()
  const base = [wMid, wFwdEu, mixedMid, mixedFwdEu, wGk, mMid, appliedMid]
  const sections = (profile: Profile) => splitSections(applyRoleFilters(base, f({ gender: 'Women' }), false, 'Women'), { profile, countries }, new Set([appliedMid.id]))

  it('with both passports: Women’s and Mixed, midfielder and forward, the EU ones included, none applied', () => {
    const { forYou, more } = sections(player())
    expect(ids(forYou)).toEqual([wMid.id, wFwdEu.id, mixedMid.id, mixedFwdEu.id])
    expect(ids(more)).toEqual([wGk.id, appliedMid.id])
  })

  it('with only the Argentine passport the EU ones are not "For you"', () => {
    const { forYou, more } = sections(player({ nationality2_country_id: null }))
    expect(ids(forYou)).toEqual([wMid.id, mixedMid.id])
    expect(ids(more)).toEqual([wFwdEu.id, mixedFwdEu.id, wGk.id, appliedMid.id])
  })
})

describe('the position on the card', () => {
  const card = (v: Vacancy) => render(<RoleCard vacancy={v} clubName="Club" clubLogo={null} publisherRole="club" countryFlag={null} league={null} applied={false} onOpen={vi.fn()} />)

  it('is the first chip of a player opportunity, before the team, and is read out with the title', () => {
    card(vac({ compensation: 'paid' }))
    const row = screen.getByTestId('role-card-package')
    expect(row.firstElementChild).toBe(screen.getByTestId('role-card-position'))
    expect(row.firstElementChild?.textContent).toBe('Midfielder')
    expect(row.children[1].textContent).toContain('Women')
    expect(screen.getByRole('button', { name: 'Join our first team, Midfielder at Club' })).toBeInTheDocument()
  })

  it('is left out when the title is only the position, and on coach opportunities', () => {
    const { unmount } = card(vac({ title: 'Women’s Midfielder' }))
    expect(screen.queryByTestId('role-card-position')).toBeNull()
    unmount()
    card(vac({ opportunity_type: 'coach', position: 'head_coach', title: 'Lead our academy' }))
    expect(screen.queryByTestId('role-card-position')).toBeNull()
  })
})
