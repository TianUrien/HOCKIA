/**
 * Phone Opportunities page (founder build go 2026-12-11): one list with no
 * repeats, quick filters built from what is open, a footer that is never
 * empty, wider sets when nothing matches, and similar opportunities.
 */
import { describe, expect, it, vi } from 'vitest'

// CI's unit job has no Supabase env: the eligibility helper imports the client transitively.
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
import type { Vacancy, Profile } from '@/lib/supabase'
import { EMPTY_ROLE_FILTERS, countActiveRoleFilters, applyRoleFilters, type RoleFilters } from '@/lib/opportunityFilters'
import { buildQuickFilters, loosenedSets, ownTeam, similarRoles, splitSections, toggleQuickFilter } from '@/lib/opportunityList'
import { cardFooterStatus, postedAgo } from '@/lib/opportunityRails'

const now = new Date('2026-12-11T12:00:00Z')
const ago = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString()
const inDays = (days: number) => new Date(now.getTime() + days * 86_400_000).toISOString().slice(0, 10)
let n = 0
const vac = (p: Partial<Vacancy> = {}): Vacancy => ({
  id: `v${++n}`, club_id: 'c1', title: 'Role', opportunity_type: 'player', position: 'midfielder', gender: 'Women', status: 'open',
  created_at: ago(2), application_deadline: null, benefits: [], compensation: null, eu_passport_required: false,
  location_city: 'Rome', location_country: 'Italy', requirements: [], custom_benefits: [], specialist_skills_wanted: [], ...p,
} as unknown as Vacancy)
const player = { id: 'p1', role: 'player', position: 'midfielder', gender: 'female', nationality_country_id: null, nationality2_country_id: null } as unknown as Profile
const f = (p: Partial<RoleFilters> = {}): RoleFilters => ({ ...EMPTY_ROLE_FILTERS, ...p })

describe('country filter', () => {
  const base = [vac({ location_country: 'Italy' }), vac({ location_country: 'Australia' }), vac({ location_country: 'australia ' })]
  it('matches the stored country name, case and spaces ignored, and counts as one active filter', () => {
    expect(applyRoleFilters(base, f({ country: 'Australia' }), false)).toHaveLength(2)
    expect(applyRoleFilters(base, f(), false)).toHaveLength(3)
    expect(countActiveRoleFilters(f({ country: 'Italy' }))).toBe(1)
  })
})

describe('own team', () => {
  it('comes from a player profile only', () => {
    expect(ownTeam(player)).toBe('Women')
    expect(ownTeam({ role: 'player', gender: 'Men' } as Profile)).toBe('Men')
    expect(ownTeam({ role: 'coach', gender: 'female' } as Profile)).toBeNull()
    expect(ownTeam({ role: 'player', gender: null } as Profile)).toBeNull()
    expect(ownTeam(null)).toBeNull()
  })
})

