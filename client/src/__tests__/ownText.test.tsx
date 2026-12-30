import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

vi.mock('react-router-dom', async (orig) => ({ ...(await orig<typeof import('react-router-dom')>()), useNavigate: () => vi.fn() }))
vi.mock('@/lib/supabase', () => {
  const from = () => {
    const chain: Record<string, unknown> = {}
    chain.select = () => chain
    chain.eq = () => Object.assign(Promise.resolve({ data: null, error: null }), chain)
    chain.maybeSingle = () => Promise.resolve({ data: null, error: null })
    chain.single = () => Promise.resolve({ data: { id: 'new-1' }, error: null })
    chain.insert = () => chain
    chain.update = () => chain
    return chain
  }
  return { supabase: { from, rpc: () => Promise.resolve({ data: null, error: null }), functions: { invoke: () => Promise.resolve({ data: null, error: null }) }, storage: { from: () => ({ upload: vi.fn(), getPublicUrl: () => ({ data: { publicUrl: '' } }) }) } } }
})
vi.mock('@/lib/auth', () => {
  const state = { profile: { id: 'club-1', role: 'club', full_name: 'Test HC', base_location: 'Melbourne', nationality_country_id: 13 }, refreshProfile: vi.fn() }
  const useAuthStore = (sel: (s: unknown) => unknown) => sel(state)
  useAuthStore.getState = () => state
  return { useAuthStore }
})
vi.mock('@/hooks/useCountries', () => ({ useCountries: () => ({ countries: [], getCountryById: () => ({ id: 13, name: 'Australia' }) }) }))
vi.mock('@/hooks/useOwnerCrest', () => ({ useOwnerCrest: () => ({ crestUrl: null, palette: null, clubName: 'Test HC' }) }))
vi.mock('@/hooks/useRecruitingContext', () => ({ useRecruitingContextStore: { getState: () => ({ refresh: vi.fn(), rows: [] }) } }))
vi.mock('@/components', () => ({ Header: () => null }))
vi.mock('@/lib/trackDbEvent', () => ({ trackDbEvent: vi.fn() }))
vi.mock('@/lib/analytics', () => ({ trackVacancyCreate: vi.fn() }))
const invoke = vi.fn()
const toasts: string[] = []
vi.mock('@/lib/toast', () => ({ useToastStore: (sel: (s: unknown) => unknown) => sel({ addToast: (m: string) => { toasts.push(m) } }) }))
vi.mock('@/lib/aiConsent', async (orig) => ({ ...(await orig<typeof import('@/lib/aiConsent')>()), ensureAiConsent: () => Promise.resolve(true), aiInvoke: (...a: unknown[]) => invoke(...a) }))

import PostRoleScreen from '@/components/club/PostRoleScreen'
import { IMPROVE_INSTRUCTION, OWN_ONLY, aiReplaces, canSwitch, fromWords, switchText } from '@/lib/ownText'

const MINE = 'We need a head coach. 4 sessions a week, 1,450 euros a month, shared flat. EU passport or student visa.'
const AI = 'We are looking for a head coach for four sessions a week. The pay is 1,450 euros a month with a shared flat. An EU passport or a student visa is needed.'
const aiDraft = (description: string, extra: Record<string, unknown> = {}) => ({ type: 'player', position: 'midfielder', team: 'Women', title: 'CHANGED BY AI', level: null, skills: [], startDate: null, duration: null, pay: null, package: [], euPassport: false, description, ...extra })
const about = () => screen.getByLabelText('About the opportunity') as HTMLTextAreaElement
const link = () => screen.getByTestId('post-role-own-text')

function toLastStep() {
  render(<MemoryRouter><PostRoleScreen draftId={null} /></MemoryRouter>)
  fireEvent.click(screen.getByRole('button', { name: 'Midfielder' }))
  fireEvent.click(screen.getByRole('button', { name: 'Women’s' }))
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
}

beforeEach(() => { invoke.mockReset() })

