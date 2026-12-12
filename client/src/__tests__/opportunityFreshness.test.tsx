import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * Opportunity freshness (migration 20261211100000, founder rulings of
 * 2026-12-11): the publisher is asked "Is this one still open?" when the
 * start date has passed or 60 days after posting; no answer in 7 days closes
 * it. One card at a time, oldest first, after the "applications are waiting"
 * notice. "Still open" answers and removes the card; "Close it" opens the
 * usual close confirmation. The detail page says "Confirmed open by the
 * club N days ago" only after the publisher answered.
 */
const h = vi.hoisted(() => ({
  questions: [] as { opportunity_id: string; reason: string; asked_at: string }[],
  questionsFail: false,
  rpcError: null as null | { message: string },
  rpcCalls: [] as { fn: string; args: Record<string, unknown> }[],
  toasts: [] as { message: string; type: string }[],
}))

vi.mock('@/lib/supabase', () => {
  const chain = (rows: unknown, error: unknown = null) => {
    const q: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'neq', 'order', 'in', 'update', 'limit']) q[m] = () => q
    q.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: rows, error }).then(res)
    return q
  }
  return {
    supabase: {
      from: (table: string) => (table === 'opportunity_freshness_prompts'
        ? chain(h.questionsFail ? null : h.questions, h.questionsFail ? { message: 'boom' } : null)
        : chain([])),
      rpc: (fn: string, args: Record<string, unknown>) => { h.rpcCalls.push({ fn, args }); return Promise.resolve({ data: null, error: h.rpcError }) },
    },
  }
})
vi.mock('@/lib/toast', () => ({
  useToastStore: (sel: (s: { addToast: (message: string, type: string) => void }) => unknown) => sel({ addToast: (message, type) => { h.toasts.push({ message, type }) } }),
}))
vi.mock('@/lib/roleWaiting', () => ({
  fetchTellableApplicants: () => Promise.resolve([]),
  countWaitingApplicants: () => Promise.resolve(0),
  tellWaitingApplicants: () => Promise.resolve({ told: 0, failed: 0 }),
}))
vi.mock('@/hooks/useRecruitingContext', () => ({
  useRecruitingContextStore: { getState: () => ({ roleStatusChanged: () => Promise.resolve() }) },
}))
vi.mock('@/lib/trackDbEvent', () => ({ trackDbEvent: () => undefined }))

import { confirmedOpenLine, nextStillOpenQuestion, stillOpenBody, type StillOpenQuestion } from '@/lib/opportunityFreshness'
import { StillOpenPrompt, type StillOpenRole } from '@/components/club/StillOpenPrompt'

const NOW = new Date('2026-12-11T10:00:00Z')
const role = (id: string, over: Partial<StillOpenRole> = {}): StillOpenRole => ({
  id, club_id: 'club-1', title: `Role ${id}`, status: 'open', position: null, opportunity_type: 'coach',
  start_date: null, published_at: '2026-09-01T10:00:00Z', created_at: '2026-09-01T10:00:00Z', ...over,
})
const q = (opportunityId: string, reason: 'start_date' | 'age' = 'age', askedAt = '2026-12-10T07:45:00Z'): StillOpenQuestion => ({ opportunityId, reason, askedAt })

beforeEach(() => {
  h.questions = []
  h.questionsFail = false
  h.rpcError = null
  h.rpcCalls = []
  h.toasts = []
})