describe('quick filters', () => {
  const base = [
    vac({ location_country: 'Australia', compensation: 'paid', benefits: ['housing'] }),
    vac({ location_country: 'Australia' }),
    vac({ location_country: 'Italy', eu_passport_required: true }),
    vac({ gender: 'Men', location_country: 'Spain', benefits: ['flights'] }),
  ]
  const opts = { ownTeam: 'Women' as const, viewerIsEuEligible: false }

  it('order: own team, countries by result count, then the package chips that have results', () => {
    const chips = buildQuickFilters(base, f({ gender: 'Women' }), opts)
    expect(chips.map((c) => c.key)).toEqual(['team-Women', 'country-Australia', 'country-Italy', 'package-paid', 'package-housing', 'no-eu'])
    // Selected chips carry no count; unselected countries count under the other filters.
    expect(chips[0]).toMatchObject({ selected: true, count: null })
    expect(chips[1]).toMatchObject({ selected: false, count: 2 })
    expect(chips[2]).toMatchObject({ selected: false, count: 1 })
  })

  it('never offers a chip that would show nothing, and never the other team to a player', () => {
    const chips = buildQuickFilters(base, f({ gender: 'Women' }), opts)
    expect(chips.find((c) => c.key === 'package-flights')).toBeUndefined()
    expect(chips.find((c) => c.key === 'team-Men')).toBeUndefined()
    expect(chips.find((c) => c.key === 'team-Mixed')).toBeUndefined()
    expect(chips.find((c) => c.key === 'country-Spain')).toBeUndefined()
  })

  it('a selected chip stays so it can be turned off, and counts follow the other filters', () => {
    const chips = buildQuickFilters(base, f({ gender: 'Women', country: 'Italy' }), opts)
    expect(chips.find((c) => c.key === 'country-Italy')).toMatchObject({ selected: true, count: null })
    expect(chips.find((c) => c.key === 'country-Australia')).toMatchObject({ selected: false, count: 2 })
    // Housing has no result in Italy: gone while Italy is on.
    expect(chips.find((c) => c.key === 'package-housing')).toBeUndefined()
  })

  it('every country with results gets a chip: most results first, then A to Z, none hidden', () => {
    const names = ['Spain', 'Italy', 'Germany', 'Belgium', 'Netherlands', 'Australia', 'Argentina', 'Ireland', 'France']
    const many = [...names.map((c) => vac({ location_country: c })), vac({ location_country: 'Ireland' }), vac({ location_country: 'Ireland' }), vac({ location_country: 'Belgium' })]
    const chips = buildQuickFilters(many, f(), opts).filter((c) => c.kind === 'country')
    expect(chips.map((c) => [c.value, c.count])).toEqual([
      ['Ireland', 3], ['Belgium', 2], ['Argentina', 1], ['Australia', 1], ['France', 1], ['Germany', 1], ['Italy', 1], ['Netherlands', 1], ['Spain', 1],
    ])
  })

  it('"No EU passport needed" shows only while some opportunity asks for one', () => {
    const noneAsk = base.filter((v) => !v.eu_passport_required)
    expect(buildQuickFilters(noneAsk, f({ gender: 'Women' }), opts).find((c) => c.kind === 'no-eu')).toBeUndefined()
  })

  it('without a team on the profile, teams with results are offered with counts; Mixed stays hidden at zero', () => {
    const chips = buildQuickFilters(base, f(), { ownTeam: null, viewerIsEuEligible: false })
    expect(chips.filter((c) => c.kind === 'team').map((c) => [c.key, c.count])).toEqual([['team-Women', 3], ['team-Men', 1]])
  })

  it('toggling turns each kind on and off', () => {
    const [team, country] = buildQuickFilters(base, f({ gender: 'Women' }), opts)
    expect(toggleQuickFilter(f({ gender: 'Women' }), team).gender).toBe('')
    expect(toggleQuickFilter(f(), country).country).toBe('Australia')
    const housing = buildQuickFilters(base, f(), opts).find((c) => c.key === 'package-housing')!
    expect(toggleQuickFilter(f(), housing).package).toEqual(['housing'])
    expect(toggleQuickFilter(f({ package: ['housing'] }), { ...housing, selected: true }).package).toEqual([])
  })
})

describe('sections', () => {
  const mine = vac()
  const mineApplied = vac()
  const other = vac({ position: 'goalkeeper' })
  const ctx = { profile: player, countries: [] }

  it('For you = matches and not applied; everything else is More, the applied ones after the others; nothing repeats', () => {
    const { forYou, more } = splitSections([mine, mineApplied, other], ctx, new Set([mineApplied.id]))
    expect(forYou.map((v) => v.id)).toEqual([mine.id])
    expect(more.map((v) => v.id)).toEqual([other.id, mineApplied.id])
    expect(new Set([...forYou, ...more].map((v) => v.id)).size).toBe(3)
  })

  it('a posting of your own is never For you (design review 2026-12-11)', () => {
    const coach = { id: 'co1', role: 'coach', coach_recruits_for_team: true } as unknown as Profile
    const own = vac({ club_id: 'co1', opportunity_type: 'coach' })
    const theirs = vac({ club_id: 'c9', opportunity_type: 'coach' })
    const { forYou, more } = splitSections([own, theirs], { profile: coach, countries: [] }, new Set())
    expect(forYou.map((v) => v.id)).not.toContain(own.id)
    expect(more.map((v) => v.id)).toContain(own.id)
  })

  it('no For you without a position, for guests or for umpires', () => {
    const list = [mine, other]
    expect(splitSections(list, { profile: { ...player, position: null } as Profile, countries: [] }, new Set()).forYou).toEqual([])
    expect(splitSections(list, { profile: null, countries: [] }, new Set()).forYou).toEqual([])
    expect(splitSections(list, { profile: { ...player, role: 'umpire' } as Profile, countries: [] }, new Set()).forYou).toEqual([])
  })

})

