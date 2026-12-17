/**
 * Finishing the classic set-up form (umpires, clubs on a desktop) keeps its own
 * destination. The refreshed profile already says "onboarded" before the form
 * navigates, so the page's already-onboarded redirect (Home) must stay out.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ navigate: vi.fn(), state: {} as Record<string, unknown>, rerender: () => {} }))
vi.mock('react-router-dom', async (load) => ({ ...(await load<typeof import('react-router-dom')>()), useNavigate: () => h.navigate }))
vi.mock('@/lib/trackDbEvent', () => ({ trackDbEvent: vi.fn(), consumeWallIntent: () => null }))
vi.mock('@/hooks/useCountries', () => ({ useCountries: () => ({ countries: [], loading: false, getCountryById: () => undefined }) }))
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => false }))
vi.mock('@/lib/supabase', () => {
  const row = { data: { id: 'u1' }, error: null }
  return {
    AUTH_STORAGE_KEY: 'hockia-auth',
    supabase: {
      auth: { refreshSession: async () => ({ error: null }), updateUser: async () => ({}) },
      rpc: async () => ({ data: null, error: null }),
      from: () => ({
        select: () => ({ eq: () => ({ maybeSingle: async () => row, single: async () => row }) }),
        update: () => ({ eq: async () => ({ error: null }) }),
      }),
      storage: { from: vi.fn() },
    },
  }
})
vi.mock('@/lib/auth', () => ({
  useAuthStore: Object.assign((sel?: (s: Record<string, unknown>) => unknown) => (sel ? sel(h.state) : h.state), { getState: () => h.state }),
}))
vi.mock('@/components/ClubClaimStep', () => ({ default: ({ onSkip }: { onSkip: () => void }) => <button type="button" onClick={onSkip}>skip claim</button> }))
vi.mock('@/lib/analytics', () => ({ trackOnboardingComplete: vi.fn(), trackOnboardingStart: vi.fn(), trackRoleSelected: vi.fn() }))
vi.mock('@/lib/attribution', () => ({ getAttributionState: () => null, submitSignupAttribution: vi.fn() }))
vi.mock('@/lib/profile', () => ({
  // The real one refetches: the store then holds the finished profile and the page renders again.
  invalidateProfile: vi.fn(async () => {
    h.state = { ...h.state, profile: { ...(h.state.profile as object), onboarding_completed: true } }
    act(() => h.rerender())
  }),
}))

import CompleteProfile from '@/pages/CompleteProfile'

beforeEach(() => {
  h.navigate.mockClear()
  sessionStorage.clear()
  localStorage.clear()
  h.state = {
    user: { id: 'u1', email: 'x@example.com', user_metadata: {} },
    profile: { id: 'u1', role: 'club', full_name: 'A Club', base_location: 'Cork', nationality_country_id: 1, contact_email: 'club@example.com', onboarding_completed: false },
    loading: false, profileStatus: 'loaded', fetchProfile: vi.fn(), setProfile: vi.fn(),
  }
})

const finish = async () => {
  const page = () => <MemoryRouter initialEntries={['/complete-profile']}><CompleteProfile /></MemoryRouter>
  const { rerender, container } = render(page())
  h.rerender = () => rerender(page())
  fireEvent.click(await screen.findByText('skip claim'))
  await waitFor(() => expect(container.querySelector('form')).not.toBeNull())
  fireEvent.submit(container.querySelector('form')!)
  await waitFor(() => expect(h.navigate).toHaveBeenCalled())
}

it('a new account opens its profile, not Home', async () => {
  await finish()
  expect(h.navigate.mock.calls).toEqual([['/dashboard/profile', { replace: true }]])
})

it('a destination saved before sign-up is kept', async () => {
  sessionStorage.setItem('hockia-redirect-after-login', '/opportunities/abc')
  await finish()
  expect(h.navigate.mock.calls).toEqual([['/opportunities/abc', { replace: true }]])
})
