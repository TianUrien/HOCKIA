import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * A signed-in member starts on Home (founder 2026-12-17; it was their own
 * profile): email sign-in, the return from Google, Apple, Facebook or an email
 * link, and the website's front page. A saved destination wins. The launch of
 * the apps is in nativeWelcomeLaunch.test.tsx.
 */
const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  state: { user: { id: 'u1' }, profile: { id: 'u1', full_name: 'A Member' } as object | null, loading: false, profileStatus: 'loaded', profileFetchedAt: 1 },
}))
vi.mock('react-router-dom', async (load) => ({ ...(await load<typeof import('react-router-dom')>()), useNavigate: () => mocks.navigate }))
vi.mock('@/lib/supabase', () => ({
  AUTH_STORAGE_KEY: 'hockia-auth',
  supabase: {
    auth: {
      getSession: vi.fn(async () => ({ data: { session: { user: { id: 'u1' } } }, error: null })),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      updateUser: vi.fn(async () => ({})),
    },
    rpc: vi.fn(async () => ({ data: null, error: null })),
    from: vi.fn(),
  },
}))
vi.mock('@/lib/auth', () => {
  const useAuthStore = (sel?: (s: typeof mocks.state) => unknown) => (sel ? sel(mocks.state) : mocks.state)
  useAuthStore.getState = () => mocks.state
  useAuthStore.subscribe = () => () => {}
  return { useAuthStore, AUTH_STORAGE_KEY: 'hockia-auth' }
})
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), debug: vi.fn(), warn: vi.fn(), info: vi.fn() } }))
vi.mock('@/lib/trackDbEvent', () => ({ trackDbEvent: vi.fn() }))

import { signInPath } from '@/lib/redirectIntent'
import AuthScreen from '@/pages/AuthScreen'
import AuthCallback from '@/pages/AuthCallback'
import Landing from '@/pages/Landing'

const show = (path: string, page: React.ReactElement) => {
  window.history.replaceState({}, '', path)
  render(<MemoryRouter initialEntries={[path]}>{page}</MemoryRouter>)
}
const goes = (to: string) => waitFor(() => expect(mocks.navigate.mock.calls).toEqual([[to, { replace: true }]]))

describe('where a signed-in member starts', () => {
  beforeEach(() => {
    mocks.navigate.mockClear()
    sessionStorage.clear()
    mocks.state.profile = { id: 'u1', full_name: 'A Member' }
  })

  it('email sign-in opens Home', async () => { show('/signin', <AuthScreen />); await goes('/home') })
  it('never shows the empty form again once the member is in', () => {
    show('/signin', <AuthScreen />)
    expect(screen.getByTestId('page-spinner')).toBeInTheDocument()
    expect(screen.queryByLabelText('Email')).not.toBeInTheDocument()
  })
  it('email sign-in from a shared opportunity opens that opportunity', async () => { show('/signin?next=%2Fopportunities%2Fabc', <AuthScreen />); await goes('/opportunities/abc') })
  it('the sign-in buttons carry the page the visitor is on, never the front page or an auth screen', () => {
    expect(signInPath('/opportunities/abc')).toBe('/signin?next=%2Fopportunities%2Fabc')
    expect(signInPath('/community?tab=players')).toBe('/signin?next=%2Fcommunity%3Ftab%3Dplayers')
    expect(signInPath('/')).toBe('/signin')
    expect(signInPath('/signup')).toBe('/signin')
  })
  it('the return from Google, Apple, Facebook or an email link opens Home', async () => { show('/auth/callback', <AuthCallback />); await goes('/home') })
  it('that return opens the saved destination when there is one', async () => {
    sessionStorage.setItem('hockia-redirect-after-login', '/opportunities/abc')
    show('/auth/callback', <AuthCallback />)
    await goes('/opportunities/abc')
  })
  it("the website's front page opens Home, and Back does not return to it", async () => { show('/', <Landing />); await goes('/home') })
  it('an unfinished account still goes to Complete profile', async () => {
    mocks.state.profile = null
    show('/signin', <AuthScreen />)
    await goes('/complete-profile')
  })
})