describe('the two texts (lib/ownText)', () => {
  it('keeps the words typed elsewhere as the text to go back to', () => {
    const t = fromWords(`  ${MINE} `, AI)
    expect(t).toEqual({ other: MINE, shown: 'ai', aiWrote: AI })
    expect(canSwitch(t, AI)).toBe(true)
    expect(fromWords(MINE, '')).toEqual(OWN_ONLY)
  })
  it('a second rewrite of Hockia AI’s untouched text never pushes out the own text; a hand-corrected one is kept instead', () => {
    const t = fromWords(MINE, AI)
    expect(aiReplaces(t, AI, 'third').other).toBe(MINE)
    expect(aiReplaces(t, `${AI} By hand.`, 'third').other).toBe(`${AI} By hand.`)
    expect(aiReplaces(t, AI, AI)).toBe(t)
  })
  it('going back and forth loses no word of either, hand edits included', () => {
    let step = switchText(fromWords(MINE, AI), `${AI} By hand.`)
    expect(step.description).toBe(MINE)
    expect(step.texts.shown).toBe('mine')
    step = switchText(step.texts, `${MINE} Mine too.`)
    expect(step.description).toBe(`${AI} By hand.`)
    expect(switchText(step.texts, step.description).description).toBe(`${MINE} Mine too.`)
  })
  it('offers no switch when both texts are the same or there is no other', () => {
    expect(canSwitch(OWN_ONLY, MINE)).toBe(false)
    expect(canSwitch({ other: MINE, shown: 'ai', aiWrote: MINE }, ` ${MINE}`)).toBe(false)
  })
})

describe('About the opportunity keeps what the person wrote', () => {
  it('with text in the box the button improves that text: it is sent, only the description comes back, and the own text is one tap away', async () => {
    toLastStep()
    expect(screen.getByTestId('post-role-draft-ai').textContent).toBe('Draft it with Hockia AI')
    fireEvent.change(about(), { target: { value: MINE } })
    expect(screen.getByTestId('post-role-draft-ai').textContent).toBe('Improve my text')
    expect(screen.queryByTestId('post-role-own-text')).toBeNull()
    let answer: (v: unknown) => void = () => {}
    invoke.mockReturnValue(new Promise((res) => { answer = res }))
    fireEvent.click(screen.getByTestId('post-role-draft-ai'))
    // While Hockia AI writes: it says so, and the text it will replace cannot be typed over.
    await waitFor(() => expect(screen.getByTestId('post-role-draft-ai').textContent).toBe('Improving…'))
    expect(about().readOnly).toBe(true)
    answer({ data: { draft: aiDraft(AI) }, error: null })
    await waitFor(() => expect(about().value).toBe(AI))
    expect(about().readOnly).toBe(false)
    const [name, opts] = invoke.mock.calls[0] as [string, { body: { mode: string; instruction: string; draft: { description: string }; answers?: unknown } }]
    expect(name).toBe('role-description-draft')
    expect(opts.body.mode).toBe('revise')
    expect(opts.body.instruction).toBe(IMPROVE_INSTRUCTION)
    expect(opts.body.draft.description).toBe(MINE)
    expect(opts.body.answers).toBeUndefined()
    expect(screen.queryByText('CHANGED BY AI')).toBeNull()

    expect(link().textContent).toBe('Use my own text')
    fireEvent.click(link())
    expect(about().value).toBe(MINE)
    expect(link().textContent).toBe('Use Hockia AI’s text')
    // A correction by hand on either side is still there after going away and back.
    fireEvent.change(about(), { target: { value: `${MINE} Mine too.` } })
    fireEvent.click(link())
    expect(about().value).toBe(AI)
    fireEvent.change(about(), { target: { value: `${AI} By hand.` } })
    fireEvent.click(link())
    expect(about().value).toBe(`${MINE} Mine too.`)
    fireEvent.click(link())
    expect(about().value).toBe(`${AI} By hand.`)
  })

  it('when Hockia AI cannot answer, or the day’s changes are used up, the text stays as it was', async () => {
    toLastStep()
    fireEvent.change(about(), { target: { value: MINE } })
    invoke.mockResolvedValue({ data: { draft: null, reason: 'limit' }, error: null })
    fireEvent.click(screen.getByTestId('post-role-draft-ai'))
    await waitFor(() => expect(screen.getByTestId('post-role-draft-ai').textContent).toBe('Improve my text'))
    expect(about().value).toBe(MINE)
    expect(toasts.at(-1)).toBe('You have used today’s changes with Hockia AI. Your text stays as it is.')
    invoke.mockResolvedValue({ data: null, error: new Error('down') })
    fireEvent.click(screen.getByTestId('post-role-draft-ai'))
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.getByTestId('post-role-draft-ai').textContent).toBe('Improve my text'))
    expect(about().value).toBe(MINE)
    expect(screen.queryByTestId('post-role-own-text')).toBeNull()
  })

  it('an empty box still drafts from the fields, as before', async () => {
    toLastStep()
    invoke.mockResolvedValue({ data: { description: 'From the fields.' }, error: null })
    fireEvent.click(screen.getByTestId('post-role-draft-ai'))
    await waitFor(() => expect(about().value).toBe('From the fields.'))
    expect((invoke.mock.calls[0] as [string, { body: { answers?: unknown; mode?: string } }])[1].body.answers).toBeTruthy()
    expect(screen.queryByTestId('post-role-own-text')).toBeNull()
  })
})

