/**
 * Fault 69 (founder 2026-12-23): the brand's amber card says who is waiting and
 * opens that chat. One person: "{name} is waiting for your reply", its tap opens
 * the conversation. Two or more: "{name} and N more", its tap opens Messages.
 * An answer without the new keys keeps today's words and Messages.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18n from '@/i18n'
import esBrands from '@/locales/es/brands.json'
import esHome from '@/locales/es/home.json'

const navigateMock = vi.fn()
vi.mock('react-router-dom', async (orig) => ({ ...(await orig<typeof import('react-router-dom')>()), useNavigate: () => navigateMock }))
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
const h = vi.hoisted(() => ({ role: 'brand', waiting: { count: 0, oldest_at: null } as Record<string, unknown> }))
vi.mock('@/lib/auth', () => {
  const state = () => ({ profile: { id: 'b1', role: h.role } })
  return { useAuthStore: Object.assign((sel?: (s: unknown) => unknown) => (sel ? sel(state()) : state()), { getState: state }) }
})
vi.mock('@/components/Header', () => ({ default: () => null }))
vi.mock('@/hooks/useCountryNames', () => ({ useCountryNames: () => (ids: number[]) => ids.map(() => 'Argentina') }))
const funnel = { shown: 0, opened: 0, store_visits: 0, code_copies: 0, contacted: 0, not_useful: 0 }
const results = () => ({
  days: 30, totals: funnel, previous: { shown: 0, contacted: 0, store_visits: 0 }, offers: [], by_country: [], by_role: [], by_surface: [], seen_total: 0,
  contacts: [], waiting: h.waiting, market: [], market_total: null, products: [], community: { ambassadors: 0, invites_sent: 0, invites_accepted: 0, new_followers: 0 },
})
vi.mock('@/lib/brandResults', async (orig) => ({ ...(await orig<typeof import('@/lib/brandResults')>()), fetchBrandResults: async () => results() }))

import { BrandHomeSummary } from '@/components/home/BrandHomeSummary'
import { CampaignsAndResults } from '@/components/brands/offers/CampaignsAndResults'
import BrandResultsPage from '@/pages/BrandResultsPage'
import { refreshBrandWaiting, waitingCard, withoutConversation } from '@/lib/brandWaiting'
import { queryClient } from '@/lib/queryClient'
import type { BrandResults } from '@/lib/brandResults'

const THREE_DAYS = new Date(Date.now() - 3 * 86_400_000 - 60_000).toISOString()
const one = { count: 1, oldest_at: THREE_DAYS, conversation_id: 'c-1', name: 'Lucía Fernández' }
const three = { count: 3, oldest_at: THREE_DAYS, conversation_id: 'c-1', name: 'Lucía Fernández' }
const LONG = 'Maximiliano Alejandro Fernández de la Vega y Santamaría'

const wrap = (ui: React.ReactNode, at = '/activity?tab=all') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[at]}>{ui}</MemoryRouter></QueryClientProvider>,
)
const hub = () => wrap(<CampaignsAndResults offers={[]} loading={false} empty={null} onOpen={vi.fn()} onMenu={vi.fn()} onNew={vi.fn()} />, '/dashboard/profile')

const spanish = async () => {
  i18n.addResourceBundle('es', 'home', esHome, true, true)
  i18n.addResourceBundle('es', 'brands', esBrands, true, true)
  await i18n.changeLanguage('es')
}

beforeEach(() => { navigateMock.mockReset(); h.role = 'brand' })
afterEach(async () => { await i18n.changeLanguage('en'); queryClient.clear() })

describe('waitingCard', () => {
  it('one person: the name, nobody else, and that conversation', () => {
    expect(waitingCard(one)).toEqual({ name: 'Lucía Fernández', more: 0, to: '/messages?conversation=c-1' })
  })
  it('two or more: the oldest name, the others counted, and Messages', () => {
    expect(waitingCard(three)).toEqual({ name: 'Lucía Fernández', more: 2, to: '/messages' })
  })
  it('an answer without the new keys, or without one of them, keeps Messages and no name', () => {
    expect(waitingCard({ count: 1, oldest_at: THREE_DAYS })).toEqual({ name: null, more: 0, to: '/messages' })
    expect(waitingCard({ ...one, name: '  ' })).toEqual({ name: null, more: 0, to: '/messages' })
    expect(waitingCard({ ...one, conversation_id: null })).toEqual({ name: null, more: 0, to: '/messages' })
  })
})

describe('the card on Activity', () => {
  it('one person: names them, says when they wrote, and its tap opens that chat with the way back', async () => {
    h.waiting = one
    wrap(<BrandHomeSummary />)
    const card = await screen.findByTestId('brand-waiting-card')
    expect(card).toHaveTextContent('Lucía Fernández is waiting for your reply')
    expect(card).toHaveTextContent('Wrote 3 days ago')
    expect(card).toHaveTextContent('Reply')
    fireEvent.click(card)
    expect(navigateMock).toHaveBeenCalledWith('/messages?conversation=c-1', { state: { returnTo: '/activity?tab=all' } })
  })
  it('two or more: the oldest name and the rest, the oldest line, and its tap opens Messages', async () => {
    h.waiting = three
    wrap(<BrandHomeSummary />)
    const card = await screen.findByTestId('brand-waiting-card')
    expect(card).toHaveTextContent('Lucía Fernández and 2 more are waiting for your reply')
    expect(card).toHaveTextContent('The oldest wrote 3 days ago')
    fireEvent.click(card)
    expect(navigateMock).toHaveBeenCalledWith('/messages', { state: { returnTo: '/activity?tab=all' } })
  })
  it('an older server (no name, no conversation): the words and the tap of before', async () => {
    h.waiting = { count: 2, oldest_at: THREE_DAYS }
    wrap(<BrandHomeSummary />)
    const card = await screen.findByTestId('brand-waiting-card')
    expect(card).toHaveTextContent('2 people are waiting for your reply')
    expect(card).toHaveTextContent('The oldest wrote 3 days ago')
    fireEvent.click(card)
    expect(navigateMock).toHaveBeenCalledWith('/messages', expect.anything())
  })
  it('a long name is shown whole and may wrap', async () => {
    h.waiting = { ...one, name: LONG }
    wrap(<BrandHomeSummary />)
    const title = await screen.findByText(`${LONG} is waiting for your reply`)
    expect(title.className).toContain('break-words')
    expect(title.className).not.toMatch(/truncate|line-clamp/)
  })
  it('nobody waiting: no card', async () => {
    h.waiting = { count: 0, oldest_at: null, conversation_id: null, name: null }
    wrap(<BrandHomeSummary />)
    await screen.findByTestId('brand-home-summary')
    expect(screen.queryByTestId('brand-waiting-card')).toBeNull()
  })
  it('in Spanish', async () => {
    await spanish()
    h.waiting = one
    const first = wrap(<BrandHomeSummary />)
    const card = await screen.findByTestId('brand-waiting-card')
    expect(card).toHaveTextContent('Lucía Fernández espera tu respuesta')
    expect(card).toHaveTextContent('Escribió hace 3 días')
    first.unmount()
    h.waiting = three
    wrap(<BrandHomeSummary />)
    expect(await screen.findByTestId('brand-waiting-card')).toHaveTextContent('Lucía Fernández y 2 más esperan tu respuesta')
  })
})

describe('the row in Campaigns and results', () => {
  it('one person: the name, and Reply opens that chat', async () => {
    h.waiting = one
    hub()
    const row = await screen.findByTestId('campaigns-hub-waiting')
    expect(row).toHaveTextContent('Lucía Fernández is waiting for your reply')
    fireEvent.click(screen.getByRole('button', { name: 'Reply' }))
    expect(navigateMock).toHaveBeenCalledWith('/messages?conversation=c-1', { state: { returnTo: '/dashboard/profile' } })
  })
  it('two or more: the name and the rest, and Reply opens Messages', async () => {
    h.waiting = three
    hub()
    expect(await screen.findByTestId('campaigns-hub-waiting')).toHaveTextContent('Lucía Fernández and 2 more are waiting for your reply')
    fireEvent.click(screen.getByRole('button', { name: 'Reply' }))
    expect(navigateMock).toHaveBeenCalledWith('/messages', expect.anything())
  })
  it('an older server keeps the count', async () => {
    h.waiting = { count: 3, oldest_at: THREE_DAYS }
    hub()
    expect(await screen.findByTestId('campaigns-hub-waiting')).toHaveTextContent('3 people are waiting for your reply')
  })
  it('in Spanish', async () => {
    await spanish()
    h.waiting = three
    hub()
    expect(await screen.findByTestId('campaigns-hub-waiting')).toHaveTextContent('Lucía Fernández y 2 más esperan tu respuesta')
  })
})

describe('the card on the Results screen', () => {
  it('one person: names them, and Reply opens that chat with the way back', async () => {
    h.waiting = one
    wrap(<BrandResultsPage />, '/dashboard/results')
    const card = await screen.findByTestId('results-waiting')
    expect(card).toHaveTextContent('Lucía Fernández is waiting for your reply')
    expect(card).toHaveTextContent('Wrote 3 days ago')
    fireEvent.click(within(card).getByRole('button', { name: 'Reply' }))
    expect(navigateMock).toHaveBeenCalledWith('/messages?conversation=c-1', { state: { returnTo: '/dashboard/results' } })
  })
  it('two or more: the name and the rest, and Reply opens Messages; an older server keeps the count', async () => {
    h.waiting = three
    const first = wrap(<BrandResultsPage />, '/dashboard/results')
    const card = await screen.findByTestId('results-waiting')
    expect(card).toHaveTextContent('Lucía Fernández and 2 more are waiting for your reply')
    expect(card).toHaveTextContent('The oldest wrote 3 days ago')
    fireEvent.click(within(card).getByRole('button', { name: 'Reply' }))
    expect(navigateMock).toHaveBeenCalledWith('/messages', { state: { returnTo: '/dashboard/results' } })
    first.unmount()
    h.waiting = { count: 2, oldest_at: THREE_DAYS }
    wrap(<BrandResultsPage />, '/dashboard/results')
    expect(await screen.findByTestId('results-waiting')).toHaveTextContent('2 people are waiting')
  })
})

describe('after reading a chat', () => {
  const kept = (waiting: BrandResults['waiting']) => { queryClient.setQueryData(['brand-results', 30], { ...results(), waiting }) }
  const now = () => queryClient.getQueryData<BrandResults>(['brand-results', 30])!.waiting

  it('the one that was waiting leaves what is kept at once, before the next read', () => {
    kept(one)
    refreshBrandWaiting('c-1')
    expect(now()).toEqual({ count: 0, oldest_at: null, conversation_id: null, name: null })
  })
  it('with others still waiting: one fewer, and no name until the next read', () => {
    expect(withoutConversation(three, 'c-1')).toEqual({ count: 2, oldest_at: THREE_DAYS, conversation_id: null, name: null })
  })
  it('reading another conversation leaves the card as it was', () => {
    kept(one)
    refreshBrandWaiting('c-other')
    expect(now()).toEqual(one)
  })
  it('does nothing for a member who is not a brand', () => {
    h.role = 'player'
    kept(one)
    const spy = vi.spyOn(queryClient, 'refetchQueries')
    refreshBrandWaiting('c-1')
    expect(now()).toEqual(one)
    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
  })
})
