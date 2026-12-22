/**
 * Fault 60 (founder 2026-12-22): Girls and Boys leave the player's own
 * category, and Opportunities reads an older Girls or Boys value as the
 * player's team. Plus the small details of the same batch.
 */
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

// No database here: the modules under test only need the client to exist.
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
import { MultiCategorySelector, PlayingCategorySelector } from '@/components/CategorySelector'
import { PLAYER_OWN_CATEGORIES, playerCategoryChoices } from '@/lib/hockeyCategories'
import { ownTeam } from '@/lib/opportunityList'
import { COACH_TEAMS, TEAMS } from '@/lib/postRole'
import { dayFirst } from '@/lib/dayFirst'
import type { Profile } from '@/lib/supabase'
import esOpportunities from '@/locales/es/opportunities.json'

const radios = () => screen.getAllByRole('radio').map((r) => r.textContent)

describe("the player's own category", () => {
  it("offers Women's, Men's and Mixed, never Girls or Boys", () => {
    expect([...PLAYER_OWN_CATEGORIES]).toEqual(['adult_women', 'adult_men', 'mixed'])
    expect(playerCategoryChoices(null)).toEqual(['adult_women', 'adult_men', 'mixed'])
    expect(playerCategoryChoices('adult_men')).toEqual(['adult_women', 'adult_men', 'mixed'])
    render(<PlayingCategorySelector value={null} onChange={() => {}} />)
    expect(radios()).toEqual(["Women's", "Men's", 'Mixed'])
  })

  it('keeps an older Girls or Boys value as one more selected choice', () => {
    expect(playerCategoryChoices('girls')).toEqual(['adult_women', 'adult_men', 'mixed', 'girls'])
    expect(playerCategoryChoices('not-a-category')).toEqual(['adult_women', 'adult_men', 'mixed'])
    render(<PlayingCategorySelector value="boys" onChange={() => {}} />)
    expect(radios()).toEqual(["Women's", "Men's", 'Mixed', 'Boys'])
    expect(screen.getByRole('radio', { name: 'Boys' }).getAttribute('aria-checked')).toBe('true')
  })

  it('coaches still choose Girls and Boys', () => {
    render(<MultiCategorySelector value={[]} onChange={() => {}} />)
    const boxes = screen.getAllByRole('checkbox').map((b) => b.textContent)
    expect(boxes).toEqual(expect.arrayContaining(['Girls', 'Boys']))
  })
})

describe('the team Opportunities starts on', () => {
  const player = (gender: string | null, playing_category: string | null) => ({ role: 'player', gender, playing_category }) as Profile

  it('reads the category when no gender is on file', () => {
    expect(ownTeam(player(null, 'girls'))).toBe('Women')
    expect(ownTeam(player(null, 'adult_women'))).toBe('Women')
    expect(ownTeam(player(null, 'boys'))).toBe('Men')
    expect(ownTeam(player('', 'adult_men'))).toBe('Men')
  })

  it('Mixed, nothing, and other roles get no team', () => {
    expect(ownTeam(player(null, 'mixed'))).toBeNull()
    expect(ownTeam(player(null, null))).toBeNull()
    expect(ownTeam({ role: 'coach', gender: null, playing_category: 'girls' } as Profile)).toBeNull()
  })

  it('a gender on file still decides', () => {
    expect(ownTeam(player('Men', 'girls'))).toBe('Men')
  })
})

describe('small details', () => {
  it('a locked date of birth reads as a date', () => {
    expect(dayFirst('1995-05-15', { year: 'always' })).toBe('15 May 1995')
  })

  it("posting says Men's and Women's; stored values do not change", () => {
    expect(TEAMS.map((t) => t.label)).toEqual(['Men’s', 'Women’s', 'Mixed'])
    expect(TEAMS.map((t) => t.value)).toEqual(['Men', 'Women', 'Mixed'])
    expect(COACH_TEAMS.map((t) => t.label)).toEqual(['Men’s', 'Women’s', 'Mixed', 'Boys', 'Girls'])
  })

  it('the Spanish Contact row is short enough to fit', () => {
    expect(esOpportunities.apply.contactLater).toBe('Cuando el club responda')
  })
})
