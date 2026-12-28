import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { roleLeague } from '@/lib/roleLeague'

const both = { men: 'Premiership', women: 'National League' }

describe('the league of a role', () => {
  it("is its own team's", () => {
    for (const gender of ['Women', 'Girls']) expect(roleLeague(gender, both, null), gender).toBe('National League')
    for (const gender of ['Men', 'Boys']) expect(roleLeague(gender, both, null), gender).toBe('Premiership')
  })

  it("is never the other team's, from the directory or from the profile", () => {
    expect(roleLeague('Women', { men: 'Premiership', women: null }, { men: 'Premiership', women: ' ' })).toBeNull()
    expect(roleLeague('Men', { men: null, women: 'National League' }, null)).toBeNull()
    expect(roleLeague('Women', { men: 'Premiership', women: null }, both)).toBe('National League')
  })

  it('with a mixed team or none, is a name only when there is no doubt', () => {
    for (const gender of ['Mixed', null, undefined]) {
      expect(roleLeague(gender, both, null)).toBeNull()
      expect(roleLeague(gender, { men: 'Premier', women: 'Premier' }, null)).toBe('Premier')
      expect(roleLeague(gender, { men: 'Premier', women: null }, null)).toBe('Premier')
      expect(roleLeague(gender, null, null)).toBeNull()
    }
  })

  it('is the rule both screens use', () => {
    for (const page of ['OpportunitiesPage', 'OpportunityDetailPage']) {
      const src = readFileSync(`src/pages/${page}.tsx`, 'utf8')
      expect(src).toContain('roleLeague(')
      expect(src).not.toMatch(/men_league\?\.name \?\? [\w.]*women_league/)
    }
  })
})
