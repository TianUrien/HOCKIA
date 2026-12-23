import { describe, expect, it, vi } from 'vitest'
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
import { MAX_QUESTIONS, answerRole, campaignQuestions, roleQuestions, takeCampaignAnswer, takeRoleAnswer } from '@/lib/aiQuestions'
import { emptyDraft } from '@/lib/postRole'
import { EMPTY_OFFER } from '@/lib/brandOffers'

const DEF = { baseLocation: 'Melbourne', countryName: 'Australia' }
const role = { ...emptyDraft(DEF), title: 'Midfielder for our women', position: 'midfielder' as const, gender: 'Women' as const }

describe('Hockia AI asks (slice 7)', () => {
  it('asks required fields first, then pay, length, housing or flights, at most three', () => {
    const qs = roleQuestions({ ...emptyDraft(DEF), title: 'Someone' })
    expect(qs.map((q) => q.key)).toEqual(['position', 'team', 'pay'])
    expect(qs).toHaveLength(MAX_QUESTIONS)
    expect(roleQuestions(role).map((q) => q.key)).toEqual(['pay', 'length', 'travel'])
  })

  it('never asks what is already set, and every chip is a form value', () => {
    const full = { ...role, pay: 'paid' as const, duration: 'Full season', benefits: ['housing'] }
    expect(roleQuestions(full)).toEqual([])
    expect(roleQuestions(role).find((q) => q.key === 'pay')?.options.map((o) => o.value)).toEqual(['paid', 'unpaid_development', 'either'])
  })

  it('a chip fills its field; both adds housing and flights once', () => {
    expect(answerRole(role, 'pay', 'paid').pay).toBe('paid')
    expect(answerRole({ ...role, benefits: ['housing'] }, 'travel', 'both').benefits).toEqual(['housing', 'flights'])
    expect(answerRole(role, 'travel', 'neither').benefits).toEqual([])
  })

  it('campaign: where only when a country can narrow it, who only with no role', () => {
    const c = { ...EMPTY_OFFER, objective: 'offer' as const, everywhere: true, roles: ['player' as const] }
    expect(campaignQuestions(c, 7).map((q) => q.key)).toEqual(['where'])
    expect(campaignQuestions(c, null)).toEqual([])
    expect(campaignQuestions({ ...c, roles: [] }, null).map((q) => q.key)).toEqual(['who'])
    expect(campaignQuestions({ ...c, everywhere: false, country_ids: [7] }, 7)).toEqual([])
  })
})

describe('a typed answer takes only the asked field', () => {
  const ai = { type: 'player', position: 'forward', team: 'Men', pay: 'paid', duration: 'Full season', startDate: null, package: ['housing'] }
  it('pay takes pay and nothing else', () => {
    const out = takeRoleAnswer(role, 'pay', ai)
    expect(out?.pay).toBe('paid')
    expect(out?.position).toBe('midfielder')
    expect(out?.gender).toBe('Women')
  })
  it('an answer that leaves the field unchanged is not usable', () => {
    expect(takeRoleAnswer({ ...role, pay: 'paid' }, 'pay', ai)).toBeNull()
    expect(takeRoleAnswer(role, 'travel', { ...ai, package: [] })).toBeNull()
  })
  it('campaign where moves only when the answer moved it', () => {
    const c = { ...EMPTY_OFFER, objective: 'offer' as const, everywhere: true, roles: ['player' as const] }
    expect(takeCampaignAnswer(c, 'where', { roles: ['coach'], place: 'everywhere' }, 'everywhere', 7)).toBeNull()
    const moved = takeCampaignAnswer(c, 'where', { roles: ['coach'], place: 'my_country' }, 'everywhere', 7)
    expect(moved?.country_ids).toEqual([7])
    expect(moved?.roles).toEqual(['player'])
  })

  it('"How long is it?" takes the start and the length it returns, and never writes null over a start', () => {
    const both = takeRoleAnswer(role, 'length', { ...ai, duration: '6 months', startDate: '2027-03-01' })
    expect(both?.duration).toBe('6 months')
    expect(both?.startDate).toBe('2027-03-01')
    const kept = takeRoleAnswer({ ...role, startDate: '2027-01-10' }, 'length', { ...ai, duration: '6 months', startDate: null })
    expect(kept?.duration).toBe('6 months')
    expect(kept?.startDate).toBe('2027-01-10')
  })
})
