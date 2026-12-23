import { renderHook, waitFor } from '@testing-library/react'
import { beforeAll, describe, expect, it, vi } from 'vitest'

const row = (id: string, men: string | null, women: string | null) => ({
  id, avatar_url: null, claimed_profile: null,
  men_league: men ? { name: men, level_band_global: 5 } : null,
  women_league: women ? { name: women, level_band_global: 7 } : null,
})
vi.mock('@/lib/supabase', () => ({
  supabase: { from: () => ({ select: () => ({ in: () => Promise.resolve({ data: [row('two', 'Hockey One', 'Premier'), row('same', 'Serie A', 'Serie A'), row('one', 'Serie B', null), row('seen', 'Hockey One', 'Premier')], error: null }) }) }) },
}))
import { getClubLeagues, getClubLevelBand, getPlayerLeagueName, prefetchWorldClubLogos, useWorldClubLogo } from '@/hooks/useWorldClubLogo'

// A men's player read the club's women's league (iPhone 2026-12-19).
describe('the league on a member card', () => {
  beforeAll(() => prefetchWorldClubLogos(['two', 'same', 'one']))

  it('is the one of the member\'s own category', () => {
    expect(getPlayerLeagueName('two', 'adult_men')).toBe('Hockey One')
    expect(getPlayerLeagueName('two', 'boys')).toBe('Hockey One')
    expect(getPlayerLeagueName('two', 'adult_women')).toBe('Premier')
  })

  it('is never guessed for mixed or unknown', () => {
    for (const c of ['mixed', null]) {
      expect(getPlayerLeagueName('two', c)).toBeNull()
      expect(getPlayerLeagueName('same', c)).toBe('Serie A')
      expect(getPlayerLeagueName('one', c)).toBe('Serie B')
    }
  })

  it('is none when their own category has no league, never the other one', () => {
    expect(getPlayerLeagueName('one', 'adult_women')).toBeNull()
    expect(getPlayerLeagueName('one', 'adult_men')).toBe('Serie B')
  })

  it('a club keeps both apart', () => {
    expect(getClubLeagues('two')).toEqual({ women: 'Premier', men: 'Hockey One' })
    expect(getClubLeagues('missing')).toEqual({ women: null, men: null })
  })
})

// Opening the full profile first left the club known by its crest only: no
// league and no level on any later card (iPhone 2026-12-19).
it('a club first met through its crest still has its leagues and levels', async () => {
  const { unmount } = renderHook(() => useWorldClubLogo('seen'))
  await waitFor(() => expect(getClubLeagues('seen')).toEqual({ women: 'Premier', men: 'Hockey One' }))
  await prefetchWorldClubLogos(['seen'])
  expect(getPlayerLeagueName('seen', 'adult_men')).toBe('Hockey One')
  expect(getClubLevelBand('seen', 'Men')).toBe(5)
  unmount()
})
