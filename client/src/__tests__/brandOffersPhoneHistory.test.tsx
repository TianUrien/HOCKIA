import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { BrowserRouter, Route, Routes, useNavigate } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/components/Header', () => ({ default: () => null }))
vi.mock('@/components/hockiaAi/HockiaAiButton', () => ({ HockiaAiButton: () => null }))
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => true }))
vi.mock('@/hooks/useCountryNames', () => ({ useCountryNames: () => () => [] }))
vi.mock('@/hooks/useMyBrand', () => ({ useMyBrand: () => ({ brand: { name: 'Northline', open_to_partners: false }, isLoading: false }) }))
vi.mock('@/lib/auth', () => ({ useAuthStore: () => ({ user: { id: 'u1' }, profile: { role: 'brand' } }) }))
vi.mock('@/lib/marketplace', async (orig) => ({ ...(await orig<typeof import('@/lib/marketplace')>()), fetchMyItemNeeds: () => Promise.resolve(new Map()) }))
const row = (id: string, title: string) => ({ id, status: 'draft', title, body: 'Body', image_url: null, link_url: null, country_ids: [], area: null, roles: ['player'], starts_at: null, ends_at: null, everywhere: true, regions: [], objective: null, perk: null, code: null, need: null })
vi.mock('@/hooks/useBrandOffers', () => ({
  useMyBrandOffers: () => ({
    isLoading: false, isFetching: false, refetch: vi.fn(() => Promise.resolve()),
    offers: [row('o1', 'Kit'), row('o2', 'Sticks'), row('o3', 'Gloves')],
    save: { mutateAsync: vi.fn() }, setState: { mutateAsync: vi.fn() }, duplicate: { mutateAsync: vi.fn() },
  }),
}))
// The editor is covered in campaignStepsScreen.test.tsx; here only how the page leaves it.
vi.mock('@/components/brands/offers/CampaignSteps', () => ({
  CampaignSteps: ({ offer, onCancel }: { offer: { id: string } | null; onCancel: () => void }) => (
    <button type="button" data-testid="editor-close" data-offer={offer?.id ?? 'new'} onClick={onCancel}>Close</button>
  ),
}))

import BrandOffersPage from '@/pages/BrandOffersPage'

const idx = () => (window.history.state as { idx?: number } | null)?.idx ?? null
const path = () => window.location.pathname

function Profile() {
  const navigate = useNavigate()
  return (
    <div data-testid="profile">
      <button type="button" onClick={() => navigate('/dashboard/offers')}>Campaigns</button>
      <button type="button" onClick={() => navigate('/dashboard/offers/o2/edit')}>Edit from a link</button>
      <button type="button" onClick={() => navigate('/dashboard/offers/new')}>New from elsewhere</button>
    </div>
  )
}
const start = () => {
  window.history.replaceState(null, '', '/dashboard/profile')
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BrowserRouter>
        <Routes>
          <Route path="/dashboard/profile" element={<Profile />} />
          <Route path="/dashboard/offers" element={<BrandOffersPage />} />
          <Route path="/dashboard/offers/new" element={<BrandOffersPage mode="new" />} />
          <Route path="/dashboard/offers/:offerId/edit" element={<BrandOffersPage mode="edit" />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>,
  )
}
const openRow = async (n: number) => {
  const rows = await screen.findAllByTestId('campaigns-hub-row')
  fireEvent.click(rows[n].querySelector('button') ?? rows[n])
  return screen.findByTestId('editor-close')
}

/**
 * On a phone, closing the editor used to put a second copy of the campaigns
 * list in the editor's place: three campaigns opened meant four taps on Back
 * to reach the profile (iPhone review, 2026-12-20, fault 42).
 */
describe('campaigns list on a phone: the editor closes back onto the list it came from', () => {
  beforeEach(() => { cleanup() })

  it('opening and closing three campaigns leaves one list entry, and one Back reaches the profile', async () => {
    start()
    const profileAt = idx()
    fireEvent.click(screen.getByText('Campaigns'))
    await screen.findAllByTestId('campaigns-hub-row')
    const listAt = idx()
    expect(listAt).toBe((profileAt ?? 0) + 1)

    for (const n of [0, 1, 2]) {
      const close = await openRow(n)
      expect(idx()).toBe((listAt ?? 0) + 1)
      fireEvent.click(close)
      await waitFor(() => expect(path()).toBe('/dashboard/offers'))
      await waitFor(() => expect(idx()).toBe(listAt))
    }

    window.history.back()
    expect(await screen.findByTestId('profile')).toBeTruthy()
    expect(idx()).toBe(profileAt)
  })

  it('an editor opened by a link, with no list behind it, is replaced by the list', async () => {
    start()
    const profileAt = idx()
    fireEvent.click(screen.getByText('Edit from a link'))
    fireEvent.click(await screen.findByTestId('editor-close'))
    await screen.findAllByTestId('campaigns-hub-row')
    expect(path()).toBe('/dashboard/offers')
    // The list took the editor's place: Back goes to the profile, not into the editor again.
    expect(idx()).toBe((profileAt ?? 0) + 1)
  })

  it('a list seen earlier does not pull a later editor back to the wrong screen', async () => {
    start()
    const profileAt = idx()
    fireEvent.click(screen.getByText('Campaigns'))
    await screen.findAllByTestId('campaigns-hub-row')
    window.history.back()
    await screen.findByTestId('profile')
    // The editor now sits where the list sat, opened from the profile.
    fireEvent.click(screen.getByText('New from elsewhere'))
    fireEvent.click(await screen.findByTestId('editor-close'))
    await screen.findAllByTestId('campaigns-hub-row')
    expect(path()).toBe('/dashboard/offers')
    expect(idx()).toBe((profileAt ?? 0) + 1)
  })
})
