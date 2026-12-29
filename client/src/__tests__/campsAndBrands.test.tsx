import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const h = vi.hoisted(() => ({
  store: { user: { id: 'u1', created_at: '2026-01-01T00:00:00Z' }, profile: { id: 'u1', role: 'player', base_country_id: 5 }, loading: false } as Record<string, unknown>,
  rows: [] as unknown[] | Error,
  offers: [] as unknown[],
  rpc: vi.fn(),
  track: vi.fn(),
  kind: { data: { kind: 'camp' }, error: null } as { data: unknown; error: unknown },
  dots: { messages: false, activity: true, requests: false },
}))
vi.mock('@/lib/supabase', () => ({ supabase: {
  rpc: (name: string, args?: unknown) => {
    h.rpc(name, args)
    if (name === 'get_camps_and_brands') return Promise.resolve(h.rows instanceof Error ? { data: null, error: h.rows } : { data: h.rows, error: null })
    if (name === 'camps_page_enabled') return Promise.resolve({ data: true, error: null })
    return Promise.resolve({ data: [], error: null })
  },
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve(h.kind) }) }) }),
} }))
vi.mock('@/lib/trackDbEvent', () => ({ trackDbEvent: h.track }))
vi.mock('@/lib/auth', () => ({ useAuthStore: (pick?: (s: unknown) => unknown) => (pick ? pick(h.store) : h.store) }))
vi.mock('@/components/Header', () => ({ default: () => null }))
vi.mock('@/components/nav/NavDrawer', () => ({ DrawerAvatarButton: () => null }))
vi.mock('@/components/hockiaAi/HockiaAiButton', () => ({ HockiaAiButton: () => null }))
vi.mock('@/components/camps/BrandsOnHockia', () => ({ BrandsOnHockia: () => <div data-testid="brands-on-hockia" /> }))
vi.mock('@/components/safety/useReportAction', () => ({ useReportAction: () => ({ open: vi.fn(), sheet: null, item: { key: 'report', label: 'Report', onSelect: vi.fn() } }) }))
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => true }))
vi.mock('@/hooks/useCountryNames', () => ({ useCountryNames: () => (ids: number[]) => ids.map(() => 'Belgium') }))
vi.mock('@/hooks/useInboxSegmentDots', () => ({ useInboxSegmentDots: () => h.dots }))
vi.mock('@/hooks/useMyBrand', () => ({ useMyBrand: () => ({ brand: { id: 'b1', name: 'Northline', slug: 'northline', logo_url: null, category: 'other', profile_id: 'u1' } }) }))
vi.mock('@/hooks/useBrandOffers', () => ({ useMyBrandOffers: () => ({ offers: h.offers, isLoading: false }) }))

import CampsPage from '@/pages/CampsPage'
import { MarketplaceEntry } from '@/components/camps/MarketplaceEntry'
import { HeaderBell } from '@/components/nav/HeaderBell'
import { campsChips, fetchCampaignKind, spreadBrands, whyShown } from '@/lib/campsAndBrands'
import { bellPointerDue, campsPageOn, refreshCampsSwitch, setCampsPageForTest } from '@/lib/campsSwitch'
import { isRootPath, tabForPath } from '@/lib/navDrawer'
import { edgeBackAllowed } from '@/lib/edgeBack'

const post = (id: string, brand: string, kind: string | null, over = {}) => ({
  id, brand_id: brand, title: `Post ${id}`, body: 'Body', image_url: null, link_url: '', country_ids: [5], area: null, roles: ['player'], ends_at: null,
  brand_name: `Brand ${brand}`, brand_slug: brand, brand_logo_url: null, brand_category: null, brand_country_id: 5, brand_profile_id: `p-${brand}`, brand_open_to_partners: false,
  member_country_id: 5, everywhere: false, regions: [], perk: null, kind, objective: 'offer', live_at: '2026-12-28T00:00:00Z', ...over,
})
const Where = () => <span data-testid="where">{useLocation().pathname}</span>
const draw = (el = <CampsPage />, at = '/marketplace') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } })}>
    <MemoryRouter initialEntries={[at]}><Where /><Routes><Route path={at} element={el} /><Route path="*" element={null} /></Routes></MemoryRouter>
  </QueryClientProvider>,
)
const role = (r: string, over = {}) => { h.store = { ...h.store, profile: { id: 'u1', role: r, base_country_id: 5, ...over } } }

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); h.rpc.mockClear(); h.track.mockClear(); h.rows = []; h.offers = []; role('player'); setCampsPageForTest(true) })
afterEach(() => setCampsPageForTest(false))

