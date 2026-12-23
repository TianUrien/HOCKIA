import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const rpc = vi.fn()
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }))
const track = vi.fn()
vi.mock('@/lib/trackDbEvent', () => ({ trackDbEvent: (...a: unknown[]) => track(...a) }))
vi.mock('@/hooks/useCountryNames', () => ({ useCountryNames: () => (ids: number[] | null | undefined) => (ids ?? []).map((id) => (id === 46 ? 'England' : 'Netherlands')) }))

import {
  answerMayCarryOffer,
  detailReasonLine,
  fetchOffersForMe,
  hockiaAiOfferNeed,
  hockiaAiOfferTopic,
  hockiaAiReasonLine,
  offerForLine,
  rememberOfferContact,
  reportOfferContactIfPending,
  storeLabel,
  type MemberOffer,
} from '@/lib/memberOffers'
import { OFFER_CONTACT_WINDOW_MS, clearOfferContacts, takeOfferContact, writeOfferContact } from '@/lib/offerContactMarker'
import { offerReasonLine } from '@/lib/brandOffers'
import { MemberOfferCard } from '@/components/offers/MemberOfferCard'
import { HockiaAiOffer } from '@/components/offers/HockiaAiOffer'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useAuthStore } from '@/lib/auth'

const OFFER: MemberOffer = {
  id: 'o1', brand_id: 'b1', title: 'Kit for your first season abroad', body: '15% off your first full kit.', image_url: null,
  link_url: 'https://northlinehockey.com/hockia', country_ids: [46, 30], area: null, roles: ['player', 'coach'], ends_at: null,
  brand_name: 'Northline Hockey', brand_slug: 'northline', brand_logo_url: null, brand_category: 'Equipment', brand_country_id: 46,
  brand_profile_id: 'p-brand', brand_open_to_partners: true, member_country_id: 46,
}

beforeEach(() => { rpc.mockReset(); track.mockReset(); sessionStorage.clear(); localStorage.clear() })

describe('Hockia AI: which questions may carry an offer (founder default topics)', () => {
  it('matches gear, kit, training, camps, physio and moving abroad', () => {
    expect(hockiaAiOfferTopic('What should I sort out before moving to England to play?')).toBe('moving abroad')
    expect(hockiaAiOfferTopic('Which stick should I buy as a defender?')).toBe('gear')
    expect(hockiaAiOfferTopic('Where can I get a club kit?')).toBe('kit')
    expect(hockiaAiOfferTopic('Good drills for drag flicks')).toBe('training')
    expect(hockiaAiOfferTopic('Any summer camps in Ireland?')).toBe('camps')
    expect(hockiaAiOfferTopic('I hurt my ankle, do I need physio?')).toBe('physio')
  })
  it('never on recruiting or people questions', () => {
    expect(hockiaAiOfferTopic('Find left-backs in Spain open to play')).toBeNull()
    expect(hockiaAiOfferTopic('Which clubs need a goalkeeper coach?')).toBeNull()
    expect(hockiaAiOfferTopic('')).toBeNull()
  })
  it('says the offer did not change the answer', () => {
    // Never a country: the one known here is where the member lives, not where they asked about (fault 46).
    expect(hockiaAiReasonLine('moving abroad')).toBe('Shown because you asked about moving abroad. It did not change the answer.')
    expect(hockiaAiReasonLine('physio')).toBe('Shown because you asked about physio. It did not change the answer.')
  })
})

describe('Hockia AI: the campaign fits the question (fault 36)', () => {
  it('maps each topic to the need a campaign must have', () => {
    expect(hockiaAiOfferNeed('moving abroad')).toBe('moving_abroad')
    expect(hockiaAiOfferNeed('gear')).toBe('gear')
    expect(hockiaAiOfferNeed('kit')).toBe('gear')
    expect(hockiaAiOfferNeed('training')).toBe('training_recovery')
    expect(hockiaAiOfferNeed('camps')).toBe('training_recovery')
    expect(hockiaAiOfferNeed('physio')).toBe('training_recovery')
  })
  it('a topic with no need, or for clubs, gets no campaign', () => {
    expect(hockiaAiOfferNeed('recruiting')).toBeNull()
    expect(hockiaAiOfferNeed('for_clubs')).toBeNull()
    expect(hockiaAiOfferNeed('toString')).toBeNull()
  })
  it('every topic a question can have maps to a need', () => {
    for (const q of ['moving to England', 'which stick', 'club kit', 'drills', 'summer camps', 'physio']) {
      const topic = hockiaAiOfferTopic(q)
      expect(topic && hockiaAiOfferNeed(topic)).toBeTruthy()
    }
  })
  it('sends the need only when asked: Home keeps the call every build makes', async () => {
    rpc.mockResolvedValue({ data: [], error: null })
    await fetchOffersForMe(1)
    expect(rpc).toHaveBeenLastCalledWith('get_brand_offers_for_me', { p_limit: 1 })
    await fetchOffersForMe(1, 'moving_abroad')
    expect(rpc).toHaveBeenLastCalledWith('get_brand_offers_for_me', { p_limit: 1, p_need: 'moving_abroad' })
  })
})

