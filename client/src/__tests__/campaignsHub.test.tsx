import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { BrandOffer } from '@/lib/brandOffers'

const navigateMock = vi.fn()
vi.mock('react-router-dom', async (orig) => ({ ...(await orig<typeof import('react-router-dom')>()), useNavigate: () => navigateMock }))
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
const results = vi.hoisted(() => ({ fetch: vi.fn() }))
vi.mock('@/lib/brandResults', async (orig) => ({ ...(await orig<typeof import('@/lib/brandResults')>()), fetchBrandResults: results.fetch }))

import { CampaignsAndResults } from '@/components/brands/offers/CampaignsAndResults'
import { offerShortLine, hubOrder } from '@/lib/brandOffers'

function offer(over: Partial<BrandOffer> = {}): BrandOffer {
  return {
    id: 'o1', status: 'live', pending: null, pending_status: null, review_note: null,
    title: '15% off sticks for your first season', body: 'b', image_url: null,
    link_url: 'https://example.com', country_ids: [1], area: null, roles: ['player'],
    starts_at: null, ends_at: null, submitted_at: '2026-10-23T08:00:00Z', live_at: '2026-11-01T00:00:00Z', ended_at: null,
    created_at: '2026-10-20T00:00:00Z', updated_at: '2026-12-09T10:00:00Z',
    shown: 158, opened: 31, contacted: 5, not_useful: 0, store_visits: 12,
    ...over,
  } as BrandOffer
}

const totals = (over = {}) => ({ shown: 1240, opened: 300, store_visits: 86, code_copies: 0, contacted: 12, not_useful: 0, ...over })
function resultsWith(waiting: number) {
  return { days: 30, totals: totals(), previous: { shown: 0, contacted: 0, store_visits: 0 }, offers: [], by_country: [], by_role: [], by_surface: [], seen_total: 0, contacts: [], waiting: { count: waiting, oldest_at: null }, market: [], market_total: null, products: [], community: { ambassadors: 0, invites_sent: 0, invites_accepted: 0, new_followers: 0 } }
}

const every = [
  offer({ id: 'ended', status: 'ended', title: 'Questions about choosing a stick?', live_at: '2026-10-01T00:00:00Z', ended_at: '2026-11-12T00:00:00Z', shown: 96, contacted: 7 }),
  offer({ id: 'draft', status: 'draft', title: 'Recovery kit for clubs', live_at: null }),
  offer({ id: 'down', status: 'not_approved', title: 'The best grips in Europe', review_note: 'a claim members can’t check' }),
  offer({ id: 'live', status: 'live' }),
  offer({ id: 'paused', status: 'paused', title: 'Kit for your first season abroad' }),
]

function renderHub(props: Partial<Parameters<typeof CampaignsAndResults>[0]> = {}) {
  const handlers = { onOpen: vi.fn(), onMenu: vi.fn(), onNew: vi.fn() }
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <CampaignsAndResults offers={every} loading={false} empty={<div data-testid="empty-stub" />} {...handlers} {...props} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return handlers
}

beforeEach(() => { navigateMock.mockReset(); results.fetch.mockReset(); results.fetch.mockResolvedValue(resultsWith(3)) })