describe('the copy', () => {
  it('a passed start date names the month it was due to start', () => {
    expect(stillOpenBody('Goalkeeper, Men’s 1st team', { start_date: '2026-09-01' }, 'start_date', NOW))
      .toBe('Goalkeeper, Men’s 1st team was due to start in September. If you do not answer in 7 days it closes by itself.')
  })

  it('a start date on the first of the month is never read as the month before', () => {
    expect(stillOpenBody('Role', { start_date: '2026-10-01' }, 'start_date', NOW)).toContain('in October')
  })

  it('60 days after posting it says how long ago it was posted', () => {
    expect(stillOpenBody('Head coach', { published_at: '2026-10-12T10:00:00Z' }, 'age', NOW))
      .toBe('Head coach was posted 60 days ago. If you do not answer in 7 days it closes by itself.')
    // Asked again 60 days after an answer, with no start date: still counted from the posting day.
    expect(stillOpenBody('Head coach', { published_at: null, created_at: '2026-06-14T10:00:00Z' }, 'age', NOW)).toContain('posted 180 days ago')
  })

  it('a start-date question with no start date on the row falls back to the age copy', () => {
    expect(stillOpenBody('Head coach', { start_date: null, created_at: '2026-10-12T10:00:00Z' }, 'start_date', NOW)).toContain('posted 60 days ago')
  })

  it('no middle dot and no em dash in the new strings', () => {
    for (const ns of ['club', 'opportunities', 'notifications']) {
      for (const lang of ['en', 'es']) {
        const json = JSON.parse(readFileSync(resolve(__dirname, `../locales/${lang}/${ns}.json`), 'utf8')) as Record<string, Record<string, unknown>>
        const picked = ns === 'club' ? json.stillOpen
          : ns === 'opportunities' ? { ...json.coachEmpty, a: json.detail.confirmedOpenToday, b: json.detail.confirmedOpen_one, c: json.detail.confirmedOpen_other }
            : { a: json.kinds.opportunityStillOpenPrompt, b: json.kinds.opportunityStillOpenLastCall, c: json.kinds.opportunityClosedUnconfirmed }
        expect(JSON.stringify(picked), `${lang}/${ns}`).not.toMatch(/[·—]/)
      }
    }
  })

  it('the detail line appears only once the publisher has answered', () => {
    expect(confirmedOpenLine(null, NOW)).toBeNull()
    expect(confirmedOpenLine(undefined, NOW)).toBeNull()
    expect(confirmedOpenLine('not a date', NOW)).toBeNull()
    expect(confirmedOpenLine('2026-12-11T08:00:00Z', NOW)).toBe('Confirmed open by the club today')
    expect(confirmedOpenLine('2026-12-10T08:00:00Z', NOW)).toBe('Confirmed open by the club 1 day ago')
    expect(confirmedOpenLine('2026-12-01T08:00:00Z', NOW)).toBe('Confirmed open by the club 10 days ago')
  })
})

describe('which question is shown', () => {
  it('the oldest question whose opportunity is open; drafts and closed ones are skipped', () => {
    const open = [role('a', { status: 'draft' }), role('b'), role('c')]
    expect(nextStillOpenQuestion([q('gone'), q('a'), q('c'), q('b')], open)?.role.id).toBe('c')
    expect(nextStillOpenQuestion([q('gone')], open)).toBeNull()
    expect(nextStillOpenQuestion([], open)).toBeNull()
  })
})

describe('the card on the publisher’s list', () => {
  it('no question, or a failed read: nothing is shown', async () => {
    const { rerender } = render(<MemoryRouter><StillOpenPrompt recruiterId="club-1" open={[role('a')]} onChanged={() => undefined} /></MemoryRouter>)
    await waitFor(() => expect(screen.queryByTestId('still-open-prompt')).toBeNull())
    h.questionsFail = true
    rerender(<MemoryRouter><StillOpenPrompt recruiterId="club-2" open={[role('a')]} onChanged={() => undefined} /></MemoryRouter>)
    await waitFor(() => expect(screen.queryByTestId('still-open-prompt')).toBeNull())
  })

  it('shows one card: the question, the opportunity named in full, two buttons side by side', async () => {
    h.questions = [{ opportunity_id: 'a', reason: 'start_date', asked_at: '2026-12-10T07:45:00Z' }, { opportunity_id: 'b', reason: 'age', asked_at: '2026-12-11T07:45:00Z' }]
    const long = 'Assistant coach for the second team with responsibility for the under 21 goalkeepers'
    render(<MemoryRouter><StillOpenPrompt recruiterId="club-1" open={[role('b'), role('a', { title: long, start_date: '2026-09-15' })]} onChanged={() => undefined} /></MemoryRouter>)
    const card = await screen.findByTestId('still-open-prompt')
    expect(screen.getAllByTestId('still-open-prompt')).toHaveLength(1)
    expect(card.textContent).toContain('Is this one still open?')
    const body = screen.getByTestId('still-open-body')
    expect(body.textContent).toBe(`${long} was due to start in September. If you do not answer in 7 days it closes by itself.`)
    // The body wraps (never an ellipsis); the labels never wrap.
    expect(body.className).not.toMatch(/truncate|line-clamp/)
    const yes = screen.getByRole('button', { name: 'Still open' })
    const no = screen.getByRole('button', { name: 'Close it' })
    for (const b of [yes, no]) {
      expect(b.className).toContain('whitespace-nowrap')
      expect(b.className).toContain('flex-1')
      expect(b.className).toContain('h-12')
    }
    expect(yes.parentElement).toBe(no.parentElement)
    expect(yes.parentElement?.className).not.toContain('flex-col')
    // Amber: the publisher must act. Only one filled button, and it is not violet.
    expect(card.className).toContain('bg-status-warning-soft')
    expect(card.innerHTML).not.toContain('bg-hockia-primary')
  })

  it('tells same-titled opportunities apart: team, city and posted day, and opens the opportunity', async () => {
    h.questions = [{ opportunity_id: 'a', reason: 'age', asked_at: '2026-12-10T07:45:00Z' }]
    render(<MemoryRouter><StillOpenPrompt recruiterId="club-1" open={[role('a', { title: 'Midfielder', gender: 'Women', location_city: 'Dublin' })]} onChanged={() => undefined} /></MemoryRouter>)
    const which = await screen.findByTestId('still-open-which')
    expect(which.textContent).toContain('Women')
    expect(which.textContent).toContain('Dublin')
    expect(which.textContent).toMatch(/Posted 1\u00a0Sep/)
    expect(which.tagName).toBe('BUTTON')
    expect(which.className).toContain('min-h-[44px]')
  })

  it('"Still open" answers on the server, says so, removes the card and reloads the list', async () => {
    h.questions = [{ opportunity_id: 'a', reason: 'age', asked_at: '2026-12-10T07:45:00Z' }]
    const onChanged = vi.fn()
    render(<MemoryRouter><StillOpenPrompt recruiterId="club-1" open={[role('a')]} onChanged={onChanged} /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: 'Still open' }))
    await waitFor(() => expect(screen.queryByTestId('still-open-prompt')).toBeNull())
    expect(h.rpcCalls).toEqual([{ fn: 'confirm_opportunity_still_open', args: { p_opportunity_id: 'a' } }])
    expect(h.toasts).toEqual([{ message: 'It stays open. We will ask again in 60 days.', type: 'success' }])
    expect(onChanged).toHaveBeenCalledTimes(1)
  })

  it('a failed answer keeps the card and says it did not save', async () => {
    h.questions = [{ opportunity_id: 'a', reason: 'age', asked_at: '2026-12-10T07:45:00Z' }]
    h.rpcError = { message: 'boom' }
    const onChanged = vi.fn()
    render(<MemoryRouter><StillOpenPrompt recruiterId="club-1" open={[role('a')]} onChanged={onChanged} /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: 'Still open' }))
    await waitFor(() => expect(h.toasts).toEqual([{ message: 'That did not save. Try again.', type: 'error' }]))
    expect(screen.getByTestId('still-open-prompt')).toBeInTheDocument()
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('"Close it" opens the usual close confirmation and answers nothing by itself', async () => {
    h.questions = [{ opportunity_id: 'a', reason: 'age', asked_at: '2026-12-10T07:45:00Z' }]
    render(<MemoryRouter><StillOpenPrompt recruiterId="club-1" open={[role('a')]} onChanged={() => undefined} /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: 'Close it' }))
    await waitFor(() => expect(screen.getByTestId('close-role-sheet')).toBeInTheDocument())
    expect(h.rpcCalls).toEqual([])
    expect(screen.getByTestId('still-open-prompt')).toBeInTheDocument()
  })
})

