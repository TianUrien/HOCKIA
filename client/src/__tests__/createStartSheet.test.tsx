import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const navigateMock = vi.fn()
vi.mock('react-router-dom', async (orig) => ({ ...(await orig<typeof import('react-router-dom')>()), useNavigate: () => navigateMock }))

const invoke = vi.fn()
const closedRoles: unknown[] = []
vi.mock('@/lib/supabase', () => {
  const chain: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'order']) chain[m] = () => chain
  chain.limit = () => Promise.resolve({ data: closedRoles, error: null })
  return { supabase: { from: () => chain, functions: { invoke: (...a: unknown[]) => invoke(...a) } } }
})
const draftCampaign = vi.fn()
vi.mock('@/lib/campaignDraft', async (orig) => ({ ...(await orig<typeof import('@/lib/campaignDraft')>()), draftCampaign: (s: string) => draftCampaign(s) }))
const duplicateOffer = vi.fn()
const offers: unknown[] = []
vi.mock('@/lib/brandOffers', async (orig) => ({
  ...(await orig<typeof import('@/lib/brandOffers')>()),
  duplicateOffer: (id: string) => duplicateOffer(id),
  fetchMyOffers: () => Promise.resolve(offers),
}))
vi.mock('@/lib/trackDbEvent', () => ({ trackDbEvent: vi.fn() }))
vi.mock('@/lib/auth', () => ({ useAuthStore: (sel: (s: unknown) => unknown) => sel({ profile: { id: 'club-1', role: 'club' }, user: { id: 'club-1' } }) }))

import { CreateStartSheet } from '@/components/create/CreateStartSheet'
import { goOrStartCreate, lastEnded, startCreate, useCreateStart } from '@/components/create/createStartStore'
import { useHockiaAiSheet } from '@/components/hockiaAi/hockiaAiSheetStore'
import { keptDraft } from '@/lib/campaignDraft'

function renderSheet(kind: 'opportunity' | 'campaign', onClose = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><MemoryRouter><CreateStartSheet kind={kind} onClose={onClose} /></MemoryRouter></QueryClientProvider>)
  return onClose
}
const type = (v: string) => fireEvent.change(screen.getByTestId('create-start-text'), { target: { value: v } })

beforeEach(() => {
  navigateMock.mockReset(); invoke.mockReset(); draftCampaign.mockReset(); duplicateOffer.mockReset()
  closedRoles.length = 0; offers.length = 0
  useCreateStart.getState().close()
})

