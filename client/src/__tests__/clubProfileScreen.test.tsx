import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { clubLeagueLine, leagueBandNote, openRoleLine } from '@/lib/clubProfileCopy'

// Figma 04 Club › Club profile (337:372 / 337:588): the league fact row and
// the public open-role card's second line.
describe('clubLeagueLine', () => {
  it('merges an identical men and women league', () => {
    expect(clubLeagueLine('Leinster Division 1A', 'Leinster Division 1A')).toBe('Leinster Division 1A, men & women')
    expect(clubLeagueLine('Premier Division', ' premier division ')).toBe('Premier Division, men & women')
  })
  it('names each side when they differ', () => {
    expect(clubLeagueLine('Premier Division', 'Serie A1')).toBe('Premier Division for men, Serie A1 for women')
  })
  it('handles one side and none', () => {
    expect(clubLeagueLine('Premier Division', null)).toBe('Premier Division, men')
    expect(clubLeagueLine(null, 'Serie A1')).toBe('Serie A1, women')
    expect(clubLeagueLine('', undefined)).toBeNull()
  })
})

describe('openRoleLine', () => {
  // These lines read the clock, and a day in another year carries its year: fixed, so the test does not break each January.
  beforeEach(() => { vi.useFakeTimers({ now: new Date('2026-08-20T12:00:00Z'), toFake: ['Date'] }) })
  afterEach(() => { vi.useRealTimers() })
  it('reads "Open opportunity · from 1 Sep · 7 months"', () => {
    expect(openRoleLine({ startDate: '2026-09-01', durationText: '7' })).toBe('Open opportunity, from 1 Sep, 7 months')
  })
  it('drops the parts it does not have', () => {
    expect(openRoleLine({ startDate: null, durationText: null })).toBe('Open opportunity')
    expect(openRoleLine({ startDate: null, durationText: 'Permanent ' })).toBe('Open opportunity, Permanent')
  })
})

describe('leagueBandNote', () => {
  it('names the unbanded leagues, once each', () => {
    expect(leagueBandNote([{ name: 'Leinster Division 1A', band: null }, { name: 'Leinster Division 1A', band: null }])).toBe(
      "Hockia doesn't have a level for Leinster Division 1A yet. Until it does, fit can't compare levels for your opportunities.",
    )
    expect(leagueBandNote([{ name: 'A', band: null }, { name: 'B', band: null }])).toContain('for A and B yet')
  })
  it('is silent when every league has a band', () => {
    expect(leagueBandNote([{ name: 'Premier Division', band: 3 }])).toBeNull()
    expect(leagueBandNote([])).toBeNull()
  })
})
