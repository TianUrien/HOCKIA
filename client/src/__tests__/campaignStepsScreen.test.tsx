import { describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/trackDbEvent', () => ({ trackDbEvent: vi.fn() }))
vi.mock('@/components/hockiaAi/HockiaAiButton', () => ({ HockiaAiButton: ({ testId }: { testId: string }) => <button data-testid={testId} /> }))
vi.mock('@/hooks/useCountryNames', () => ({ useCountryNames: () => () => [] }))
vi.mock('@/hooks/useCountries', () => {
  const c = (id: number, name: string) => ({ id, code: 'XX', code_alpha3: 'XXX', name, common_name: null, nationality_name: '', region: null, flag_emoji: null })
  const countries = [c(7, 'Argentina'), c(8, 'Chile'), c(9, 'Spain')]
  return { useCountries: () => ({ countries, loading: false, error: null, getCountryById: (id: number | null) => countries.find((x) => x.id === id), getCountryByCode: () => undefined, isEuCountry: () => false }) }
})
const infer = vi.hoisted(() => vi.fn())
const reviseMock = vi.hoisted(() => vi.fn())
vi.mock('@/lib/campaignSteps', async (orig) => ({ ...(await orig<typeof import('@/lib/campaignSteps')>()), inferCampaignNeed: infer, reviseCampaign: reviseMock }))

import { CampaignSteps } from '@/components/brands/offers/CampaignSteps'
import { EMPTY_OFFER } from '@/lib/brandOffers'
import { runBackGuard } from '@/lib/nativeBack'

const draw = (over: Partial<Parameters<typeof CampaignSteps>[0]> = {}) => {
  const props = {
    offer: null, initial: EMPTY_OFFER, brandCountryId: 7, openToPartners: false, userId: 'u1', offers: [], savedNeed: null, publishing: false,
    kind: { status: 'ok' as const, value: 'brand' as const }, onKindChange: vi.fn(),
    saveDraft: vi.fn(() => Promise.resolve('d1')), onPublish: vi.fn(), onCancel: vi.fn(), ...over,
  }
  render(<QueryClientProvider client={new QueryClient()}><CampaignSteps {...props} /></QueryClientProvider>)
  return props
}
const step = () => screen.getByTestId('campaign-steps').getAttribute('data-step')

describe('three-step campaign screen (slice 3)', () => {
  it('Continue names what is missing and stays; a goal moves on', () => {
    window.scrollTo = vi.fn()
    draw()
    fireEvent.click(screen.getByTestId('campaign-continue'))
    expect(screen.getByTestId('campaign-missing')).toBeTruthy()
    expect(step()).toBe('1')
    fireEvent.click(screen.getByTestId('campaign-goal-ask'))
    fireEvent.click(screen.getByTestId('campaign-continue'))
    expect(step()).toBe('2')
    // Ask needs no link: photo, title and line are the three missing items.
    fireEvent.click(screen.getByTestId('campaign-continue'))
    expect(screen.getByTestId('campaign-missing').querySelectorAll('li')).toHaveLength(3)
  })

  it('a camp asks for dates, place and price; an ambassador search and the brand itself do not', () => {
    window.scrollTo = vi.fn()
    const texts = (value: 'camp' | 'scholarship' | 'brand', goal: 'ask' | 'offer' | 'ambassador') => {
      cleanup()
      draw({ kind: { status: 'ok', value }, initial: { ...EMPTY_OFFER, objective: goal }, openToPartners: true })
      fireEvent.click(screen.getByTestId('campaign-continue'))
      expect(step()).toBe('2')
      fireEvent.focus(screen.getByTestId('campaign-body')) // the hint shows while writing
      return document.body.textContent
    }
    for (const goal of ['ask', 'offer'] as const) {
      expect(texts('camp', goal)).toContain('Say the dates, the place, the full price, what it includes and the refund terms.')
      expect(screen.getByLabelText(/About the camp/).getAttribute('placeholder')).toContain('€450')
      expect(screen.getByPlaceholderText('Summer camp in Antwerp')).toBeTruthy()
      expect(document.body.textContent).toContain('A real photo of the camp or the place.')
    }
    expect(texts('scholarship', 'ask')).toContain('what the student pays')
    expect(texts('brand', 'ask')).toContain('What you can help with')
    expect(texts('camp', 'ambassador')).toContain('Say exactly what a member gets')
  })

  // Founder 2026-12-29: dates, place, price and refund terms did not fit in 140.
  it('a camp takes 600; as "My brand or products" the same text stays whole and says it is too long', () => {
    window.scrollTo = vi.fn()
    const body = 'x'.repeat(500)
    const open = (value: 'camp' | 'brand', goal: 'ask' | 'ambassador' = 'ask', words = body) => {
      cleanup()
      draw({ kind: { status: 'ok', value }, initial: { ...EMPTY_OFFER, objective: goal, title: 'Camp', body: words, image_url: 'https://cdn.example.com/k.jpg', link_url: 'https://x.example' }, openToPartners: true })
      fireEvent.click(screen.getByTestId('campaign-continue'))
      expect(screen.getByTestId<HTMLTextAreaElement>('campaign-body').value).toBe(words)
      const counter = screen.getByTestId('body-counter').textContent
      const says = screen.queryByTestId('body-too-long')?.textContent ?? null
      fireEvent.click(screen.getByTestId('campaign-continue'))
      return [counter, says, step()]
    }
    expect(open('camp')).toEqual(['500/600', null, '3'])
    expect(open('brand')).toEqual(['500/140', 'Keep it under 140 characters', '2'])
    expect(open('camp', 'ambassador')).toEqual(['500/140', 'Keep it under 140 characters', '2'])
    expect(open('camp', 'ask', 'x'.repeat(601))).toEqual(['601/600', 'Keep it under 600 characters', '2'])
  })

  it('a draft saves a pasted text over 600; over 2,000 it does not say it is saved', async () => {
    vi.useFakeTimers()
    try {
      const props = draw({ kind: { status: 'ok', value: 'camp' }, initial: { ...EMPTY_OFFER, objective: 'ask', title: 'Camp' } })
      fireEvent.click(screen.getByTestId('campaign-continue'))
      const write = async (words: string) => {
        fireEvent.change(screen.getByTestId('campaign-body'), { target: { value: words } })
        await act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
      }
      const state = () => screen.getByTestId('campaign-save-state').getAttribute('data-state')
      await write('x'.repeat(1200))
      expect(props.saveDraft).toHaveBeenLastCalledWith(null, expect.objectContaining({ body: 'x'.repeat(1200) }))
      expect(state()).toBe('saved')
      expect(screen.getByTestId('body-too-long')).toBeTruthy()
      await write('x'.repeat(2001))
      expect(props.saveDraft).toHaveBeenCalledTimes(1)
      expect(state()).toBe('idle')
      expect(screen.getByTestId('body-too-long')).toBeTruthy()
      await write('x'.repeat(600))
      expect(props.saveDraft).toHaveBeenCalledTimes(2)
      expect(screen.queryByTestId('body-too-long')).toBeNull()
    } finally { vi.useRealTimers() }
  })

  it('Android Back on step 2 goes to step 1 and only then leaves', () => {
    window.scrollTo = vi.fn()
    const props = draw()
    expect(runBackGuard()).toBe(false)
    fireEvent.click(screen.getByTestId('campaign-goal-ask'))
    fireEvent.click(screen.getByTestId('campaign-continue'))
    expect(step()).toBe('2')
    act(() => { expect(runBackGuard()).toBe(true) })
    expect(step()).toBe('1')
    expect(props.onCancel).not.toHaveBeenCalled()
    expect(runBackGuard()).toBe(false)
  })

  it('a draft saves itself; nothing is saved before a goal', async () => {
    vi.useFakeTimers()
    const props = draw()
    await act(async () => { vi.advanceTimersByTime(2000) })
    expect(props.saveDraft).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('campaign-goal-product'))
    await act(async () => { vi.advanceTimersByTime(2000) })
    expect(props.saveDraft).toHaveBeenCalledWith(null, expect.objectContaining({ objective: 'product' }))
    vi.useRealTimers()
  })

  it('an existing campaign opens on step 3 with its need and the brand can change it', () => {
    window.scrollTo = vi.fn()
    const live = { ...EMPTY_OFFER, objective: 'ask' as const, title: 'T', body: 'B', image_url: 'https://x.test/p.jpg', everywhere: true, roles: ['player' as const] }
    draw({ offer: { id: 'o1', status: 'draft' } as never, initial: live, savedNeed: 'gear' })
    expect(step()).toBe('3')
    expect(screen.getByTestId('campaign-need').textContent).toContain('Gear')
    fireEvent.click(screen.getByTestId('campaign-need-change'))
    fireEvent.click(screen.getByTestId('campaign-need-for_clubs'))
    expect(screen.getByTestId('campaign-need').textContent).toContain('For clubs')
    expect(infer).not.toHaveBeenCalled()
  })

  it('an inferred need shows on step 3; none found is listed when publishing', async () => {
    window.scrollTo = vi.fn()
    const ready = { ...EMPTY_OFFER, objective: 'ask' as const, title: 'Questions about sticks', body: 'Write to us.', image_url: 'https://x.test/p.jpg', everywhere: true, roles: ['player' as const], ends_at: null }
    infer.mockReset().mockResolvedValue({ need: null })
    const props = draw({ offer: { id: 'd1', status: 'draft' } as never, initial: ready })
    await act(async () => {})
    expect(infer).toHaveBeenCalledWith('Questions about sticks', 'Write to us.')
    expect(screen.getByTestId('campaign-need').textContent).toContain('Choose where members find it')
    fireEvent.click(screen.getByTestId('campaign-runs-7'))
    fireEvent.click(screen.getByTestId('offer-send'))
    expect(props.onPublish).not.toHaveBeenCalled()
    expect(screen.getByTestId('campaign-missing').textContent).toContain('Choose where members find it')
    fireEvent.click(screen.getByTestId('campaign-need-change'))
    fireEvent.click(screen.getByTestId('campaign-need-gear'))
    fireEvent.click(screen.getByTestId('offer-send'))
    expect(props.onPublish).toHaveBeenCalledWith('d1', expect.objectContaining({ objective: 'ask' }), 'gear')
  })

  describe('where members find it follows what it is (design 2026-12-29)', () => {
    const full = { ...EMPTY_OFFER, objective: 'offer' as const, title: 'Summer camp', body: 'Five days.', image_url: 'https://x.test/p.jpg', link_url: 'https://example.com/camp', ends_at: new Date(Date.now() + 14 * 864e5).toISOString(), everywhere: true, roles: ['player' as const] }
    const camp = { status: 'ok' as const, value: 'camp' as const }
    const line = () => screen.getByTestId('campaign-need').textContent

    it('a camp needs no choice, wins over the guess, and publishes with it', async () => {
      window.scrollTo = vi.fn(); infer.mockReset(); infer.mockResolvedValue({ need: 'gear' })
      const props = draw({ offer: { id: 'o1', status: 'draft' } as never, initial: full, kind: camp })
      expect(line()).toContain('Training and recovery')
      expect(line()).toContain('Change')
      await act(async () => { await Promise.resolve() })
      expect(infer).not.toHaveBeenCalled()
      fireEvent.click(screen.getByTestId('offer-send'))
      expect(props.onPublish).toHaveBeenCalledWith('o1', expect.anything(), 'training_recovery')
    })

    it("the brand's own choice wins", () => {
      window.scrollTo = vi.fn()
      const props = draw({ offer: { id: 'o1', status: 'draft' } as never, initial: full, kind: camp })
      fireEvent.click(screen.getByTestId('campaign-need-change'))
      fireEvent.click(screen.getByTestId('campaign-need-moving_abroad'))
      expect(line()).toContain('Moving abroad')
      fireEvent.click(screen.getByTestId('offer-send'))
      expect(props.onPublish).toHaveBeenCalledWith('o1', expect.anything(), 'moving_abroad')
    })

    it('a product campaign still asks', async () => {
      window.scrollTo = vi.fn(); infer.mockReset(); infer.mockResolvedValue({ need: null })
      draw({ offer: { id: 'o1', status: 'draft' } as never, initial: full })
      await waitFor(() => expect(infer).toHaveBeenCalled())
      expect(line()).toContain('Choose where members find it.')
    })

    it('the link of a camp is a website, of a product a store', () => {
      window.scrollTo = vi.fn()
      const toStep2 = () => { fireEvent.click(screen.getByTestId('campaign-goal-offer')); fireEvent.click(screen.getByTestId('campaign-continue')) }
      draw({ kind: camp }); toStep2()
      expect(screen.getByLabelText('Link to the website')).toBeInTheDocument()
      cleanup()
      draw(); toStep2()
      expect(screen.getByLabelText('Link to your store')).toBeInTheDocument()
    })
  })

  it('Hockia AI path opens on Check your campaign; Publish waits for the photo and the link (slice 6)', () => {
    window.scrollTo = vi.fn()
    infer.mockReset().mockResolvedValue({ need: null })
    const drafted = { ...EMPTY_OFFER, objective: 'offer' as const, title: 'Sticks 15% off', body: 'Any stick for two weeks.', everywhere: true, roles: ['player' as const], ends_at: null }
    draw({ offer: { id: 'd1', status: 'draft' } as never, initial: drafted, savedNeed: 'gear', aiCheck: true })
    expect(screen.getByTestId('campaign-check')).toBeTruthy()
    expect(screen.getByTestId('campaign-check-own').textContent).toContain('Two things only you can add')
    expect(screen.getByTestId('ai-question')).toBeTruthy()
    expect((screen.getByTestId('offer-send') as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByTestId('campaign-check-missing').textContent).toBe('Add a photo and the link to publish.')
    expect(screen.getByTestId('campaign-check-own').getAttribute('data-state')).toBe('missing')
    fireEvent.click(screen.getByTestId('campaign-check-who-edit'))
    expect(screen.queryByTestId('campaign-check')).toBeNull()
    expect(step()).toBe('3')
  })

  it('the check view names the text like its field: a camp, the brand itself', () => {
    window.scrollTo = vi.fn()
    infer.mockReset().mockResolvedValue({ need: null })
    const drafted = { ...EMPTY_OFFER, objective: 'offer' as const, title: 'T', body: 'B', everywhere: true, roles: ['player' as const] }
    const check = (value: 'camp' | 'brand') => {
      cleanup()
      draw({ offer: { id: 'd1', status: 'draft' } as never, initial: drafted, savedNeed: 'gear', aiCheck: true, kind: { status: 'ok', value } })
      return screen.getByTestId('campaign-check').textContent
    }
    expect(check('camp')).toContain('About the camp')
    expect(check('camp')).not.toContain('What members get')
    expect(check('brand')).toContain('What members get')
  })

  it('Hockia AI asks where they live on the check screen; a chip answers it (slice 7)', () => {
    window.scrollTo = vi.fn()
    infer.mockReset().mockResolvedValue({ need: null })
    const drafted = { ...EMPTY_OFFER, objective: 'offer' as const, title: 'Sticks 15% off', body: 'Any stick.', everywhere: true, roles: ['player' as const], ends_at: null }
    draw({ offer: { id: 'd1', status: 'draft' } as never, initial: drafted, savedNeed: 'gear', aiCheck: true })
    expect(screen.getByTestId('ai-question').getAttribute('data-key')).toBe('where')
    expect(screen.queryByTestId('campaign-revise')).toBeNull()
    vi.useFakeTimers()
    fireEvent.click(screen.getByTestId('ai-question-chip-my_country'))
    expect(screen.getByTestId('ai-question-chip-my_country').getAttribute('aria-pressed')).toBe('true')
    act(() => { vi.advanceTimersByTime(300) })
    vi.useRealTimers()
    expect(screen.queryByTestId('ai-question')).toBeNull()
    expect(screen.getByTestId('campaign-revise')).toBeTruthy()
  })

  it('a country typed at "Where do they live?" is taken as written, without asking Hockia AI (fault 37)', async () => {
    window.scrollTo = vi.fn()
    infer.mockReset().mockResolvedValue({ need: null })
    reviseMock.mockReset()
    const drafted = { ...EMPTY_OFFER, objective: 'offer' as const, title: 'Sticks 15% off', body: 'Any stick.', everywhere: true, roles: ['player' as const], ends_at: null }
    draw({ offer: { id: 'd1', status: 'draft' } as never, initial: drafted, savedNeed: 'gear', aiCheck: true })
    fireEvent.change(screen.getByTestId('ai-question-input'), { target: { value: 'argentina y Chile' } })
    fireEvent.submit(screen.getByTestId('ai-question-input').closest('form') as HTMLFormElement)
    await waitFor(() => expect(screen.queryByTestId('ai-question')).toBeNull())
    expect(reviseMock).not.toHaveBeenCalled()
    expect(screen.getByTestId('campaign-revise')).toBeTruthy()
  })

  it('a revise that changes nothing says it could not, never "Changed" (UX 2026-12-12)', async () => {
    window.scrollTo = vi.fn()
    infer.mockReset().mockResolvedValue({ need: null })
    const drafted = { ...EMPTY_OFFER, objective: 'offer' as const, title: 'Sticks 15% off', body: 'Any stick.', everywhere: true, roles: ['player' as const], perk: '', promo_code: '', ends_at: null }
    reviseMock.mockReset().mockResolvedValue({ draft: { objective: 'offer', title: 'Sticks 15% off', body: 'Any stick.', need: null, roles: ['player'], place: 'everywhere', perk: null, promo_code: null }, sentPlace: 'everywhere' })
    draw({ offer: { id: 'd1', status: 'draft' } as never, initial: drafted, brandCountryId: null, savedNeed: 'gear', aiCheck: true })
    fireEvent.change(screen.getByTestId('campaign-revise-input'), { target: { value: 'remove the perk' } })
    await act(async () => { fireEvent.click(screen.getByTestId('campaign-revise-send')) })
    expect(screen.getByTestId('campaign-revise-state').textContent).toContain('I could not change that')
  })
})
