import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const statusBar = vi.fn<(tone: string) => Promise<void>>(() => Promise.resolve())
vi.mock('@/lib/nativeUi', () => ({ setStatusBarForBackground: (tone: string) => statusBar(tone) }))
vi.mock('@/lib/afterPaint', () => ({ afterPaint: (fn: () => void) => { fn(); return () => {} } }))
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/components/Header', () => ({ default: () => null }))
vi.mock('@/components/safety/MoreMenu', () => ({ MoreMenu: ({ testId }: { testId: string }) => <button type="button" data-testid={testId} /> }))
vi.mock('@/components/safety/useReportAction', () => ({ useReportAction: () => ({ open: vi.fn(), sheet: null, item: null }) }))
vi.mock('@/hooks/useFollowBrand', () => ({ useFollowBrand: () => ({ isFollowing: false, toggle: vi.fn(), isPending: false }) }))
vi.mock('@/hooks/useCountryNames', () => ({ useCountryNames: () => () => [] }))
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => true }))
vi.mock('@/lib/auth', () => ({ useAuthStore: () => ({ user: { id: 'u1' }, profile: { role: 'player' } }) }))
const h = vi.hoisted(() => ({ ends: null as string | null, image: null as string | null, link: null as string | null, kind: null as string | null | undefined, wait: Promise.resolve() as Promise<void> }))
vi.mock('@/lib/campsAndBrands', async (orig) => ({ ...(await orig<typeof import('@/lib/campsAndBrands')>()), fetchCampaignKind: () => h.wait.then(() => h.kind) }))
vi.mock('@/lib/memberOffers', async (orig) => ({ ...(await orig<typeof import('@/lib/memberOffers')>()), fetchOfferObjective: () => Promise.resolve('offer') }))
vi.mock('@/hooks/useMemberOffers', () => ({
  useVisitId: () => 'v1',
  useOfferDetail: () => ({
    isLoading: false, isError: false,
    data: {
      id: 'o1', brand_id: 'b1', title: 'Health insurance for players moving to Europe', body: 'Cover from day one.', image_url: h.image,
      link_url: h.link, country_ids: [], area: null, roles: ['player'], ends_at: h.ends, everywhere: true,
      brand_name: 'Northline', brand_slug: 'northline', brand_logo_url: null, brand_category: 'Services', brand_country_id: 46,
      brand_profile_id: 'p-brand', brand_open_to_partners: true, member_country_id: 46,
    },
  }),
}))

import OfferDetailPage from '@/pages/OfferDetailPage'

const draw = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={['/offers/o1']}><Routes><Route path="/offers/:offerId" element={<OfferDetailPage />} /></Routes></MemoryRouter>
  </QueryClientProvider>,
)

/**
 * The campaign page opens on a dark cover (a photo, or the violet one when the
 * campaign has none) with the clock on top of it. The clock stayed dark there
 * (iPhone review, 2026-12-20, fault 47).
 */
describe('campaign page on a phone: the clock over the cover', () => {
  beforeEach(() => {
    statusBar.mockClear(); h.image = null
    // jsdom lays nothing out: a 250 px cover under a 59 px status bar.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ bottom: 250 } as DOMRect)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(59)
  })
  afterEach(() => { vi.restoreAllMocks() })

  for (const [name, image] of [['with no photo', null], ['with a photo', 'https://example.test/cover.jpg']] as const) {
    it(`is light over the cover ${name}, and dark again on leaving`, async () => {
      h.image = image
      const page = draw()
      await screen.findByTestId('offer-detail')
      await waitFor(() => expect(statusBar).toHaveBeenLastCalledWith('dark-bg'))
      expect(screen.getByTestId('cover-status-strip').getAttribute('data-past')).toBe('false')
      page.unmount()
      expect(statusBar).toHaveBeenLastCalledWith('light-bg')
    })
  }
})

