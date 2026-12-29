import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const h = vi.hoisted(() => ({ calls: [] as string[], needs: [] as string[], failKind: false }))
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/components/Header', () => ({ default: () => null }))
vi.mock('@/components/hockiaAi/HockiaAiButton', () => ({ HockiaAiButton: () => null }))
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => false }))
vi.mock('@/hooks/useCountryNames', () => ({ useCountryNames: () => () => [] }))
vi.mock('@/hooks/useMyBrand', () => ({ useMyBrand: () => ({ brand: { name: 'Northline', open_to_partners: false }, isLoading: false }) }))
vi.mock('@/lib/auth', () => ({ useAuthStore: () => ({ user: { id: 'u1' }, profile: { role: 'brand' } }) }))
vi.mock('@/lib/marketplace', async (orig) => ({ ...(await orig<typeof import('@/lib/marketplace')>()), fetchMyItemNeeds: () => Promise.resolve(new Map()), setOfferNeed: (id: string, need: string) => { h.needs.push(`${id} ${need}`); return Promise.resolve() } }))
vi.mock('@/lib/campsAndBrands', async (orig) => ({
  ...(await orig<typeof import('@/lib/campsAndBrands')>()),
  fetchMyCampaignKinds: () => Promise.resolve(new Map()),
  setCampaignKind: (id: string, kind: string | null) => { h.calls.push(`kind ${id} ${kind}`); return h.failKind ? Promise.reject(new Error('down')) : Promise.resolve() },
}))
vi.mock('@/hooks/useBrandOffers', () => ({
  useMyBrandOffers: () => ({
    isLoading: false, isFetching: false, refetch: vi.fn(), offers: [],
    save: { mutateAsync: (v: { id: string | null; submit: boolean }) => { h.calls.push(`${v.submit ? 'publish' : 'draft'} ${v.id ?? 'new'}`); return Promise.resolve(v.id ?? 'n1') } },
    setState: { mutateAsync: vi.fn() }, duplicate: { mutateAsync: vi.fn() },
  }),
}))
vi.mock('@/components/brands/offers/OfferEditor', () => ({
  OfferEditor: ({ kind, need, onNeedChange, onKindChange, onSave }: { need: string | null; onNeedChange: (n: string) => void; kind: { status: string; value?: string }; onKindChange: (k: string) => void; onSave: (f: object, submit: boolean) => void }) => (
    <div>
      <span data-testid="kind">{`${kind.status} ${kind.value}`}</span>
      <span data-testid="need">{String(need)}</span>
      <button onClick={() => onNeedChange('gear')}>gear</button>
      <button onClick={() => onKindChange('scholarship')}>scholarship</button>
      <button onClick={() => onKindChange('camp')}>camp</button>
      <button onClick={() => onKindChange('brand')}>brand</button>
      <button onClick={() => onSave({}, true)}>publish</button>
    </div>
  ),
}))

import { KindPicker } from '@/components/camps/KindPicker'
import { kindProblem, promotedLabel } from '@/lib/campsAndBrands'
import BrandOffersPage from '@/pages/BrandOffersPage'

/** A camp must never be live without its label and safety line (design 2026-12-29). */
describe('publishing a camp: what it is goes first', () => {
  beforeEach(() => { h.calls = []; h.needs = []; h.failKind = false })
  const draw = async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/dashboard/offers/new']}><Routes><Route path="/dashboard/offers/new" element={<BrandOffersPage mode="new" />} /><Route path="*" element={null} /></Routes></MemoryRouter>
      </QueryClientProvider>,
    )
    await waitFor(() => expect(screen.getByTestId('kind').textContent).toBe('ok undefined'))
  }
  it('saves a draft, then the kind, then publishes', async () => {
    await draw()
    fireEvent.click(screen.getByText('camp'))
    fireEvent.click(screen.getByText('publish'))
    await waitFor(() => expect(h.calls).toEqual(['draft new', 'kind n1 camp', 'publish n1']))
  })
  it('on a computer the section follows the kind, and the choice of the brand wins', async () => {
    await draw()
    const need = () => screen.getByTestId('need').textContent
    expect(need()).toBe('null')
    fireEvent.click(screen.getByText('scholarship'))
    expect(need()).toBe('moving_abroad')
    fireEvent.click(screen.getByText('camp'))
    expect(need()).toBe('training_recovery')
    fireEvent.click(screen.getByText('publish'))
    await waitFor(() => expect(h.needs).toEqual(['n1 training_recovery']))
  })
  it('on a computer the choice of the brand wins over the kind', async () => {
    await draw()
    fireEvent.click(screen.getByText('gear'))
    fireEvent.click(screen.getByText('camp'))
    expect(screen.getByTestId('need').textContent).toBe('gear')
    fireEvent.click(screen.getByText('publish'))
    await waitFor(() => expect(h.needs).toEqual(['n1 gear']))
  })
  it('publishes nothing when the kind cannot be saved, and the next try goes on with the same draft', async () => {
    h.failKind = true
    await draw()
    fireEvent.click(screen.getByText('camp'))
    fireEvent.click(screen.getByText('publish'))
    await waitFor(() => expect(h.calls).toEqual(['draft new', 'kind n1 camp']))
    h.failKind = false
    fireEvent.click(screen.getByText('publish'))
    await waitFor(() => expect(h.calls.slice(2)).toEqual(['draft n1', 'kind n1 camp', 'publish n1']))
  })
  it('publishes nothing until the brand says what it promotes', async () => {
    await draw()
    fireEvent.click(screen.getByText('publish'))
    await Promise.resolve()
    expect(h.calls).toEqual([])
  })
  it('a brand campaign goes out in one step, as before', async () => {
    await draw()
    fireEvent.click(screen.getByText('brand'))
    fireEvent.click(screen.getByText('publish'))
    await waitFor(() => expect(h.calls).toEqual(['publish new']))
  })
})

describe('what stops publishing', () => {
  it('no answer, or a saved kind that could not be read', () => {
    expect(kindProblem({ status: 'ok' })).toBe('Choose what you are promoting')
    expect(kindProblem({ status: 'failed' })).toContain('could not read')
    expect(kindProblem({ status: 'loading' })).toBeTruthy()
    expect(kindProblem({ status: 'ok', value: 'brand' })).toBeNull()
  })
  it('an unread kind says only "Promoted", never "Brand"', () => {
    expect(promotedLabel(undefined)).toBe('Promoted')
    expect(promotedLabel(null)).toBe('Brand, promoted')
  })
  it('a saved campaign whose kind could not be read offers to read it again', () => {
    const retry = vi.fn()
    render(<KindPicker kind={{ status: 'failed', retry }} onChange={vi.fn()} />)
    expect(screen.queryByTestId('campaign-kind-camp')).toBeNull()
    fireEvent.click(screen.getByText('Try again'))
    expect(retry).toHaveBeenCalled()
  })
})
