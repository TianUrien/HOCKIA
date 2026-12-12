import { describe, expect, it, vi } from 'vitest'
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
import { applyRevisedCampaign } from '@/lib/campaignSteps'
import { EMPTY_OFFER, type OfferFields } from '@/lib/brandOffers'

const base: OfferFields = { ...EMPTY_OFFER, objective: 'offer', title: 'Old', body: 'Old body', roles: ['player'], everywhere: false, country_ids: [3, 4], image_url: 'https://x/p.jpg', link_url: 'https://shop.example', perk: '15% off', promo_code: 'H15' }
const draft = { objective: 'offer' as const, title: 'New', body: 'New body', need: null, roles: ['player' as const, 'coach' as const], place: 'everywhere' as const, perk: '15% off', promo_code: 'H15' }

describe('applyRevisedCampaign', () => {
  it('takes the new words and keeps photo, link and a chosen list of countries', () => {
    const out = applyRevisedCampaign(base, draft, 'everywhere', 3)
    expect(out.title).toBe('New')
    expect(out.roles).toEqual(['player', 'coach'])
    expect(out.image_url).toBe('https://x/p.jpg')
    expect(out.link_url).toBe('https://shop.example')
    expect(out.country_ids).toEqual([3, 4])
  })
  it('moves the place only when the change moved it', () => {
    const out = applyRevisedCampaign({ ...base, everywhere: true, country_ids: [] }, { ...draft, place: 'my_country' }, 'everywhere', 3)
    expect(out.everywhere).toBe(false)
    expect(out.country_ids).toEqual([3])
  })
})
