import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

// After applying through Hockia AI, only a player without a highlights video
// is asked for one (founder, 2026-12-16).
const h = vi.hoisted(() => ({ profile: {} as Record<string, unknown> }))
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/auth', () => ({ useAuthStore: (sel: (s: unknown) => unknown) => sel({ user: { id: 'u1' }, profile: h.profile }) }))
vi.mock('@/hooks/useCountries', () => ({ useCountries: () => ({ countries: [] }), isEuCountryCode: () => false }))
vi.mock('@/lib/applyDraft', () => ({ AVAILABILITY_LABELS: {}, loadApplyDraft: async () => ({ kind: 'draft', note: 'Hi', byAi: false, vacancy: { id: 'o1', title: 'Role', position: null, opportunity_type: 'player' } }) }))
vi.mock('@/lib/applyRoleMatch', () => ({ applyRoleMismatch: () => null }))
vi.mock('@/lib/opportunityEligibility', () => ({ checkOpportunityEligibility: () => ({ eligible: true }) }))
vi.mock('@/lib/submitApplication', () => ({ submitApplication: async () => ({ ok: true }) }))
vi.mock('@/lib/aiChats', () => ({ recordAiAction: vi.fn() }))
vi.mock('@/lib/trackDbEvent', () => ({ trackDbEvent: vi.fn() }))
vi.mock('@/lib/haptics', () => ({ hapticSuccess: vi.fn() }))
import { ApplyFlow } from '@/components/hockiaAi/ApplyFlow'

const apply = async (profile: Record<string, unknown>) => {
  h.profile = profile
  render(<MemoryRouter><ApplyFlow target={{ id: 'o1', title: 'Role', organization: 'Club', logoUrl: null }} onFindSimilar={vi.fn()} onAddVideo={vi.fn()} onClose={vi.fn()} /></MemoryRouter>)
  fireEvent.click(await screen.findByTestId('apply-send'))
  await screen.findByTestId('apply-sent')
  expect(screen.getByTestId('apply-chip-similar')).toBeTruthy()
}

describe('after applying with Hockia AI', () => {
  it('a player without a video is asked for one', async () => {
    await apply({ role: 'player', highlight_video_url: null })
    expect(screen.getByTestId('apply-chip-video')).toBeTruthy()
    expect(screen.getByText(/want to add a highlights video/)).toBeTruthy()
  })
  it.each([
    ['a coach', { role: 'coach', highlight_video_url: null }],
    ['a player who has one', { role: 'player', highlight_video_url: 'https://youtu.be/x' }],
  ])('%s is offered similar opportunities instead', async (_who, profile) => {
    await apply(profile)
    expect(screen.queryByTestId('apply-chip-video')).toBeNull()
    expect(screen.getByText(/look for similar opportunities/)).toBeTruthy()
  })
})
