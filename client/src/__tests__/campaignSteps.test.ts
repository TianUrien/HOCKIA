import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))

import { EMPTY_OFFER, campaignEnd, type OfferFields } from '@/lib/brandOffers'
import { audienceEmpty, fillEmptyCampaign, firstStepWithProblems, lastAudience, placeMode, runsFor, stepProblems } from '@/lib/campaignSteps'
import type { CampaignDraft } from '@/lib/campaignDraft'

const NOW = new Date()
const ready: OfferFields = {
  ...EMPTY_OFFER,
  objective: 'offer',
  image_url: 'https://x.test/p.jpg',
  title: 'Grip fitting',
  body: 'A free grip fitting at your club.',
  link_url: 'shop.example.com',
  everywhere: true,
  roles: ['player'],
  ends_at: campaignEnd(NOW, 14),
}
const draft: CampaignDraft = { objective: 'ask', title: 'Questions about sticks?', body: 'Write to us.', need: 'gear', roles: ['coach'], place: 'my_country', perk: null }

describe('three-step campaign rules (slice 3)', () => {
  it('step 2 names every missing item at once', () => {
    const fields = { ...EMPTY_OFFER, objective: 'offer' as const }
    expect(stepProblems(fields, 2).map((p) => p.field)).toEqual(['card', 'card', 'card', 'link'])
  })

  it('the ask goal needs no link (export 38)', () => {
    expect(stepProblems({ ...ready, objective: 'ask', link_url: '' }, 2)).toEqual([])
    expect(stepProblems({ ...ready, link_url: '' }, 2).map((p) => p.field)).toEqual(['link'])
  })

  it('step 3 asks for who, where, the run and an ambassador campaign needs Open to partners', () => {
    const fields = { ...ready, roles: [], everywhere: false, ends_at: null }
    expect(stepProblems(fields, 3).map((p) => p.field)).toEqual(['who', 'where', 'runs'])
    expect(stepProblems({ ...ready, objective: 'ambassador' }, 3, { openToPartners: false }).map((p) => p.field)).toEqual(['partners'])
  })

  it('the need is missing only once Hockia answered with none', () => {
    expect(stepProblems(ready, 3, { need: undefined })).toEqual([])
    expect(stepProblems(ready, 3, { need: null }).map((p) => p.field)).toEqual(['need'])
    expect(stepProblems(ready, 3, { need: 'gear' })).toEqual([])
    expect(firstStepWithProblems(ready, { need: 'gear' })).toBeNull()
  })

  it('runs for 1 or 2 weeks', () => {
    expect(runsFor({ starts_at: null, ends_at: campaignEnd(NOW, 7) })).toBe(7)
    expect(runsFor({ starts_at: null, ends_at: campaignEnd(NOW, 14) })).toBe(14)
    expect(runsFor({ starts_at: null, ends_at: null })).toBeNull()
  })

  it('place segments read the fields', () => {
    expect(placeMode({ everywhere: true, regions: [], country_ids: [] }, 5)).toBe('everywhere')
    expect(placeMode({ everywhere: false, regions: [], country_ids: [5] }, 5)).toBe('my_country')
    expect(placeMode({ everywhere: false, regions: ['Europe'], country_ids: [] }, 5)).toBe('choose')
    expect(placeMode({ everywhere: false, regions: [], country_ids: [] }, 5)).toBeNull()
  })

  it('the last campaign gives its audience, newest first', () => {
    const o = (id: string, created_at: string, roles: OfferFields['roles']) => ({ id, created_at, updated_at: created_at, roles, everywhere: false, regions: [], country_ids: [3], area: '' })
    expect(lastAudience([o('a', '2026-11-01', ['player']), o('b', '2026-12-01', ['coach'])])?.roles).toEqual(['coach'])
    expect(lastAudience([o('a', '2026-11-01', ['player'])], 'a')).toBeNull()
    expect(audienceEmpty(EMPTY_OFFER)).toBe(true)
  })

  it('Hockia AI fills only empty fields and counts what the brand kept', () => {
    const empty = fillEmptyCampaign(EMPTY_OFFER, draft, 9, NOW)
    expect(empty.fields.objective).toBe('ask')
    expect(empty.fields.title).toBe(draft.title)
    expect(empty.fields.roles).toEqual(['coach'])
    expect(empty.fields.country_ids).toEqual([9])
    expect(empty.fields.ends_at).toBeTruthy()
    expect(empty.kept).toBe(0)

    const typed = fillEmptyCampaign({ ...EMPTY_OFFER, objective: 'offer', title: 'My own title', roles: ['player'] }, draft, 9, NOW)
    expect(typed.fields.title).toBe('My own title')
    expect(typed.fields.objective).toBe('offer')
    expect(typed.fields.roles).toEqual(['player'])
    expect(typed.fields.body).toBe(draft.body)
    expect(typed.kept).toBe(3)
  })
})
