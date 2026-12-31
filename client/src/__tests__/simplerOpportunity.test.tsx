import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const navigateMock = vi.fn()
vi.mock('react-router-dom', async (orig) => ({ ...(await orig<typeof import('react-router-dom')>()), useNavigate: () => navigateMock }))

// Records every write the screen makes.
const writes: { op: string; table: string; row?: Record<string, unknown> }[] = []
vi.mock('@/lib/supabase', () => {
  const from = (table: string) => {
    const chain: Record<string, unknown> = {}
    const done = Promise.resolve({ data: null, error: null })
    chain.select = () => chain
    chain.eq = () => Object.assign(Promise.resolve({ data: null, error: null }), chain)
    chain.maybeSingle = () => done
    chain.single = () => Promise.resolve({ data: { id: 'new-1' }, error: null })
    chain.insert = (row: Record<string, unknown>) => { writes.push({ op: 'insert', table, row }); return chain }
    chain.update = (row: Record<string, unknown>) => { writes.push({ op: 'update', table, row }); return chain }
    chain.delete = () => { writes.push({ op: 'delete', table }); return chain }
    return chain
  }
  return {
    supabase: {
      from,
      rpc: () => Promise.resolve({ data: null, error: null }),
      functions: { invoke: () => Promise.resolve({ data: null, error: null }) },
      storage: { from: () => ({ upload: vi.fn(), getPublicUrl: () => ({ data: { publicUrl: '' } }) }) },
    },
  }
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

import PostRoleScreen from '@/components/club/PostRoleScreen'

function renderNew() {
  return render(<MemoryRouter><PostRoleScreen draftId={null} /></MemoryRouter>)
}
const inserts = () => writes.filter((w) => w.op === 'insert' && w.table === 'opportunities')

beforeEach(() => { writes.length = 0; navigateMock.mockReset(); vi.useFakeTimers({ shouldAdvanceTime: true }) })
afterEach(() => { vi.useRealTimers() })

describe('Simpler opportunity on the phone (Create with Hockia AI, slice 2)', () => {
  it('step 1: who you are looking for, position and team chips, Add more detail; no Save draft button', () => {
    renderNew()
    expect(screen.getByRole('heading', { level: 1, name: 'Who are you looking for?' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Midfielder' })).toBeTruthy()
    expect(screen.getByText('Players outside this team can’t apply.')).toBeTruthy()
    expect(screen.getByTestId('post-role-more-detail').textContent).toContain('Title, level, skills, cover photo')
    expect(screen.queryByRole('button', { name: 'Save draft' })).toBeNull()
    // Title, level, skills and cover live under Add more detail.
    expect(screen.queryByLabelText('Title')).toBeNull()
    fireEvent.click(screen.getByTestId('post-role-more-detail'))
    expect(screen.getByRole('heading', { level: 1, name: 'More detail' })).toBeTruthy()
    expect(screen.getByLabelText('Title')).toBeTruthy()
    expect(screen.getByTestId('post-role-cover-preview')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Who are you looking for?' })).toBeTruthy()
  })

  it('coach: the role chips are the real coach roles, detail sub has no skills', () => {
    renderNew()
    fireEvent.click(screen.getByRole('radio', { name: 'Coach' }))
    expect(screen.getByRole('button', { name: 'Head coach' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Performance analyst' })).toBeTruthy()
    expect(screen.getByTestId('post-role-more-detail').textContent).toContain('Title, level, cover photo')
  })

  it('autosave: a change saves one draft row after a pause and shows Saved', async () => {
    renderNew()
    fireEvent.click(screen.getByRole('button', { name: 'Midfielder' }))
    expect(inserts()).toHaveLength(0)
    await act(async () => { await vi.advanceTimersByTimeAsync(1500) })
    expect(inserts()).toHaveLength(1)
    expect(inserts()[0].row?.status).toBe('draft')
    expect(screen.getByTestId('post-role-save-state').textContent).toBe('Saved')
    // The next change updates the same row: no second insert.
    fireEvent.click(screen.getByRole('button', { name: 'Women’s' }))
    await act(async () => { await vi.advanceTimersByTimeAsync(1500) })
    expect(inserts()).toHaveLength(1)
    expect(writes.some((w) => w.op === 'update' && w.row?.gender === 'Women')).toBe(true)
  })

  it('Cancel keeps the draft: it saves what is pending and leaves, with no dialog', async () => {
    renderNew()
    fireEvent.click(screen.getByRole('button', { name: 'Defender' }))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Cancel' })) })
    await act(async () => { await vi.advanceTimersByTimeAsync(10) })
    expect(inserts()).toHaveLength(1)
    expect(navigateMock).toHaveBeenCalledWith('/opportunities', { state: { highlight: 'new-1' } })
    expect(screen.queryByText('Save draft')).toBeNull()
  })

  it('steps 2 and 3: the offer, then the check with "What is a must?" from filled criteria only', async () => {
    renderNew()
    fireEvent.click(screen.getByRole('button', { name: 'Midfielder' }))
    fireEvent.click(screen.getByRole('button', { name: 'Women’s' }))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByRole('heading', { level: 1, name: 'What do you offer?' })).toBeTruthy()
    expect(screen.getByTestId('post-role-where')).toBeTruthy()
    expect(screen.getByText('What is included')).toBeTruthy()
    // Immediately is a set value: ink, not placeholder grey.
    expect(screen.getByTestId('post-role-starts').className).toContain('text-ink-1')
    fireEvent.click(screen.getByRole('button', { name: 'Housing' }))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Check and post' })).toBeTruthy()
    expect(screen.getByTestId('post-role-summary').textContent).toContain('Midfielder')
    expect(screen.getByTestId('post-role-summary').textContent).toContain('Housing')
    expect(screen.getByTestId('post-role-summary').textContent).toContain('Melbourne, Australia. Starts immediately.')
    // Location has a value, so it is offered as a must.
    expect(screen.getByTestId('must-location').getAttribute('aria-pressed')).toBe('false')
    // Position is a must by default; pay, level, skills and start are not offered (no value).
    expect(screen.getByTestId('must-position').getAttribute('aria-pressed')).toBe('true')
    expect(screen.queryByTestId('must-pay')).toBeNull()
    expect(screen.queryByTestId('must-start')).toBeNull()
    expect(screen.getByTestId('post-role-must').textContent).toContain('It never hides anyone.')
    expect(screen.getByTestId('post-role-must').textContent).toContain('Add pay, level, or skills in step 1 or 2')
    expect(screen.getByTestId('post-role-draft-ai').textContent).toBe('Draft it with Hockia AI')
    expect(screen.getByRole('button', { name: 'Post opportunity' })).toBeTruthy()
    fireEvent.click(screen.getByTestId('must-position'))
    expect(screen.getByTestId('must-position').getAttribute('aria-pressed')).toBe('false')
  })

  it('posting while an autosave is creating the row posts that row, never a second one', async () => {
    renderNew()
    fireEvent.click(screen.getByRole('button', { name: 'Midfielder' }))
    fireEvent.click(screen.getByRole('button', { name: 'Women’s' }))
    await act(async () => { await vi.advanceTimersByTimeAsync(1500) })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    // The last step ignores taps for a moment after it appears (fault 94).
    await act(async () => { await vi.advanceTimersByTimeAsync(700) })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Post opportunity' })) })
    await act(async () => { await vi.advanceTimersByTimeAsync(10) })
    expect(inserts()).toHaveLength(1)
    expect(writes.some((w) => w.op === 'update' && w.row?.status === 'open')).toBe(true)
  })

  it('two quick taps on "Continue" stop at the last step and publish nothing (fault 94)', async () => {
    renderNew()
    fireEvent.click(screen.getByRole('button', { name: 'Midfielder' }))
    fireEvent.click(screen.getByRole('button', { name: 'Women’s' }))
    await act(async () => { await vi.advanceTimersByTimeAsync(1500) })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await act(async () => { await vi.advanceTimersByTimeAsync(400) })
    // Two taps in a row on step 2: the second lands on "Post opportunity", same place.
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Post opportunity' })) })
    await act(async () => { await vi.advanceTimersByTimeAsync(600) })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Post opportunity' })) })
    await act(async () => { await vi.advanceTimersByTimeAsync(10) })
    expect(screen.getByRole('button', { name: 'Post opportunity' })).toBeTruthy()
    expect(writes.some((w) => w.row?.status === 'open')).toBe(false)
    // After the pause the same button publishes.
    await act(async () => { await vi.advanceTimersByTimeAsync(100) })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Post opportunity' })) })
    await act(async () => { await vi.advanceTimersByTimeAsync(10) })
    expect(writes.some((w) => w.op === 'update' && w.row?.status === 'open')).toBe(true)
  })
})