describe('Check your opportunity, started with Hockia AI', () => {
  const start = () => render(
    <MemoryRouter initialEntries={[{ pathname: '/', state: { ai: { draft: aiDraft(AI, { title: 'Head coach', startDate: '2027-03-01', duration: '10 months', pay: 'paid', package: ['housing'] }), text: MINE } } }]}>
      <PostRoleScreen draftId={null} />
    </MemoryRouter>,
  )
  it('shows the whole text and goes back to the words typed at the start', async () => {
    start()
    const card = await screen.findByTestId('ai-summary-about')
    expect(card.textContent).toContain(AI)
    expect(card.querySelector('.line-clamp-3')).toBeNull()
    // The header's two lines stay one line each, however large the text.
    for (const line of Array.from(screen.getByTestId('post-role-ai-header').children)) expect(line.className).toContain('truncate')
    expect(link().textContent).toBe('Use my own text')
    fireEvent.click(link())
    expect(screen.getByTestId('ai-summary-about').textContent).toContain(MINE)
    expect(link().textContent).toBe('Use Hockia AI’s text')
  })

  it('after "Say what to change": Done with Undo in place of the toast, one step back, gone after an edit', async () => {
    start()
    await screen.findByTestId('ai-summary-about')
    const skip = () => screen.queryByRole('button', { name: /skip/i })
    while (skip()) fireEvent.click(skip()!)
    expect(screen.getByTestId('post-role-undo').textContent).toBe('')
    invoke.mockResolvedValue({ data: { draft: aiDraft('Now with 1,600 euros.', { title: 'Head coach', startDate: '2027-03-01', duration: '10 months', pay: 'paid', package: ['housing'] }) }, error: null })
    fireEvent.change(screen.getByTestId('post-role-revise-input'), { target: { value: 'pay is 1,600' } })
    fireEvent.click(screen.getByTestId('post-role-revise-send'))
    await waitFor(() => expect(screen.getByTestId('ai-summary-about').textContent).toContain('Now with 1,600 euros.'))
    expect(screen.getByTestId('post-role-undo').textContent).toBe('Done, I changed it.Undo')
    // The words typed at the start are still the text to go back to.
    expect(link().textContent).toBe('Use my own text')
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByTestId('ai-summary-about').textContent).toContain(AI)
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()

    fireEvent.click(screen.getByTestId('post-role-revise-send'))
    fireEvent.change(screen.getByTestId('post-role-revise-input'), { target: { value: 'pay is 1,600' } })
    fireEvent.click(screen.getByTestId('post-role-revise-send'))
    await screen.findByRole('button', { name: 'Undo' })
    fireEvent.click(link())
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
  })
})