describe('card footer', () => {
  it('is never empty: Applied, New, Closes, or how long it has been posted', () => {
    expect(cardFooterStatus(vac(), '2026-11-21T10:00:00Z', now)).toEqual({ label: 'Applied 21 Nov', tone: 'quiet' })
    expect(cardFooterStatus(vac(), '', now)).toEqual({ label: 'Applied', tone: 'quiet' })
    expect(cardFooterStatus(vac(), null, now)).toEqual({ label: 'New', tone: 'brand' })
    expect(cardFooterStatus(vac({ application_deadline: inDays(3) }), null, now)).toEqual({ label: 'Closes in 3 days', tone: 'amber' })
    expect(cardFooterStatus(vac({ created_at: ago(21) }), null, now)).toEqual({ label: 'Posted 3 weeks ago', tone: 'quiet' })
  })

  it('New for 7 days wins over a far deadline; closing in 14 days or fewer wins over New', () => {
    expect(cardFooterStatus(vac({ application_deadline: inDays(40) }), null, now)).toEqual({ label: 'New', tone: 'brand' })
    expect(cardFooterStatus(vac({ application_deadline: inDays(15) }), null, now)).toEqual({ label: 'New', tone: 'brand' })
    expect(cardFooterStatus(vac({ application_deadline: inDays(14) }), null, now)).toEqual({ label: 'Closes in 14 days', tone: 'ink' })
    expect(cardFooterStatus(vac({ application_deadline: inDays(5) }), null, now)).toEqual({ label: 'Closes in 5 days', tone: 'amber' })
    expect(cardFooterStatus(vac({ created_at: ago(7), application_deadline: inDays(40) }), null, now).label).toBe('New')
  })

  it('after 7 days a far deadline shows again, and a reopened opportunity is not new: published_at is not read', () => {
    expect(cardFooterStatus(vac({ created_at: ago(8), application_deadline: inDays(40) }), null, now).label).toMatch(/^Closes \d/)
    const reopened = vac({ created_at: ago(40), published_at: ago(0) } as Partial<Vacancy>)
    expect(cardFooterStatus(reopened, null, now)).toEqual({ label: 'Posted 5 weeks ago', tone: 'quiet' })
  })

  it('posted: days, then weeks, then months', () => {
    expect(postedAgo(ago(0), now)).toBe('today')
    expect(postedAgo(ago(1), now)).toBe('1 day ago')
    expect(postedAgo(ago(9), now)).toBe('9 days ago')
    expect(postedAgo(ago(15), now)).toBe('2 weeks ago')
    expect(postedAgo(ago(75), now)).toBe('2 months ago')
  })
})

describe('nothing matches', () => {
  const base = [
    vac({ position: 'goalkeeper', location_country: 'Spain' }),
    vac({ position: 'midfielder', location_country: 'Italy' }),
    vac({ position: 'forward', location_country: 'Italy' }),
    vac({ gender: 'Men', position: 'goalkeeper', location_country: 'Italy' }),
  ]
  it('offers the wider sets that do have results: any country, any position, the whole team', () => {
    const active = f({ gender: 'Women', position: 'goalkeeper', country: 'Italy' })
    expect(applyRoleFilters(base, active, false)).toHaveLength(0)
    expect(loosenedSets(base, active, false).map((s) => [s.key, s.count])).toEqual([['no-country', 1], ['no-position', 2], ['team-only', 3]])
  })
  it('leaves out a wider set with no results, and repeats none', () => {
    const sets = loosenedSets(base, f({ gender: 'Women', country: 'France' }), false)
    expect(sets.map((s) => s.key)).toEqual(['no-country'])
    expect(loosenedSets([], f({ country: 'France' }), false)).toEqual([])
  })
})

describe('similar opportunities', () => {
  it('same position and team, open, not applied, never the one on screen, two at most, newest first', () => {
    const current = vac()
    const older = vac({ created_at: ago(9) })
    const newer = vac({ created_at: ago(1) })
    const third = vac({ created_at: ago(5) })
    const applied = vac()
    const otherTeam = vac({ gender: 'Men' })
    const otherPosition = vac({ position: 'forward' })
    const closed = vac({ status: 'closed' as Vacancy['status'] })
    const out = similarRoles(current, [current, older, newer, third, applied, otherTeam, otherPosition, closed], new Set([applied.id]))
    expect(out.map((v) => v.id)).toEqual([newer.id, third.id])
  })
  it('nothing without a position', () => {
    expect(similarRoles(vac({ position: null }), [vac()], new Set())).toEqual([])
  })
})