describe('Create start sheet: one sheet on every create entry', () => {
  it('opportunity: title, Tell Hockia AI, Start from scratch; no "Post a role"', () => {
    renderSheet('opportunity')
    expect(screen.getByRole('heading', { name: 'Post an opportunity' })).toBeTruthy()
    expect(screen.getByText('Tell Hockia AI')).toBeTruthy()
    expect(screen.getByText('Say it in your own words. I fill it in, you check it.')).toBeTruthy()
    expect(screen.getByTestId('create-start-fill').textContent).toBe('Fill it in for me')
    expect(screen.getByTestId('create-start-scratch').textContent).toContain('The three steps, empty')
    expect(screen.queryByText(/Post a role/)).toBeNull()
  })

  it('a draft opens the check screen with the words; nothing is posted here', async () => {
    const draft = { type: 'player', title: 'Left back', description: 'x' }
    invoke.mockResolvedValue({ data: { draft }, error: null })
    const onClose = renderSheet('opportunity')
    type('Left back for our men’s 1st team')
    fireEvent.click(screen.getByTestId('create-start-fill'))
    await waitFor(() => expect(navigateMock).toHaveBeenCalled())
    expect(invoke).toHaveBeenCalledWith('role-description-draft', { body: expect.objectContaining({ mode: 'from_text', text: 'Left back for our men’s 1st team' }) })
    expect(navigateMock).toHaveBeenCalledWith('/dashboard/opportunities/new', { state: { ai: { draft, text: 'Left back for our men’s 1st team' } } })
    expect(onClose).toHaveBeenCalled()
  })

  it('could not fill: words kept, Try again, scratch carries the words to About the opportunity', async () => {
    invoke.mockResolvedValue({ data: { draft: null, reason: 'unavailable' }, error: null })
    renderSheet('opportunity')
    type('Goalkeeper for next season')
    fireEvent.click(screen.getByTestId('create-start-fill'))
    await screen.findByText('I could not fill this in right now.')
    expect((screen.getByTestId('create-start-text') as HTMLTextAreaElement).value).toBe('Goalkeeper for next season')
    expect(screen.getByTestId('create-start-fill').textContent).toBe('Try again')
    expect(screen.getByTestId('create-start-failed-note').textContent).toContain('About the opportunity')
    fireEvent.click(screen.getByTestId('create-start-scratch'))
    expect(navigateMock).toHaveBeenCalledWith('/dashboard/opportunities/new', { state: { scratchText: 'Goalkeeper for next season' } })
  })

  it('a long text is kept whole up to the description’s own limit, and the limit is said', async () => {
    invoke.mockResolvedValue({ data: { draft: null, reason: 'unavailable' }, error: null })
    renderSheet('opportunity')
    type('a'.repeat(900))
    expect(screen.queryByTestId('create-start-count')).toBeNull()
    type('a'.repeat(1700))
    expect(screen.getByTestId('create-start-count').textContent).toBe('1,700/2,000')
    type('a'.repeat(2100))
    expect((screen.getByTestId('create-start-text') as HTMLTextAreaElement).value).toHaveLength(2000)
    expect(screen.getByTestId('create-start-max').textContent).toContain('2,000')
    fireEvent.click(screen.getByTestId('create-start-fill'))
    await screen.findByText('I could not fill this in right now.')
    fireEvent.click(screen.getByTestId('create-start-scratch'))
    expect(navigateMock.mock.calls[0][1].state.scratchText).toHaveLength(2000)
  })

  describe('words are never thrown away by Start from scratch', () => {
    const words = 'a'.repeat(1500)
    const scratchTakesThem = () => {
      expect(screen.getByTestId('create-start-scratch').textContent).toContain('Your words go in “About the opportunity”')
      fireEvent.click(screen.getByTestId('create-start-scratch'))
      expect(navigateMock).toHaveBeenCalledWith('/dashboard/opportunities/new', { state: { scratchText: navigateMock.mock.calls[0][1].state.scratchText } })
      return navigateMock.mock.calls[0][1].state.scratchText as string
    }
    it('typed and never asked', () => {
      renderSheet('opportunity')
      type(words)
      expect(scratchTakesThem()).toBe(words)
    })
    it('Hockia AI failed and one letter was edited', async () => {
      invoke.mockResolvedValue({ data: { draft: null, reason: 'unavailable' }, error: null })
      renderSheet('opportunity')
      type(words)
      fireEvent.click(screen.getByTestId('create-start-fill'))
      await screen.findByText('I could not fill this in right now.')
      type(`${words}b`)
      expect(scratchTakesThem()).toBe(`${words}b`)
    })
    it('the daily limit came back', async () => {
      invoke.mockResolvedValue({ data: { draft: null, reason: 'limit' }, error: null })
      renderSheet('opportunity')
      type(words)
      fireEvent.click(screen.getByTestId('create-start-fill'))
      await screen.findByTestId('create-start-limit')
      expect(scratchTakesThem()).toBe(words)
    })
  })

  it('the box grows with the lines of a pasted list', () => {
    renderSheet('opportunity')
    const rows = () => (screen.getByTestId('create-start-text') as HTMLTextAreaElement).rows
    expect(rows()).toBe(3)
    type(Array.from({ length: 5 }, (_, i) => `Line ${i}`).join('\n'))
    expect(rows()).toBe(5)
    type(Array.from({ length: 12 }, (_, i) => `Line ${i}`).join('\n'))
    expect(rows()).toBe(8)
  })

  it('daily limit: Back tomorrow, no input; scratch still works', async () => {
    invoke.mockResolvedValue({ data: { draft: null, reason: 'limit' }, error: null })
    renderSheet('opportunity')
    type('Coach for our women’s team')
    fireEvent.click(screen.getByTestId('create-start-fill'))
    await screen.findByText('Back tomorrow')
    expect(screen.getByTestId('create-start-limit').textContent).toContain('draft for you again tomorrow')
    expect(screen.queryByTestId('create-start-text')).toBeNull()
    expect(screen.queryByTestId('create-start-fill')).toBeNull()
    fireEvent.click(screen.getByTestId('create-start-scratch'))
    expect(navigateMock).toHaveBeenCalledWith('/dashboard/opportunities/new', { state: { scratchText: expect.any(String) } })
  })

  it('Post again: the most recent closed opportunity, opened with postAgainId', async () => {
    closedRoles.push({ id: 'r1', title: 'Goalkeeper', position: 'goalkeeper', opportunity_type: 'player', gender: 'Men', closed_at: '2026-11-12T10:00:00Z' })
    renderSheet('opportunity')
    const row = await screen.findByTestId('create-start-again')
    expect(row.textContent).toContain('Post again')
    expect(row.textContent).toContain('closed')
    fireEvent.click(row)
    expect(navigateMock).toHaveBeenCalledWith('/dashboard/opportunities/new', { state: { postAgainId: 'r1' } })
  })

  it('campaign: a draft goes to the summary card in Hockia AI', async () => {
    const draft = { objective: 'contact', title: 'Stick advice', body: 'b', roles: [], need: null }
    draftCampaign.mockResolvedValue({ draft })
    renderSheet('campaign')
    expect(screen.getByRole('heading', { name: 'New campaign' })).toBeTruthy()
    type('15% off sticks for players in Europe')
    fireEvent.click(screen.getByTestId('create-start-fill'))
    await waitFor(() => expect(useHockiaAiSheet.getState().mode).toBe('campaignDraft'))
    expect(useHockiaAiSheet.getState().open).toBe(true)
    expect(keptDraft('club-1', '15% off sticks for players in Europe')?.draft).toEqual(draft)
    useHockiaAiSheet.getState().close()
  })

  it('campaign: Run again copies the last ended campaign and opens it in the editor', async () => {
    offers.push({ id: 'o1', status: 'ended', title: 'Summer stick sale', ended_at: '2026-11-01T00:00:00Z' })
    duplicateOffer.mockResolvedValue('o2')
    renderSheet('campaign')
    const row = await screen.findByTestId('create-start-again')
    expect(row.textContent).toContain('Run again')
    expect(row.textContent).toContain('Summer stick sale')
    fireEvent.click(row)
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/dashboard/offers/o2/edit'))
    expect(duplicateOffer).toHaveBeenCalledWith('o1')
  })
})