describe('Hockia AI card: one per chat, and only when a campaign fits (fault 36)', () => {
  const draw = (topic: string, onNone: () => void) => {
    useAuthStore.setState({ user: { id: 'u1' } as never, profile: { role: 'player' } as never })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    return render(<QueryClientProvider client={client}><MemoryRouter><HockiaAiOffer answerId="a1" topic={topic} role="player" onNone={onNone} /></MemoryRouter></QueryClientProvider>)
  }

  it('asks for the topic need, and frees the chat card when no campaign has it', async () => {
    rpc.mockResolvedValue({ data: [], error: null })
    const onNone = vi.fn()
    draw('moving abroad', onNone)
    await waitFor(() => expect(onNone).toHaveBeenCalled())
    expect(rpc).toHaveBeenCalledWith('get_brand_offers_for_me', { p_limit: 1, p_need: 'moving_abroad' })
    expect(screen.queryByTestId('hockia-ai-offer')).toBeNull()
  })

  it('draws the card and keeps the chat card taken when a campaign fits', async () => {
    rpc.mockResolvedValue({ data: [OFFER], error: null })
    const onNone = vi.fn()
    draw('gear', onNone)
    expect(await screen.findByTestId('hockia-ai-offer')).toBeTruthy()
    expect(rpc).toHaveBeenCalledWith('get_brand_offers_for_me', { p_limit: 1, p_need: 'gear' })
    expect(onNone).not.toHaveBeenCalled()
  })

  it('a failed read draws nothing and does not free the card', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'down' } })
    const onNone = vi.fn()
    draw('gear', onNone)
    await waitFor(() => expect(rpc).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 30))
    expect(onNone).not.toHaveBeenCalled()
    expect(screen.queryByTestId('hockia-ai-offer')).toBeNull()
  })
})

describe('Hockia AI card: never next to a failure, and the chat makes way for the campaign (faults 44 and 45)', () => {
  it('only a finished answer may carry a campaign', () => {
    expect(answerMayCarryOffer({ role: 'assistant', status: 'complete', kind: 'text' })).toBe(true)
    // Answers saved before kinds existed.
    expect(answerMayCarryOffer({ role: 'assistant', status: 'complete' })).toBe(true)
    // What the function sends when it could not answer, and what the app shows when the call itself failed.
    expect(answerMayCarryOffer({ role: 'assistant', status: 'complete', kind: 'soft_error' })).toBe(false)
    expect(answerMayCarryOffer({ role: 'assistant', status: 'error' })).toBe(false)
    expect(answerMayCarryOffer({ role: 'assistant', status: 'sending' })).toBe(false)
    expect(answerMayCarryOffer({ role: 'user', status: 'complete' })).toBe(false)
    expect(answerMayCarryOffer(undefined)).toBe(false)
  })

  it('opening the campaign closes the chat first, from the card and from "See details"', async () => {
    rpc.mockResolvedValue({ data: [OFFER], error: null })
    useAuthStore.setState({ user: { id: 'u1' } as never, profile: { role: 'player' } as never })
    const onOpen = vi.fn()
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(<QueryClientProvider client={client}><MemoryRouter><HockiaAiOffer answerId="a1" topic="gear" role="player" onOpen={onOpen} /></MemoryRouter></QueryClientProvider>)
    fireEvent.click(await screen.findByTestId('member-offer-see'))
    expect(onOpen).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByText(OFFER.title))
    expect(onOpen).toHaveBeenCalledTimes(2)
    // The line under the card names the topic, never a country (fault 46).
    expect(screen.getByText('Shown because you asked about gear. It did not change the answer.')).toBeTruthy()
  })

  it('a card outside the chat opens the same way with nothing to close', async () => {
    render(<MemoryRouter><MemberOfferCard offer={OFFER} surface="home" visitId="v1" role="player" /></MemoryRouter>)
    fireEvent.click(screen.getByTestId('member-offer-see'))
    expect(track).toHaveBeenCalled()
  })
})

