import type { MarketItem } from '@/lib/marketplace'
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
const h = vi.hoisted(() => ({ kind: null as string | null | undefined }))
vi.mock('@/lib/campsAndBrands', async (orig) => ({ ...(await orig<typeof import('@/lib/campsAndBrands')>()), fetchCampaignKind: () => Promise.resolve(h.kind) }))

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MarketRow, MarketTile, OfferPill } from '@/components/marketplace/MarketParts'

/**
 * Founder 2026-11-22: a campaign says what it is. Before, every campaign
 * carried "Offer" on the member side, also one that only asks for questions.
 */
describe('the pill on a brand campaign, member side', () => {
  const text = () => screen.getByTestId('market-item-pill').textContent
  it('names the kind of campaign', () => {
    const { rerender } = render(<OfferPill objective="ask" />)
    expect(text()).toBe('Questions')
    rerender(<OfferPill objective="product" />)
    expect(text()).toBe('Product')
    rerender(<OfferPill objective="ambassador" />)
    expect(text()).toBe('Ambassadors')
  })
  it('an offer shows its perk, and nothing when it has none', () => {
    const { rerender } = render(<OfferPill objective="offer" perk="15% off" />)
    expect(text()).toBe('15% off')
    rerender(<OfferPill objective="offer" perk="  " />)
    expect(screen.queryByTestId('market-item-pill')).toBeNull()
  })
  it('a server that does not say the objective yet never says Offer', () => {
    const { rerender } = render(<OfferPill perk="Free delivery" />)
    expect(text()).toBe('Free delivery')
    rerender(<OfferPill />)
    expect(screen.queryByTestId('market-item-pill')).toBeNull()
  })
  it('a question campaign never shows a perk left on its row', () => {
    render(<OfferPill objective="ask" perk="15% off" />)
    expect(text()).toBe('Questions')
  })
})

/** Community > Brands on the computer said "Offer" on a camp, and nothing said it was promoted (design 2026-12-29). */
describe('every campaign in the list says it is promoted', () => {
  const item = { kind: 'offer', id: 'o1', brand_id: 'b1', brand_name: 'Northline', brand_slug: 'n', brand_logo_url: null, brand_profile_id: 'p1', brand_category: null, title: 'Goalkeeper camp', body: null, image_url: null, link_url: null, need: 'training_recovery', created_at: '2026-12-29T00:00:00Z', country_id: 1, base_country_id: null, objective: 'offer' } as MarketItem
  const draw = (Part: typeof MarketRow | typeof MarketTile, over: Partial<MarketItem> = {}) => render(
    <QueryClientProvider client={new QueryClient()}><Part item={{ ...item, ...over }} surface="marketplace" onOpen={vi.fn()} onMenu={vi.fn()} /></QueryClientProvider>,
  )
  for (const [kind, words] of [['camp', 'Camp, promoted'], ['scholarship', 'Scholarship, promoted'], [null, 'Brand, promoted'], [undefined, 'Promoted']] as const) {
    for (const [name, Part] of [['row', MarketRow], ['tile', MarketTile]] as const) {
      it(`${name}: ${words}, and never "Offer"`, async () => {
        h.kind = kind
        draw(Part)
        expect(await screen.findByText(words)).toBeInTheDocument()
        expect(screen.queryByText('Offer')).toBeNull()
      })
    }
  }
  it('keeps the perk beside it, and a camp has no second name', async () => {
    h.kind = 'camp'
    draw(MarketRow, { perk: '15% off', objective: 'ask' })
    // Before the kind is read: the perk, and not yet what it asks for.
    expect(screen.getAllByText('15% off')).toHaveLength(2)
    expect(screen.queryByText('Questions')).toBeNull()
    expect(await screen.findByText('Camp, promoted')).toBeInTheDocument()
    // Under the text on a phone, at the right on a computer.
    expect(screen.getAllByText('15% off')).toHaveLength(2)
    expect(screen.queryByText('Questions')).toBeNull()
  })
  it('a product is not a campaign', () => {
    draw(MarketRow, { kind: 'product', objective: undefined })
    expect(screen.queryByTestId('market-item-promoted')).toBeNull()
  })
})