describe('where it sits', () => {
  const src = readFileSync(resolve(__dirname, '../components/club/ClubOpportunitiesScreen.tsx'), 'utf8')

  it('after the "applications are waiting" notice, on the Open segment only', () => {
    const waiting = src.indexOf('data-testid="club-waiting-notice"')
    const prompt = src.indexOf('<StillOpenPrompt')
    const outcome = src.indexOf('<RoleOutcomePrompt')
    expect(waiting).toBeGreaterThan(0)
    expect(prompt).toBeGreaterThan(waiting)
    expect(outcome).toBeGreaterThan(prompt)
    // Addendum 6: at most one prompt above the list. Waiting applications hold this one; this one holds the next.
    expect(src).toContain("const stillOpenHeld = shown !== 'open' || waitingShown")
    expect(src).toContain('const outcomeHeld = shown === \'drafts\' || waitingShown || (!stillOpenHeld && stillOpenShowing)')
    expect(src.slice(prompt, prompt + 260)).toContain('held={stillOpenHeld}')
    expect(src.slice(outcome, outcome + 200)).toContain('held={outcomeHeld}')
  })

  it('held: the card waits (nothing shown) and says so to the host; released, it shows', async () => {
    h.questions = [{ opportunity_id: 'a', reason: 'age', asked_at: '2026-12-10T07:45:00Z' }]
    const showing = vi.fn()
    const { rerender } = render(<MemoryRouter><StillOpenPrompt recruiterId="club-1" open={[role('a')]} onChanged={() => undefined} held onShowing={showing} /></MemoryRouter>)
    await waitFor(() => expect(showing).toHaveBeenCalledWith(false))
    expect(screen.queryByTestId('still-open-prompt')).toBeNull()
    rerender(<MemoryRouter><StillOpenPrompt recruiterId="club-1" open={[role('a')]} onChanged={() => undefined} held={false} onShowing={showing} /></MemoryRouter>)
    expect(await screen.findByTestId('still-open-prompt')).toBeTruthy()
    await waitFor(() => expect(showing).toHaveBeenLastCalledWith(true))
  })
})
