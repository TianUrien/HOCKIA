/**
 * Nav v2 slice 2 (decision 8): Activity shows at most two "what needs you"
 * cards, then "Show N more" opens the rest.
 */
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

const steps = ['a', 'b', 'c', 'd'].map((key) => ({ key, title: `Step ${key}`, subtitle: null, visual: { kind: 'icon', icon: 'user' }, to: '/x' }))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/auth', () => ({ useAuthStore: (pick: (s: unknown) => unknown) => pick({ profile: { id: 'me', role: 'club' } }) }))
vi.mock('@/components/home/v1/useNextStep', () => ({
  useNextStep: () => ({ steps, loading: false, run: vi.fn(), dismiss: vi.fn(), markDone: vi.fn() }),
}))
vi.mock('@/hooks/useWeeklyVisibility', () => ({ useWeeklyVisibility: () => ({ visibility: null }) }))
vi.mock('@/hooks/useYourWeek', () => ({ useWeekViewers: () => ({ viewers: [], loading: false }) }))
vi.mock('@/hooks/useTrustedReferences', () => ({ useTrustedReferences: () => ({ acceptedReferences: [] }) }))
vi.mock('@/lib/pulseWeek', () => ({ referenceArrivedThisWeek: () => null }))
vi.mock('@/lib/trackDbEvent', () => ({ trackDbEvent: vi.fn() }))
vi.mock('@/lib/homeInstrumentation', () => ({ trackNextStepAction: vi.fn() }))

import { ActivityCards } from '@/components/pulse/ActivityCards'

const renderCards = (cap?: number) => render(<MemoryRouter><ActivityCards cap={cap} /></MemoryRouter>)

describe('Activity cards cap', () => {
  it('shows two cards and "Show 2 more", which opens the rest', async () => {
    renderCards(2)
    expect(screen.getByText('Step a')).toBeInTheDocument()
    expect(screen.getByText('Step b')).toBeInTheDocument()
    expect(screen.queryByText('Step c')).toBeNull()
    await userEvent.click(screen.getByTestId('activity-cards-more'))
    expect(screen.getByText('Step d')).toBeInTheDocument()
    expect(screen.queryByTestId('activity-cards-more')).toBeNull()
  })

  it('no cap: every card, no button', () => {
    renderCards()
    expect(screen.getByText('Step d')).toBeInTheDocument()
    expect(screen.queryByTestId('activity-cards-more')).toBeNull()
  })
})
