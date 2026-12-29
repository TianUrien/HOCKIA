import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const h = vi.hoisted(() => ({ on: true, kind: null as string | null | undefined, objective: 'offer' }))
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/campsSwitch', () => ({ campsPageOn: () => h.on }))
vi.mock('@/lib/auth', () => ({ useAuthStore: (pick: (s: object) => unknown) => pick({ profile: { role: 'player' } }) }))
vi.mock('@/hooks/useCountryNames', () => ({ useCountryNames: () => () => [] }))
vi.mock('@/lib/campsAndBrands', async (orig) => ({ ...(await orig<typeof import('@/lib/campsAndBrands')>()), fetchCampaignKind: () => Promise.resolve(h.kind) }))
vi.mock('@/lib/memberOffers', async (orig) => ({ ...(await orig<typeof import('@/lib/memberOffers')>()), fetchOfferObjective: () => Promise.resolve(h.objective) }))
vi.mock('@/hooks/useMemberOffers', () => ({
  useVisitId: () => 'v1', useOfferImpression: () => ({ current: null }),
  useOffersForMe: () => ({ data: [{ id: 'o1', brand_id: 'b1', brand_name: 'Northline', title: 'Summer camp', body: 'Five days.', image_url: null, link_url: null, country_ids: [], area: null, roles: ['player'], everywhere: true, member_country_id: null }] }),
}))
const brand = (id: string) => ({ id, name: `Brand ${id}` })
vi.mock('@/hooks/useBrands', () => ({ useBrands: () => ({ brands: [brand('x')], isLoading: false }) }))
vi.mock('@/hooks/useMarketplace', () => ({ useMarketplace: () => ({ data: [{ id: 'p1', kind: 'product', brand_id: 'x' }] }), useOpenMarketItem: () => vi.fn() }))
vi.mock('@/components/brands', () => ({ BrandCard: ({ brand: b }: { brand: { name: string } }) => <p>{b.name}</p> }))
vi.mock('@/components/marketplace/MarketParts', () => ({ ItemMenuSheet: () => null, MarketRow: () => <p>A product</p> }))

import { FeedOffer } from '@/components/home/v1/FeedOffer'
import { BrandsOnHockia } from '@/components/camps/BrandsOnHockia'

const draw = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>)

describe("Home's card says what the Camps & brands page says (design 2026-12-29)", () => {
  beforeEach(() => { h.on = true; h.kind = null; h.objective = 'offer' })
  for (const [kind, objective, label] of [['camp', 'offer', 'See the camp'], ['scholarship', 'ask', 'See the scholarship'], [null, 'product', 'See the product']] as const) {
    it(`${kind ?? 'brand'}: ${label}`, async () => {
      h.kind = kind; h.objective = objective
      draw(<FeedOffer />)
      expect((await screen.findByTestId('member-offer-see')).textContent).toBe(label)
      expect(screen.getByTestId('member-offer-not-useful').textContent).toBe('Not interested')
    })
  }
  it('a kind that could not be read stays neutral', async () => {
    h.kind = undefined
    draw(<FeedOffer />)
    expect((await screen.findByTestId('member-offer-see')).textContent).toBe('See details')
  })
  it('with the page off nothing changes', async () => {
    h.on = false; h.kind = 'camp'
    draw(<FeedOffer />)
    expect((await screen.findByTestId('member-offer-see')).textContent).toBe('See details')
    expect(screen.getByTestId('member-offer-not-useful').textContent).toBe('Not interested')
  })
})

it('Brands on Hockia: the brands first, then the products, then all of them', () => {
  draw(<BrandsOnHockia />)
  expect(screen.getByTestId('brands-on-hockia').textContent).toMatch(/Brand x.*A product.*See all brands/)
})
