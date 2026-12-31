import { describe, it, expect } from 'vitest'
import { fitRows } from '@/lib/clubRecruiting'
const ctx = { roleGender: 'Women', playerCategoryLabel: null, firstName: 'A', lastActiveDays: null, playerClub: 'X', playerLeagueKnown: true, clubLeagueKnown: true }
const c = { gender_match: 1, availability: 1, competition_proximity: 1, position_match: 1, role_position: 'assistant_coach', candidate_position: 'assistant_coach' }
const t = (over: object, categories: string[] | null) => fitRows({ ...c, ...over }, { ...ctx, coach: { categories } }).map((r) => `${r.label}: ${r.detail}`)
describe('fit card for an opportunity to coach', () => {
  it('talks about coaching', () => { const o = t({}, ['adult_women']); expect(o.join(' ')).not.toMatch(/play/i) })
  it('other cases', () => { for (const [a, b] of [[{ position_match: 0.5, candidate_position: 'head_coach' }, ['any']], [{ gender_match: 0, position_match: 0, candidate_position: 'head_coach', availability: 0, competition_proximity: 0.5 }, ['adult_men', 'boys']], [{ gender_match: 0, position_match: 0, candidate_position: null, competition_proximity: 0 }, null]] as [object, string[] | null][]) { const o = t(a, b); expect(o.join(' ')).not.toMatch(/play/i) } })
  it('to play: unchanged', () => { expect(fitRows({ ...c, role_position: 'forward', candidate_position: 'forward' }, ctx).map((r) => r.label)).toEqual(['Position', 'Category', 'Open to play', 'Level']) })
})
