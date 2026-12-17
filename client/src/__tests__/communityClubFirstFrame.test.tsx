/**
 * A recruiter opening Community never reads "Not set" while the recruiting
 * context is still on its way, and the wait has an end (2026-12-17).
 */
import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const answer = vi.hoisted(() => ({ order: vi.fn() }))
vi.mock('@/lib/supabase', () => ({
  supabase: { from: () => ({ select: () => ({ eq: () => ({ order: () => ({ order: answer.order }) }) }) }) },
}))
vi.mock('@/lib/sentryHelpers', () => ({ reportSupabaseError: vi.fn() }))

import { useRecruitingContextStore } from '@/hooks/useRecruitingContext'
import { RankedForPill } from '@/components/club/RankedForPill'
import { readScopeHint, readScopeLine, writeScopeHint, writeScopeLine } from '@/lib/communityScopeHint'

const store = () => useRecruitingContextStore.getState()
const reset = () => { store().setViewer(null, null); store().setViewer('club-1', 'club') }

describe('the first read of the recruiting context', () => {
  beforeEach(() => { vi.useFakeTimers(); reset() })
  afterEach(() => { vi.useRealTimers(); answer.order.mockReset() })

  it('is answered when the rows are in', async () => {
    answer.order.mockResolvedValue({ data: [], error: null })
    expect(store().answeredFor).toBeNull()
    await store().ensureFetched()
    expect(store().answeredFor).toBe('club-1')
  })

  it('is answered when it fails', async () => {
    answer.order.mockResolvedValue({ data: null, error: { message: 'boom' } })
    await store().ensureFetched()
    expect(store().answeredFor).toBe('club-1')
  })

  it('stops holding the screen after 3 s, and never for the next account', async () => {
    answer.order.mockReturnValue(new Promise(() => {}))
    void store().ensureFetched()
    await vi.advanceTimersByTimeAsync(2900)
    expect(store().answeredFor).toBeNull()
    await vi.advanceTimersByTimeAsync(200)
    expect(store().answeredFor).toBe('club-1')

    reset()
    void store().ensureFetched()
    store().setViewer('club-2', 'club')
    await vi.advanceTimersByTimeAsync(4000)
    expect(store().answeredFor).toBeNull()
  })
})

describe('the Ranked for pill', () => {
  it('shows a shape while the context is read, then its name', () => {
    const view = render(<RankedForPill pending label="Not set" onClick={vi.fn()} />)
    expect(screen.queryByText('Not set')).toBeNull()
    expect(screen.getByTestId('ranked-for-pill')).toBeDisabled()
    view.rerender(<RankedForPill label="Forward" onClick={vi.fn()} />)
    expect(screen.getByText('Forward')).toBeInTheDocument()
    expect(screen.getByTestId('ranked-for-pill')).toBeEnabled()
  })
})

describe('the layout Community had last time', () => {
  it('is kept per account and per tab', () => {
    writeScopeHint('a', 'all', 'player')
    expect(readScopeHint('a', 'all')).toBe('player')
    expect(readScopeHint('a', 'coaches')).toBeNull()
    writeScopeLine('a', 'all', "men's players in Europe")
    expect(readScopeLine('a', 'all')).toBe("men's players in Europe")
    expect(readScopeLine('b', 'all')).toBeNull()
    expect(readScopeLine(null, 'all')).toBeNull()
    expect(readScopeHint('b', 'all')).toBeNull()
    localStorage.setItem('hockia.communityScope.a.all', 'other')
    expect(readScopeHint('a', 'all')).toBeNull()
  })
})