describe('offer detail wording (OD1)', () => {
  it('For, Store and the reason line', () => {
    expect(offerForLine(['player', 'coach'], ['England', 'Netherlands'])).toBe('Players and coaches who live in England or the Netherlands')
    expect(offerForLine(['player', 'coach', 'club', 'umpire'], ['United Kingdom'])).toBe('Members who live in the United Kingdom')
    expect(offerForLine(['player', 'coach', 'club'], ['England'])).toBe('Players, coaches and clubs who live in England')
    expect(detailReasonLine('United Kingdom')).toBe('You see this because you live in the United Kingdom.')
    expect(offerReasonLine('Netherlands', 'coach')).toBe('You see this because you live in the Netherlands and coach.')
    expect(storeLabel('https://www.northlinehockey.com/hockia/')).toBe('northlinehockey.com/hockia')
    expect(detailReasonLine('England')).toBe('You see this because you live in England.')
    expect(detailReasonLine(null)).toBeNull()
  })
})

describe('"contacted" counts only a real first message to that brand', () => {
  it('reports once, for the same brand, and never for another member', () => {
    rememberOfferContact('me', 'p-brand', 'o1', 'home')
    reportOfferContactIfPending('me', 'someone-else')
    expect(track).not.toHaveBeenCalled()
    reportOfferContactIfPending('me', 'p-brand')
    expect(track).toHaveBeenCalledWith('brand_offer_contact', 'brand_offer', 'o1', { offer_id: 'o1', surface: 'home' })
    reportOfferContactIfPending('me', 'p-brand')
    expect(track).toHaveBeenCalledTimes(1)
  })

  it('belongs to the member who opened the campaign: a second account on the device is not credited', () => {
    rememberOfferContact('me', 'p-brand', 'o1', 'home')
    reportOfferContactIfPending('another-member', 'p-brand')
    expect(track).not.toHaveBeenCalled()
  })

  it('is forgotten on sign-out and after 24 hours', () => {
    rememberOfferContact('me', 'p-brand', 'o1', 'home')
    clearOfferContacts()
    reportOfferContactIfPending('me', 'p-brand')
    expect(track).not.toHaveBeenCalled()

    writeOfferContact('me', 'p-brand', { offerId: 'o1', surface: 'home', at: Date.now() - OFFER_CONTACT_WINDOW_MS - 1000 })
    reportOfferContactIfPending('me', 'p-brand')
    expect(track).not.toHaveBeenCalled()
    // A stale marker is removed, not kept for later.
    expect(takeOfferContact('me', 'p-brand')).toBeNull()
  })
})

describe('Home card (H1-no-image) and Not useful (H2)', () => {
  const renderCard = () => render(<MemoryRouter><MemberOfferCard offer={OFFER} surface="home" visitId="v1" role="player" /></MemoryRouter>)

  it('shows From brands, the brand, and the location + role reason', () => {
    renderCard()
    expect(screen.getByText('From brands: Northline Hockey')).toBeInTheDocument()
    expect(screen.getByText('You see this because you live in England and play.')).toBeInTheDocument()
  })

  it('folds with Undo, records a reason, and Undo restores the card', async () => {
    rpc.mockResolvedValue({ data: null, error: null })
    renderCard()
    fireEvent.click(screen.getByTestId('member-offer-not-useful'))
    expect(screen.getByText('Got it. You’ll see fewer like this.')).toBeInTheDocument()
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('dismiss_brand_offer', { p_offer_id: 'o1', p_reason: null }))
    fireEvent.click(screen.getByRole('button', { name: 'Hide this brand' }))
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('dismiss_brand_offer', { p_offer_id: 'o1', p_reason: 'hide_brand' }))
    expect(track).toHaveBeenCalledWith('brand_offer_dismiss', 'brand_offer', 'o1', { offer_id: 'o1', surface: 'home', reason: 'hide_brand' })
    fireEvent.click(screen.getByTestId('member-offer-undo'))
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('undo_dismiss_brand_offer', { p_offer_id: 'o1' }))
    expect(screen.getByTestId('member-offer-card')).toBeInTheDocument()
  })
})