describe('the switch', () => {
  it('off: the menu of today; on: Camps & brands is the fourth root and Activity an inner page', () => {
    expect(tabForPath('/marketplace')).toBe('camps')
    expect(isRootPath('/marketplace')).toBe(true)
    expect(isRootPath('/inbox/activity')).toBe(false)
    expect(tabForPath('/inbox/activity')).toBeNull()
    expect(edgeBackAllowed('/inbox/activity')).toBe(true)
    expect(edgeBackAllowed('/marketplace')).toBe(false)
    setCampsPageForTest(false)
    expect(tabForPath('/marketplace')).toBeNull()
    expect(tabForPath('/inbox/activity')).toBe('activity')
    expect(isRootPath('/inbox/activity')).toBe(true)
  })
  it('a change on the server waits for the next time the app opens', async () => {
    setCampsPageForTest(false)
    await refreshCampsSwitch()
    expect(localStorage.getItem('hockia.campsPage')).toBe('1')
    expect(campsPageOn()).toBe(false)
  })
  it.each([
    ['the app, first visit', true, null, true],
    ['the app, after the server said no', true, '0', false],
    ['the web, first visit', false, null, false],
    ['the web, after the server said yes', false, '1', true],
  ])('%s', async (_n, native, known, on) => {
    vi.resetModules()
    vi.doMock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => native } }))
    if (known !== null) localStorage.setItem('hockia.campsPage', known)
    const fresh = await import('@/lib/campsSwitch')
    expect(fresh.campsPageOn()).toBe(on)
    // The first visit of someone who knew the old menu already points at the bell.
    expect(fresh.bellPointerDue('2026-01-01T00:00:00Z')).toBe(native && known === null)
    expect(fresh.bellPointerDue(new Date().toISOString())).toBe(false)
    vi.doUnmock('@capacitor/core')
  })
  it('the pointer is for accounts from before this version, never for a new one', () => {
    localStorage.setItem('hockia.campsPage.since', String(Date.parse('2027-01-10T00:00:00Z')))
    expect(bellPointerDue('2026-01-01T00:00:00Z')).toBe(true)
    expect(bellPointerDue('2027-01-09T23:59:00Z')).toBe(false)
    expect(bellPointerDue(null)).toBe(false)
  })
})

describe('the bell', () => {
  it('says there is something new, opens Activity and notes the page', () => {
    draw(<HeaderBell />, '/community')
    const bell = screen.getByRole('button', { name: 'Notifications, new' })
    fireEvent.click(bell)
    expect(screen.getByTestId('where').textContent).toBe('/inbox/activity')
    expect(h.track).toHaveBeenCalledWith('bell_open', undefined, undefined, { page: 'community', dot: true })
  })
  it('is not on inner pages, nor with the switch off', () => {
    draw(<HeaderBell />, '/players/x')
    expect(screen.queryByTestId('header-bell')).toBeNull()
    setCampsPageForTest(false)
    draw(<HeaderBell />, '/community')
    expect(screen.queryByTestId('header-bell')).toBeNull()
  })
  it('the pointer closes on any tap and does not return', () => {
    localStorage.setItem('hockia.campsPage.since', String(Date.now()))
    const { unmount } = draw(<HeaderBell />, '/home')
    expect(screen.getByTestId('bell-pointer')).toBeTruthy()
    fireEvent.pointerDown(document.body)
    expect(screen.queryByTestId('bell-pointer')).toBeNull()
    unmount()
    draw(<HeaderBell />, '/home')
    expect(screen.queryByTestId('bell-pointer')).toBeNull()
  })
})

describe('the list', () => {
  it('never shows two in a row of one brand while there is another', () => {
    const order = (l: string[]) => spreadBrands(l.map((b, i) => ({ brand_id: b, i }))).map((x) => x.brand_id).join('')
    expect(order(['a', 'a', 'b', 'c'])).toBe('abac')
    expect(order(['a', 'a', 'a'])).toBe('aaa')
  })
  it('shows a chip only for what there is, and none with one kind', () => {
    expect(campsChips([{ kind: 'camp' }, { kind: 'camp' }])).toEqual([])
    expect(campsChips([{ kind: 'scholarship_advice' }, { kind: null }])).toEqual(['all', 'scholarships', 'brands'])
  })
  it('says why from the real choice, and never "your profile" to someone outside it', () => {
    const o = { brand_name: 'North Hockey', roles: ['player', 'coach'] as ('player' | 'coach')[], everywhere: false, regions: [], area: null }
    expect(whyShown(o, ['Belgium'], false)).toBe('North Hockey chose to show this to players and coaches who live in Belgium. We used the role and the place in your profile. North Hockey does not receive your name or your profile from this.')
    expect(whyShown({ ...o, area: 'Antwerp' }, ['Belgium'], false)).toContain('who live in or near Antwerp')
    expect(whyShown({ ...o, everywhere: true }, [], false)).toContain('in any country. We used the role in your profile.')
    expect(whyShown(o, ['Belgium'], true)).not.toContain('We used')
  })
  it('a kind that cannot be read is unknown, not a brand', async () => {
    h.kind = { data: null, error: { message: 'x' } }
    expect(await fetchCampaignKind('o')).toBeUndefined()
    h.kind = { data: { kind: null }, error: null }
    expect(await fetchCampaignKind('o')).toBeNull()
  })
})

