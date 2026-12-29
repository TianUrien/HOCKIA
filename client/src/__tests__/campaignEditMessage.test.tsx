/**
 * What the brand is told after editing a campaign that already runs (iPhone
 * review 2026-12-21, fault 49). Every submit used to say "Your campaign is
 * live.", also for a paused campaign, which the server keeps paused.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/trackDbEvent', () => ({ trackDbEvent: vi.fn() }))
vi.mock('@/components/Header', () => ({ default: () => null }))
vi.mock('@/components/hockiaAi/HockiaAiButton', () => ({ HockiaAiButton: () => null }))
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => h.phone }))
vi.mock('@/hooks/useCountryNames', () => ({ useCountryNames: () => () => [] }))
vi.mock('@/hooks/useCountries', () => ({ useCountries: () => ({ countries: [], loading: false, error: null, getCountryById: () => undefined, getCountryByCode: () => undefined, isEuCountry: () => false }) }))
vi.mock('@/hooks/useMyBrand', () => ({ useMyBrand: () => ({ brand: { name: 'Northline', open_to_partners: false }, isLoading: false }) }))
vi.mock('@/lib/auth', () => ({ useAuthStore: () => ({ user: { id: 'u1' }, profile: { role: 'brand' } }) }))
vi.mock('@/lib/marketplace', async (orig) => ({ ...(await orig<typeof import('@/lib/marketplace')>()), fetchMyItemNeeds: () => h.needsFail ? Promise.reject(new Error('down')) : h.needsRead.then(() => new Map([['d1', 'gear'], ['l1', 'gear'], ['p1', 'gear']])) , setOfferNeed: () => Promise.resolve() }))
vi.mock('@/lib/campsAndBrands', async (orig) => ({ ...(await orig<typeof import('@/lib/campsAndBrands')>()), fetchMyCampaignKinds: () => Promise.resolve(new Map([['d1', 'camp'], ['l1', 'camp'], ['p1', 'camp']])), setCampaignKind: () => Promise.resolve() }))
vi.mock('@/lib/campaignSteps', async (orig) => ({ ...(await orig<typeof import('@/lib/campaignSteps')>()), inferCampaignNeed: () => Promise.resolve({ need: 'gear' }) }))

const soon = new Date(Date.now() + 5 * 86_400_000).toISOString()
const ago = new Date(Date.now() - 5 * 86_400_000).toISOString()
const row = (id: string, status: string) => ({
  id, status, title: 'Kit', body: 'Body', image_url: 'https://cdn.example.com/k.jpg', link_url: 'https://shop.example.com', country_ids: [], area: null, roles: ['player'],
  starts_at: status === 'draft' ? null : ago, ends_at: status === 'draft' ? null : soon, everywhere: true, regions: [], objective: 'offer', perk: null, promo_code: null,
  pending: null, pending_status: null, review_note: null, submitted_at: null, live_at: status === 'draft' ? null : ago, ended_at: null,
  created_at: ago, updated_at: ago, shown: 0, opened: 0, contacted: 0, not_useful: 0, store_visits: 0,
})
const h = vi.hoisted(() => ({ save: vi.fn(), needsRead: Promise.resolve() as Promise<void>, needsFail: false, phone: true }))
vi.mock('@/hooks/useBrandOffers', () => ({
  useMyBrandOffers: () => ({
    isLoading: false, isFetching: false, refetch: vi.fn(() => Promise.resolve()),
    offers: [row('d1', 'draft'), row('l1', 'live'), row('p1', 'paused')],
    save: { mutateAsync: h.save }, setState: { mutateAsync: vi.fn() }, duplicate: { mutateAsync: vi.fn() },
  }),
}))

import es from '@/locales/es/brands.json'
import en from '@/locales/en/brands.json'
import BrandOffersPage from '@/pages/BrandOffersPage'
import { OfferEditor } from '@/components/brands/offers/OfferEditor'
import { campaignSubmitCopy, offerShownFields, type BrandOffer } from '@/lib/brandOffers'
import { useToastStore } from '@/lib/toast'

const open = (id: string) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[`/dashboard/offers/${id}/edit`]}>
      <Routes>
        <Route path="/dashboard/offers" element={<div data-testid="list" />} />
        <Route path="/dashboard/offers/:offerId/edit" element={<BrandOffersPage mode="edit" />} />
      </Routes>
    </MemoryRouter>
  </QueryClientProvider>,
)
const lastToast = () => useToastStore.getState().toasts.at(-1)?.message
// The editor works out the campaign's need just after it opens, and publishing
// is refused until it has one. On a slow machine a click can land first, so the
// tests wait for the need line as a person would (CI run of 2026-12-21).
const sendButton = async () => {
  const send = await screen.findByTestId('offer-send')
  await waitFor(() => expect(screen.getByTestId('campaign-need').textContent).toContain('Gear'))
  return send
}

beforeEach(() => { cleanup(); window.scrollTo = vi.fn(); h.save.mockReset().mockImplementation(({ id }: { id: string }) => Promise.resolve(id)); useToastStore.getState().clearToasts() })

describe('the words by the status the campaign has when it opens', () => {
  it('new, draft and taken down publish; live publishes changes; paused saves them', () => {
    for (const status of [null, undefined, 'draft', 'in_review', 'not_approved'] as const) {
      expect(campaignSubmitCopy(status)).toMatchObject({ button: 'Publish', toast: 'Your campaign is live.', noteDesktop: null })
    }
    expect(campaignSubmitCopy('live')).toEqual({ button: 'Publish changes', notePhone: 'Members see the changes right away.', noteDesktop: 'Changes go live right away.', toast: 'Changes published' })
    expect(campaignSubmitCopy('paused')).toEqual({ button: 'Save changes', notePhone: 'Members see the changes when you resume it.', noteDesktop: 'Members see the changes when you resume it.', toast: 'Changes saved. Still paused.' })
  })

  // The Spanish catalog loads on demand in the app, so the test reads the file.
  it('in Spanish, with the same verb the menu uses for Resume', () => {
    expect(es.offersPage.toasts).toMatchObject({ changesPublished: 'Cambios publicados', changesSavedPaused: 'Cambios guardados. Sigue en pausa.' })
    expect(es.offerEditor).toMatchObject({ saveChanges: 'Guardar cambios', noteChangesPaused: 'La comunidad verá los cambios cuando la reanudes.' })
    expect(es.offersPage.actions.resume).toBe('Reanudar')
  })
})

describe('phone editor and the message after it', () => {
  it('a draft that goes live: "Your campaign is live."', async () => {
    open('d1')
    const send = await sendButton()
    expect(send.textContent).toBe('Publish')
    // The rules come before the button, for a new campaign and for an edit.
    expect(screen.getByTestId('campaign-rules').textContent).toBe(en.offerEditor.rules)
    expect(screen.getByTestId('campaign-rules').compareDocumentPosition(send) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.click(screen.getByTestId('campaign-runs-7'))
    fireEvent.click(send)
    await waitFor(() => expect(lastToast()).toBe('Your campaign is live.'))
  })

  it('a live campaign: "Publish changes", then "Changes published"', async () => {
    open('l1')
    const send = await sendButton()
    expect(send.textContent).toBe('Publish changes')
    expect(send.parentElement?.textContent).toContain('Members see the changes right away.')
    expect(screen.getByTestId('campaign-rules').textContent).toBe(en.offerEditor.rules)
    fireEvent.click(send)
    await waitFor(() => expect(lastToast()).toBe('Changes published'))
    expect(h.save).toHaveBeenCalledWith(expect.objectContaining({ id: 'l1', submit: true }))
  })

  it('a paused campaign: "Save changes", the resume note, then "Changes saved. Still paused."', async () => {
    open('p1')
    const send = await sendButton()
    expect(send.textContent).toBe('Save changes')
    expect(send.parentElement?.textContent).toContain('Members see the changes when you resume it.')
    expect(send.parentElement?.textContent).not.toContain('right away')
    fireEvent.click(send)
    await waitFor(() => expect(lastToast()).toBe('Changes saved. Still paused.'))
    expect(h.save).toHaveBeenCalledWith(expect.objectContaining({ id: 'p1', submit: true }))
  })

  it('a save that fails says so, not that the changes were saved', async () => {
    h.save.mockReset().mockRejectedValue(new Error('offline'))
    open('p1')
    fireEvent.click(await sendButton())
    await waitFor(() => expect(useToastStore.getState().toasts.at(-1)?.type).toBe('error'))
    expect(lastToast()).not.toContain('saved')
  })

  it('the section the brand chose is never replaced by the kind\'s when it is slow to read', async () => {
    let read = () => {}
    h.needsRead = new Promise<void>((r) => { read = r })
    try {
      open('p1')
      await new Promise((r) => setTimeout(r, 60))
      expect(screen.queryByTestId('campaign-need')).toBeNull()
      read()
      expect((await screen.findByTestId('campaign-need')).textContent).toContain('Gear')
    } finally { h.needsRead = Promise.resolve() }
  })

  for (const [where, phone] of [['phone', true], ['computer', false]] as const) {
    it(`${where}: a section that could not be read never opens the editor; Try again does`, async () => {
      h.needsFail = true; h.phone = phone
      try {
        open('p1')
        const box = await screen.findByTestId('offer-editor-unread', undefined, { timeout: 5000 })
        expect(box.textContent).toContain('We could not load this campaign')
        expect(screen.queryByTestId('offer-send')).toBeNull()
        expect(screen.queryByTestId('campaign-need')).toBeNull()
        h.needsFail = false
        fireEvent.click(within(box).getByText('Try again'))
        expect(await screen.findByTestId('offer-send', undefined, { timeout: 5000 })).toBeInTheDocument()
        expect(screen.queryByTestId('offer-editor-unread')).toBeNull()
        expect(h.save).not.toHaveBeenCalled()
      } finally { h.needsFail = false; h.phone = true }
    })
  }
})

describe('the Edit line in the actions of a campaign', () => {
  const list = () => render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/dashboard/offers']}>
        <Routes><Route path="/dashboard/offers" element={<BrandOffersPage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  const hintFor = async (status: string) => {
    list()
    const rows = await screen.findAllByTestId('campaigns-hub-row')
    const row = rows.find((r) => r.textContent?.toLowerCase().includes(status))
    fireEvent.click(row!.querySelector('[data-testid="campaigns-hub-row-menu"]')!)
    return (await screen.findByTestId('offer-actions')).textContent
  }

  it('live: members see the changes right away', async () => {
    expect(await hintFor('live')).toContain('Members see your changes right away.')
  })

  // Fault 54: the way out of the End sheet names the state the campaign stays in.
  const keepLabel = async (status: string) => {
    list()
    const rows = await screen.findAllByTestId('campaigns-hub-row')
    const row = rows.find((r) => r.textContent?.toLowerCase().includes(status))
    fireEvent.click(row!.querySelector('[data-testid="campaigns-hub-row-menu"]')!)
    fireEvent.click(await screen.findByTestId('offer-action-end'))
    return (await screen.findByTestId('offer-confirm-no')).textContent
  }

  it('ending a live campaign offers "Keep it live"', async () => {
    expect(await keepLabel('live')).toBe('Keep it live')
  })

  it('ending a paused campaign offers "Keep it paused" ("Mantenerla en pausa")', async () => {
    expect(await keepLabel('paused')).toBe('Keep it paused')
    expect(es.offersPage.confirm.endNoPaused).toBe('Mantenerla en pausa')
  })

  it('paused: they see them when the brand resumes it', async () => {
    const text = await hintFor('paused')
    expect(text).toContain('Members see your changes when you resume it.')
    // Resume keeps its own "right away"; only the Edit line was wrong.
    expect(text).not.toContain('your changes right away')
  })
})

describe('desktop editor', () => {
  const desk = (status: 'live' | 'paused') => {
    const offer = row('o1', status) as unknown as BrandOffer
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <OfferEditor offer={offer} initial={offerShownFields(offer)} brandName="Northline" userId="u1" saving={null} kind={{ status: 'ok', value: 'brand' }} onKindChange={() => undefined} onSave={vi.fn()} need={null} onNeedChange={() => undefined} onCancel={() => undefined} layout="desktop" />
      </QueryClientProvider>,
    )
    return screen.getByTestId('offer-send')
  }

  it('paused: "Save changes" and the resume note; no draft button', () => {
    const send = desk('paused')
    expect(send.textContent).toBe('Save changes')
    expect(send.parentElement?.textContent).toContain('Members see the changes when you resume it.')
    expect(screen.queryByRole('button', { name: 'Save draft' })).toBeNull()
  })

  it('live: unchanged', () => {
    const send = desk('live')
    expect(send.textContent).toBe('Publish changes')
    expect(send.parentElement?.textContent).toContain('Changes go live right away.')
    expect(send.parentElement?.textContent).toContain(en.offerEditor.rules)
  })
})
