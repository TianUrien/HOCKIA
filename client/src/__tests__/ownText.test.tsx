import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

vi.mock('react-router-dom', async (orig) => ({ ...(await orig<typeof import('react-router-dom')>()), useNavigate: () => vi.fn() }))
const savedRow: { current: Record<string, unknown> | null } = { current: null }
vi.mock('@/lib/supabase', () => {
  const from = () => {
    const chain: Record<string, unknown> = {}
    chain.select = () => chain
    chain.eq = () => Object.assign(Promise.resolve({ data: null, error: null }), chain)
    chain.maybeSingle = () => Promise.resolve({ data: savedRow.current, error: null })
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
import { durationLabel, DESCRIPTION_MAX } from '@/lib/postRole'
import { forgetAllOwnTexts, forgetOwnText, keepOwnText, keptOwnText } from '@/lib/ownTextStore'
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

beforeEach(() => { invoke.mockReset(); toasts.length = 0; savedRow.current = null; localStorage.clear() })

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

const run = () => screen.getByTestId('post-role-draft-ai')
const noteLine = () => screen.getByTestId('post-role-ai-note')
const publish = () => screen.getByRole('button', { name: 'Post opportunity' }) as HTMLButtonElement
const answerLater = () => { let answer: (v: unknown) => void = () => {}; invoke.mockReturnValue(new Promise((res) => { answer = res })); return (v: unknown) => answer(v) }

describe('About the opportunity keeps what the person wrote', () => {
  it('with text in the box the button improves that text: it is sent, only the description comes back, and the own text is one tap away', async () => {
    toLastStep()
    expect(run().textContent).toBe('Draft it with Hockia AI')
    fireEvent.change(about(), { target: { value: MINE } })
    expect(run().textContent).toBe('Improve my text')
    expect(IMPROVE_INSTRUCTION.length).toBeLessThanOrEqual(300)
    expect(run().querySelector('svg')).toBeTruthy()
    expect(screen.queryByTestId('post-role-own-text')).toBeNull()
    const answer = answerLater()
    fireEvent.click(run())
    // While Hockia AI writes: it says so, the text cannot be typed over, and nothing can be published meanwhile.
    await waitFor(() => expect(run().textContent).toBe('Improving your text…'))
    expect(noteLine().textContent).toBe('This can take a few seconds. Your text is kept.')
    expect(about().readOnly).toBe(true)
    expect(publish().disabled).toBe(true)
    answer({ data: { draft: aiDraft(AI) }, error: null })
    await waitFor(() => expect(about().value).toBe(AI))
    expect(about().readOnly).toBe(false)
    expect(publish().disabled).toBe(false)
    expect(noteLine().textContent).toBe('Done. Check that all your details are there.')
    const [name, opts] = invoke.mock.calls[0] as [string, { body: { mode: string; instruction: string; keepWords?: boolean; draft: { description: string }; answers?: unknown } }]
    expect(name).toBe('role-description-draft')
    expect(opts.body.mode).toBe('revise')
    expect(opts.body.instruction).toBe(IMPROVE_INSTRUCTION)
    // The server's word guard is asked for by this button only.
    expect(opts.body.keepWords).toBe(true)
    expect(opts.body.draft.description).toBe(MINE)
    expect(opts.body.answers).toBeUndefined()
    expect(screen.queryByText('CHANGED BY AI')).toBeNull()

    expect(link().textContent).toBe('Use my own text')
    fireEvent.click(link())
    expect(about().value).toBe(MINE)
    expect(noteLine().textContent).toBe('')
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

  it('a failure says the text stays, in red, and offers to try again; an edit clears it', async () => {
    toLastStep()
    fireEvent.change(about(), { target: { value: MINE } })
    invoke.mockResolvedValue({ data: null, error: new Error('down') })
    fireEvent.click(run())
    await waitFor(() => expect(noteLine().textContent).toBe('I could not improve it right now. Your text stays as it is.'))
    expect(noteLine().className).toContain('text-status-danger')
    expect(run().textContent).toBe('Try again')
    expect(about().value).toBe(MINE)
    expect(toasts).toHaveLength(0)
    fireEvent.change(about(), { target: { value: `${MINE}!` } })
    expect(noteLine().textContent).toBe('')
    expect(run().textContent).toBe('Improve my text')
  })

  it('an answer that does not fit is a failure, never a cut text', async () => {
    toLastStep()
    fireEvent.change(about(), { target: { value: MINE } })
    invoke.mockResolvedValue({ data: { draft: aiDraft('x'.repeat(2001)) }, error: null })
    fireEvent.click(run())
    await waitFor(() => expect(noteLine().textContent).toBe('I could not improve it right now. Your text stays as it is.'))
    expect(about().value).toBe(MINE)
    expect(screen.queryByTestId('post-role-own-text')).toBeNull()
  })

  it('the same text back says nothing was changed', async () => {
    toLastStep()
    fireEvent.change(about(), { target: { value: MINE } })
    invoke.mockResolvedValue({ data: { draft: aiDraft(` ${MINE}\n`) }, error: null })
    fireEvent.click(run())
    await waitFor(() => expect(noteLine().textContent).toBe('Your text already reads well. I changed nothing.'))
    expect(about().value).toBe(MINE)
    expect(screen.queryByTestId('post-role-own-text')).toBeNull()
  })

  it('with the day’s changes used up it says so and takes the button away; the text and the way back stay', async () => {
    toLastStep()
    fireEvent.change(about(), { target: { value: MINE } })
    invoke.mockResolvedValueOnce({ data: { draft: aiDraft(AI) }, error: null })
    fireEvent.click(run())
    await waitFor(() => expect(about().value).toBe(AI))
    invoke.mockResolvedValue({ data: { draft: null, reason: 'limit' }, error: null })
    fireEvent.click(run())
    await waitFor(() => expect(noteLine().textContent).toBe('You have used today’s changes with Hockia AI. Your text stays as it is.'))
    expect(noteLine().className).not.toContain('text-status-danger')
    expect(screen.queryByTestId('post-role-draft-ai')).toBeNull()
    expect(about().value).toBe(AI)
    expect(link().textContent).toBe('Use my own text')
    expect(toasts).toHaveLength(0)
  })

  it('Stop gives the box back at once and the late answer is ignored; improving again works', async () => {
    toLastStep()
    fireEvent.change(about(), { target: { value: MINE } })
    const late = answerLater()
    fireEvent.click(run())
    await waitFor(() => expect(about().readOnly).toBe(true))
    fireEvent.click(screen.getByTestId('post-role-ai-stop'))
    expect(about().readOnly).toBe(false)
    expect(publish().disabled).toBe(false)
    expect(run().textContent).toBe('Improve my text')
    fireEvent.change(about(), { target: { value: `${MINE} More.` } })
    late({ data: { draft: aiDraft('LATE ANSWER') }, error: null })
    await new Promise((r) => setTimeout(r, 20))
    expect(about().value).toBe(`${MINE} More.`)
    expect(noteLine().textContent).toBe('')
    invoke.mockResolvedValue({ data: { draft: aiDraft(AI) }, error: null })
    fireEvent.click(run())
    await waitFor(() => expect(about().value).toBe(AI))
    fireEvent.click(link())
    expect(about().value).toBe(`${MINE} More.`)
  })

  it('an empty box still drafts from the fields, as before', async () => {
    toLastStep()
    invoke.mockResolvedValue({ data: { description: 'From the fields.' }, error: null })
    fireEvent.click(run())
    await waitFor(() => expect(about().value).toBe('From the fields.'))
    expect((invoke.mock.calls[0] as [string, { body: { answers?: unknown; mode?: string } }])[1].body.answers).toBeTruthy()
    expect(screen.queryByTestId('post-role-own-text')).toBeNull()
    expect(noteLine().textContent).toBe('')
  })

  it('an empty box that cannot be drafted says to write a few lines, as before', async () => {
    toLastStep()
    invoke.mockResolvedValue({ data: null, error: new Error('down') })
    fireEvent.click(run())
    await waitFor(() => expect(toasts.at(-1)).toBe('Could not draft it right now. Write a few lines instead.'))
    expect(run().textContent).toBe('Draft it with Hockia AI')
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
    // The length is said in the interface's language, never the stored value.
    expect(screen.getByTestId('ai-summary-offer').textContent).toContain(durationLabel('10 months'))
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

describe('the own text stays on the device with its draft (lib/ownTextStore)', () => {
  const two = { other: MINE, shown: 'ai' as const, aiWrote: AI }
  it('keeps and gives back the texts of each draft of each member, and forgets one when there is no other text', () => {
    keepOwnText('u1', 'd1', two)
    keepOwnText('u1', 'd2', { ...two, other: 'second' })
    keepOwnText('u2', 'd1', { ...two, other: 'somebody else' })
    expect(keptOwnText('u1', 'd1')).toEqual(two)
    expect(keptOwnText('u1', 'd2').other).toBe('second')
    expect(keptOwnText('u2', 'd1').other).toBe('somebody else')
    expect(keptOwnText('u1', 'none')).toEqual(OWN_ONLY)
    keepOwnText('u1', 'd1', OWN_ONLY)
    expect(keptOwnText('u1', 'd1')).toEqual(OWN_ONLY)
    forgetOwnText('u1', 'd2')
    expect(localStorage.getItem('hockia.roleOwnText:u1')).toBeNull()
    expect(keptOwnText('u2', 'd1').other).toBe('somebody else')
  })
  it('a damaged entry reads as none, the oldest drafts go past twenty, and sign-out forgets everybody’s', () => {
    localStorage.setItem('hockia.roleOwnText:u1', '{"d1":{"other":5},"d2":"x"}')
    expect(keptOwnText('u1', 'd1')).toEqual(OWN_ONLY)
    expect(keptOwnText('u1', 'd2')).toEqual(OWN_ONLY)
    localStorage.setItem('hockia.roleOwnText:u1', 'not json')
    expect(keptOwnText('u1', 'd1')).toEqual(OWN_ONLY)
    const now = vi.spyOn(Date, 'now')
    for (let i = 0; i < 22; i++) { now.mockReturnValue(1000 + i); keepOwnText('u1', `d${i}`, two) }
    now.mockRestore()
    expect(keptOwnText('u1', 'd0')).toEqual(OWN_ONLY)
    expect(keptOwnText('u1', 'd1')).toEqual(OWN_ONLY)
    expect(keptOwnText('u1', 'd2')).toEqual(two)
    expect(keptOwnText('u1', 'd21')).toEqual(two)
    keepOwnText('u2', 'd1', two)
    localStorage.setItem('unrelated', 'stays')
    forgetAllOwnTexts()
    expect(keptOwnText('u1', 'd21')).toEqual(OWN_ONLY)
    expect(keptOwnText('u2', 'd1')).toEqual(OWN_ONLY)
    expect(localStorage.getItem('unrelated')).toBe('stays')
  })
  it('never keeps more than a description holds', () => {
    keepOwnText('u1', 'd1', { other: 'x'.repeat(DESCRIPTION_MAX + 50), shown: 'ai', aiWrote: AI })
    expect(keptOwnText('u1', 'd1').other.length).toBe(DESCRIPTION_MAX)
  })

  it('on the screen: once the draft is saved its other text is kept, and it follows a switch', async () => {
    toLastStep()
    fireEvent.change(about(), { target: { value: MINE } })
    invoke.mockResolvedValue({ data: { draft: aiDraft(AI) }, error: null })
    fireEvent.click(run())
    await waitFor(() => expect(about().value).toBe(AI))
    // Autosave gives the draft its row ('new-1'); from then on the other text is on the device.
    await waitFor(() => expect(keptOwnText('club-1', 'new-1')).toEqual({ other: MINE, shown: 'ai', aiWrote: AI }), { timeout: 4000 })
    fireEvent.click(link())
    await waitFor(() => expect(keptOwnText('club-1', 'new-1').other).toBe(AI))
  }, 10000)

  it('a draft opened again offers the kept text back', async () => {
    savedRow.current = { id: 'd-7', club_id: 'club-1', status: 'draft', opportunity_type: 'coach', position: 'head_coach', gender: 'Women', title: '', description: AI, benefits: [], location_city: 'Ghent', location_country: 'Belgium' }
    keepOwnText('club-1', 'd-7', { other: MINE, shown: 'ai', aiWrote: AI })
    render(<MemoryRouter><PostRoleScreen draftId="d-7" /></MemoryRouter>)
    await screen.findByRole('button', { name: 'Continue' })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await waitFor(() => expect(about().value).toBe(AI))
    expect(link().textContent).toBe('Use my own text')
    fireEvent.click(link())
    expect(about().value).toBe(MINE)
  }, 10000)
})
