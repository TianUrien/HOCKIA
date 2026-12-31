import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { emptyDraft, locationIsFromClub } from '@/lib/postRole'
import { aiDraftFailedCopy, applyAiDraft, checkSummary, type AiRoleDraft } from '@/lib/postRoleAi'

const base = emptyDraft({ baseLocation: 'Rome', countryName: 'Italy' })
const ai: AiRoleDraft = {
  type: 'player', position: 'defender', team: 'Men', title: 'Left back', level: null, skills: [],
  startDate: '2027-01-01', duration: 'Full season', pay: 'paid', package: ['housing'], euPassport: false,
  description: 'We’re looking for a left back for our men’s 1st team from January.',
}

describe('Club speed CS2 · Start with Hockia AI', () => {
  it('fills steps 1–3 and keeps the location from the club profile', () => {
    const d = applyAiDraft(base, ai)
    expect(d).toMatchObject({ type: 'player', position: 'defender', gender: 'Men', title: 'Left back', pay: 'paid', benefits: ['housing'], duration: 'Full season', startDate: '2027-01-01' })
    expect(d.city).toBe(base.city)
    expect(d.country).toBe(base.country)
    expect(d.description).toContain('left back')
  })

  it('summarises the five parts, with Not set · optional and Needed', () => {
    // These lines read the clock, and a day in another year carries its year: fixed, so the test does not break each January.
    vi.useFakeTimers({ now: new Date('2026-12-20T12:00:00Z'), toFake: ['Date'] })
    onTestFinished(() => { vi.useRealTimers() })
    const [role, who, offer, where, about] = checkSummary(applyAiDraft(base, ai), { fromClub: true })
    expect(role.lines).toEqual(['Left back', "Defender, Men's team"])
    expect(role.secondaryFrom).toBe(1)
    expect(role.optionalMissing).toEqual([])
    expect(who.lines).toEqual([])
    expect(who.optionalMissing).toEqual(['level', 'skills'])
    expect(role.neededMissing).toEqual([])
    expect(offer.lines).toEqual(['Starts 1 Jan 2027, Full season', 'Paid, Housing'])
    expect(where.lines[0]).toMatch(/from your club profile$/)
    expect(about.lines[0]).toContain('left back')

    const bare = checkSummary(applyAiDraft(base, { ...ai, position: null, team: null, pay: null, duration: null, startDate: null, package: [], description: '' }), { fromClub: true })
    expect(bare[0].neededMissing).toEqual(['position', 'team'])
    expect(bare[2].optionalMissing).toEqual(['start', 'length', 'pay'])
    expect(bare[4].optionalMissing).toEqual(['description'])
  })

  it('says back who the club wants: level, skills, EU passport and what blocks a candidate', () => {
    const d = { ...applyAiDraft(base, { ...ai, level: 'elite', skills: ['drag_flicker'], euPassport: true }), levelRequired: true }
    const who = checkSummary(d, { fromClub: true })[1]
    expect(who.key).toBe('who')
    expect(who.lines[0]).toMatch(/^Level: /)
    expect(who.lines[1]).toMatch(/^Skills: /)
    expect(who.lines[2]).toBe('EU passport required')
    expect(who.optionalMissing).toEqual([])
    expect(who.note).toContain('Must have:')
    expect(who.note).toContain('EU passport')

    const coach = checkSummary(applyAiDraft(base, { ...ai, type: 'coach', position: 'head_coach', euPassport: true }), { fromClub: true })[1]
    expect(coach.lines).toEqual(['EU passport required'])
    expect(coach.optionalMissing).toEqual([])
  })

  it('a coach draft drops player-only fields', () => {
    const d = applyAiDraft(base, { ...ai, type: 'coach', position: 'head_coach', team: 'Girls', level: 'elite', skills: ['pressing'] })
    expect(d.level).toBeNull()
    expect(d.skills).toEqual([])
    expect(d.gender).toBe('Girls')
  })

  describe('Where: a city in the club\'s words wins over the profile city', () => {
    const profile = { baseLocation: 'Manchester', countryName: 'England' }
    const fresh = emptyDraft(profile)
    const countryNames = ['England', 'France', 'Scotland']
    const midfielder: AiRoleDraft = { ...ai, position: 'midfielder', team: 'Women', title: 'Midfielder for our women\'s first team', description: 'We need a midfielder for our women\'s first team in London.' }

    it('"in London" gives London, England, without the profile label', () => {
      const d = applyAiDraft(fresh, { ...midfielder, city: 'London', country: 'England' }, countryNames)
      expect(d.city).toBe('London')
      expect(d.country).toBe('England')
      const fromClub = locationIsFromClub(profile, d)
      expect(fromClub).toBe(false)
      expect(checkSummary(d, { fromClub })[3].lines).toEqual(['London, England'])
    })

    it('with no city in the text, keeps the profile city and says so', () => {
      for (const noCity of [{}, { city: null, country: null }, { city: '  ', country: 'France' }]) {
        const d = applyAiDraft(fresh, { ...midfielder, description: 'We need a midfielder for our women\'s first team.', ...noCity }, countryNames)
        expect(d.city).toBe('Manchester')
        expect(d.country).toBe('England')
        const fromClub = locationIsFromClub(profile, d)
        expect(fromClub).toBe(true)
        expect(checkSummary(d, { fromClub })[3].lines).toEqual(['Manchester, England, from your club profile'])
      }
    })

    it('a country that is not a countries row ("UK") keeps the profile location and its label', () => {
      for (const country of ['UK', 'United Kingdom', null]) {
        const d = applyAiDraft(fresh, { ...midfielder, city: 'London', country }, countryNames)
        expect([d.city, d.country]).toEqual(['Manchester', 'England'])
        const fromClub = locationIsFromClub(profile, d)
        expect(fromClub).toBe(true)
        expect(checkSummary(d, { fromClub })[3].lines).toEqual(['Manchester, England, from your club profile'])
      }
      // Before the countries list loads nothing matches, so the profile location stays too.
      expect(applyAiDraft(fresh, { ...midfielder, city: 'London', country: 'England' }).city).toBe('Manchester')
      // Case is forgiven; the row's own spelling is kept.
      expect(applyAiDraft(fresh, { ...midfielder, city: 'Edinburgh', country: 'scotland' }, countryNames).country).toBe('Scotland')
    })

    it('a revise that names no city keeps the city the club already has', () => {
      const london = applyAiDraft(fresh, { ...midfielder, city: 'London', country: 'England' }, countryNames)
      const revised = applyAiDraft(london, { ...midfielder, pay: 'paid', city: null, country: null }, countryNames)
      expect([revised.city, revised.country]).toEqual(['London', 'England'])
    })
  })

  it('says why it could not draft, and that the words were kept', () => {
    expect(aiDraftFailedCopy('limit')).toContain('today’s Hockia AI drafts')
    expect(aiDraftFailedCopy(null)).toContain('Your words are in “About the opportunity”')
  })
})