describe('the page', () => {
  it('posts say what they are, a chip narrows them, and the post opens the detail', async () => {
    h.rows = [post('1', 'a', 'camp'), post('2', 'b', 'scholarship_advice'), post('3', 'c', null)]
    draw()
    expect((await screen.findAllByTestId('camp-post-label')).map((e) => e.textContent)).toEqual(['Camp, promoted', 'Scholarship advice, promoted', 'Brand, promoted'])
    fireEvent.click(screen.getByTestId('camps-chip-camps'))
    expect(screen.getAllByTestId('camp-post')).toHaveLength(1)
    expect(screen.queryByTestId('brands-on-hockia')).toBeNull()
    fireEvent.click(screen.getByText('Post 1'))
    expect(screen.getByTestId('where').textContent).toBe('/offers/1')
    expect(h.track).toHaveBeenCalledWith('brand_offer_open', 'brand_offer', '1', { offer_id: '1', surface: 'camps_page' })
  })
  it('hiding a brand takes all its posts away at once, and Undo brings them back', async () => {
    h.rows = [post('1', 'a', 'camp'), post('2', 'b', 'camp'), post('3', 'a', 'camp')]
    draw()
    await screen.findAllByTestId('camp-post')
    fireEvent.click(screen.getAllByTestId('camp-post-more')[0])
    fireEvent.click(await screen.findByText('Hide this brand'))
    expect(screen.getByTestId('where').textContent).toBe('/marketplace')
    await waitFor(() => expect(screen.getAllByTestId('camp-post')).toHaveLength(1))
    expect(h.rpc).toHaveBeenCalledWith('dismiss_brand_offer', { p_offer_id: '1', p_reason: 'hide_brand' })
    await act(async () => { fireEvent.click(screen.getByTestId('camp-post-undo')) })
    expect(screen.getAllByTestId('camp-post')).toHaveLength(3)
    expect(h.rpc).toHaveBeenCalledWith('undo_dismiss_brand_offer', { p_offer_id: '1' })
  })
  it('nothing for this member: says so and shows the brands', async () => {
    draw()
    expect(await screen.findByTestId('camps-empty')).toBeTruthy()
    expect(screen.getByTestId('brands-on-hockia')).toBeTruthy()
    expect(screen.queryByText("You've seen everything for now.")).toBeNull()
  })
  it('a failed read never says "nothing yet"', async () => {
    h.rows = new Error('down')
    draw()
    expect(await screen.findByTestId('camps-error')).toBeTruthy()
    expect(screen.queryByTestId('camps-empty')).toBeNull()
    h.rows = [post('1', 'a', 'camp')]
    fireEvent.click(screen.getByText('Try again'))
    expect(await screen.findByTestId('camp-post')).toBeTruthy()
  })
  it('no country: one row to add it', async () => {
    role('player', { base_country_id: null })
    draw()
    expect(await screen.findByTestId('camps-add-country')).toBeTruthy()
  })
  it('a brand sees its own live campaigns, never the members\' list', async () => {
    role('brand')
    h.offers = [{ ...post('9', 'b1', null), status: 'live' }, { ...post('8', 'b1', null), status: 'draft' }]
    const { unmount } = draw()
    expect(await screen.findAllByTestId('camp-post')).toHaveLength(1)
    expect(screen.queryByTestId('camp-post-more')).toBeNull()
    expect(screen.getByTestId('camps-your-campaigns')).toBeTruthy()
    expect(h.rpc).not.toHaveBeenCalledWith('get_camps_and_brands', undefined)
    unmount()
    h.offers = []
    draw()
    expect(await screen.findByTestId('camps-publish-first')).toBeTruthy()
  })
  it('a visitor, and everyone with the switch off, goes to Community, Brands', () => {
    setCampsPageForTest(false)
    draw(<MarketplaceEntry />)
    expect(screen.getByTestId('where').textContent).toBe('/community/brands')
  })
})