describe('Campaigns and results on the phone (Create with Hockia AI, slice 4)', () => {
  it('period switch, three tiles, See all results and the amber waiting row', async () => {
    renderHub()
    expect(screen.getByRole('heading', { name: 'Campaigns and results' })).toBeTruthy()
    expect(screen.getByRole('tab', { name: '30 days' }).getAttribute('aria-selected')).toBe('true')
    const tiles = screen.getByTestId('campaigns-hub-tiles')
    expect(await within(tiles).findByText('1,240')).toBeTruthy()
    expect(tiles.textContent).toContain('Shown to')
    expect(tiles.textContent).toContain('To website')
    expect(tiles.textContent).toContain('Contacted')
    expect(results.fetch).toHaveBeenCalledWith(30)
    fireEvent.click(screen.getByRole('tab', { name: '7 days' }))
    expect(results.fetch).toHaveBeenCalledWith(7)

    expect((await screen.findByTestId('campaigns-hub-waiting')).textContent).toContain('3 people are waiting for your reply')
    fireEvent.click(screen.getByRole('button', { name: 'Reply' }))
    // Fault 69: the way back travels with the tap.
    expect(navigateMock).toHaveBeenCalledWith('/messages', { state: { returnTo: '/' } })
    fireEvent.click(screen.getByTestId('campaigns-hub-see-all'))
    expect(navigateMock).toHaveBeenCalledWith('/dashboard/results')
  })

  it('no waiting row when nobody is waiting', async () => {
    results.fetch.mockResolvedValue(resultsWith(0))
    renderHub()
    expect(await within(screen.getByTestId('campaigns-hub-tiles')).findByText('1,240')).toBeTruthy()
    expect(screen.queryByTestId('campaigns-hub-waiting')).toBeNull()
  })

  it('every status in the export order, with its line, and the "…" opens the actions', () => {
    const h = renderHub()
    expect(screen.getByText('Your campaigns, 1 of 5 live')).toBeTruthy()
    const rows = screen.getAllByTestId('campaigns-hub-row')
    expect(rows.map((r) => r.querySelector('span')?.textContent)).toEqual(['Live', 'Draft', 'Paused', 'Taken down', 'Ended'])
    expect(rows[0].textContent).toContain('158 shown, 12 went to your website')
    expect(rows[1].textContent).toContain('Only you can see this')
    expect(rows[2].textContent).toContain('Members don\'t see it.')
    expect(rows[3].textContent).toContain('Edit and publish again.')
    expect(rows[4].textContent).toContain('Ended 12 Nov. 96 shown, 12 went to your website.')
    fireEvent.click(within(rows[1]).getByTestId('campaigns-hub-row-menu'))
    expect(h.onMenu).toHaveBeenCalledWith(expect.objectContaining({ id: 'draft' }))
    fireEvent.click(within(rows[0]).getByText('15% off sticks for your first season'))
    expect(h.onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'live' }))
    fireEvent.click(screen.getByTestId('campaigns-hub-new'))
    expect(h.onNew).toHaveBeenCalled()
  })

  it('no campaigns: the empty card, and no second primary in a bottom bar', () => {
    renderHub({ offers: [] })
    expect(screen.getByTestId('empty-stub')).toBeTruthy()
    expect(screen.queryByTestId('campaigns-hub-new')).toBeNull()
  })

  it('short line: contacted instead of the store when the campaign has no store link; the small-audience mask stays', () => {
    expect(offerShortLine(offer({ objective: 'ask', store_visits: 0, shown: 96, contacted: 5 } as Partial<BrandOffer>))).toBe('96 shown, 5 wrote to you')
    expect(offerShortLine(offer({ shown: 2, opened: 1, contacted: 0 }))).toBe('Fewer than 5 members have seen it')
    expect(hubOrder(offer({ status: 'live', pending_status: 'not_approved' }))).toBe(3)
    // No zeros, at most two numbers; nothing at all says so.
    const ended = { status: 'ended', ended_at: '2026-11-11T10:00:00Z', live_at: '2026-10-01T00:00:00Z' } as Partial<BrandOffer>
    expect(offerShortLine(offer({ ...ended, shown: 0, opened: 0, store_visits: 0, contacted: 0 }))).toBe('Ended 11 Nov. No member saw it.')
    expect(offerShortLine(offer({ ...ended, shown: 96, store_visits: 0, contacted: 7 }))).toBe('Ended 11 Nov. 96 shown, 7 wrote to you.')
    expect(offerShortLine(offer({ ...ended, shown: 96, store_visits: 12, contacted: 7 }))).toBe('Ended 11 Nov. 96 shown, 12 went to your website.')
    expect(offerShortLine(offer({ shown: 0, opened: 0, store_visits: 0, contacted: 0, ends_at: null }))).toBe('No member has seen it yet')
  })
})