describe('No keyboard on open', () => {
  it('the sheet panel takes focus, not the text field (jsdom skips the field, so check the source)', async () => {
    const { readFileSync } = await import('node:fs')
    const { resolve } = await import('node:path')
    const src = readFileSync(resolve(__dirname, '../components/create/CreateStartSheet.tsx'), 'utf8')
    expect(src).toContain('<BottomSheet open onClose={close} ariaLabel={title} initialFocus="panel">')
  })
})

describe('createStartStore', () => {
  it('phone opens the sheet; the plain "new" addresses open it, other addresses are followed', () => {
    const nav = vi.fn()
    startCreate('campaign', nav)
    expect(useCreateStart.getState().kind).toBe('campaign')
    useCreateStart.getState().close()
    goOrStartCreate('/dashboard/opportunities/new', nav)
    expect(useCreateStart.getState().kind).toBe('opportunity')
    goOrStartCreate('/opportunities', nav)
    expect(nav).toHaveBeenCalledWith('/opportunities')
  })
  it('wide screens keep today’s editors', () => {
    const mm = window.matchMedia
    window.matchMedia = ((q: string) => ({ ...mm(q), matches: q.includes('min-width') })) as typeof window.matchMedia
    const nav = vi.fn()
    startCreate('opportunity', nav)
    expect(nav).toHaveBeenCalledWith('/dashboard/opportunities/new')
    expect(useCreateStart.getState().kind).toBeNull()
    window.matchMedia = mm
  })
  it('lastEnded picks the most recently ended campaign', () => {
    expect(lastEnded([
      { id: 'a', status: 'ended', title: 'A', ended_at: '2026-10-01' },
      { id: 'b', status: 'live', title: 'B', ended_at: null },
      { id: 'c', status: 'ended', title: 'C', ended_at: '2026-11-01' },
    ])?.id).toBe('c')
    expect(lastEnded([])).toBeNull()
  })
})