/** Nobody buys a camp or a scholarship from a store (design 2026-12-29). */
describe('campaign page: the main button by what it is', () => {
  afterEach(() => { h.link = null; h.kind = null })
  for (const kind of ['camp', 'scholarship', 'scholarship_advice']) {
    it(`${kind}: the chat first, the link second, and no store`, async () => {
      h.link = 'https://example.test/camp'; h.kind = kind
      draw()
      expect(await screen.findByText('Ask Northline')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Open link' })).toBeInTheDocument()
      expect(screen.getByText('Website')).toBeInTheDocument()
      expect(screen.queryByText(/store/i)).toBeNull()
    })
  }
  it('a brand and its products keep the store', async () => {
    h.link = 'https://example.test/shop'; h.kind = null
    draw()
    expect(await screen.findByText('Go to store')).toBeInTheDocument()
    expect(screen.getByText('Store')).toBeInTheDocument()
  })
})

/** The campaign's last day on Hockia is not the camp's date (design 2026-12-29). */
describe('campaign page: the last day by what it is', () => {
  afterEach(() => { h.ends = null; h.kind = null })
  for (const [kind, label] of [['camp', 'Visible until'], ['scholarship', 'Visible until'], ['scholarship_advice', 'Visible until'], [null, 'Until']] as const) {
    it(`${kind ?? 'a brand'}: ${label}`, async () => {
      h.ends = '2027-01-07T23:59:59Z'; h.kind = kind
      draw()
      expect((await screen.findByText('7 Jan 2027')).previousElementSibling).toHaveTextContent(new RegExp(`^${label}$`))
    })
  }
})

/** Opened from a shared link nothing is known yet: the buttons must not change under the finger. */
describe('campaign page from a shared link', () => {
  afterEach(() => { h.link = null; h.kind = null; h.wait = Promise.resolve() })
  it('draws nothing until it knows what it is, then the chat first', async () => {
    let known = () => {}
    h.wait = new Promise<void>((r) => { known = r }); h.link = 'https://example.test/camp'; h.kind = 'camp'
    draw()
    await new Promise((r) => setTimeout(r, 30))
    expect(screen.queryByTestId('offer-detail')).toBeNull()
    expect(screen.queryByText('Go to store')).toBeNull()
    known()
    expect(await screen.findByText('Ask Northline')).toBeInTheDocument()
    expect(screen.queryByText('Go to store')).toBeNull()
  })
})

/** The close button and the three dots (where Report lives) left with the photo (design 2026-12-29). */
describe('campaign page on a phone: close and actions stay on screen', () => {
  it('glass over the photo, the white bar with the title once it has passed, and back', async () => {
    draw()
    await screen.findByTestId('offer-detail')
    const glass = screen.getByTestId('offer-cover-controls')
    const bar = screen.getByTestId('offer-top-bar')
    const cover = glass.previousElementSibling as HTMLElement
    const box = (top: number, height: number) => () => ({ top, bottom: top + height, left: 0, right: 390, width: 390, height, x: 0, y: top, toJSON: () => ({}) }) as DOMRect
    glass.getBoundingClientRect = box(59, 44)
    // The close is the last button in both, on the same side.
    const last = (el: HTMLElement) => [...el.querySelectorAll('button')].pop()
    expect(last(glass)).toHaveAccessibleName('Close')
    expect(last(bar)).toHaveAttribute('data-testid', 'offer-top-bar-close')
    const scrollTo = (y: number) => { cover.getBoundingClientRect = box(-y, 250); fireEvent.scroll(document) }
    // The first measure in jsdom is all zeros; the photo rests at the top either way.
    scrollTo(0)
    scrollTo(146)
    expect(bar).toHaveAttribute('inert')
    expect(glass).not.toHaveAttribute('inert')
    expect(screen.getByTestId('cover-status-strip')).toHaveAttribute('data-past', 'false')
    scrollTo(147)
    expect(bar).not.toHaveAttribute('inert')
    expect(bar).toHaveTextContent('Health insurance for players moving to Europe')
    expect(bar).toContainElement(screen.getByTestId('offer-detail-bar-more'))
    expect(bar).toContainElement(screen.getByTestId('offer-top-bar-close'))
    expect(glass).toHaveAttribute('inert')
    expect(screen.getByTestId('cover-status-strip')).toHaveAttribute('data-past', 'true')
    scrollTo(146)
    expect(bar).toHaveAttribute('inert')
    expect(glass).not.toHaveAttribute('inert')
  })
})
