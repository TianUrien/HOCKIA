import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi, afterEach } from 'vitest'

/**
 * Facebook accounts made with a phone number have no email, and Supabase
 * refuses to create the account ("Error getting user email from external
 * provider"). Retrying never helps, so the member is told why and offered
 * email sign-up (2026-11-09, before Facebook sign-in goes live).
 */
vi.mock('@/lib/supabase', () => ({
  AUTH_STORAGE_KEY: 'hockia-auth',
  supabase: { auth: { getSession: vi.fn(async () => ({ data: { session: null }, error: null })), onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })) } },
}))
vi.mock('@/lib/auth', () => {
  const state = { user: null, profile: null, loading: false, profileStatus: 'idle' }
  const useAuthStore = (sel?: (s: typeof state) => unknown) => (sel ? sel(state) : state)
  useAuthStore.getState = () => state
  useAuthStore.subscribe = () => () => {}
  return { useAuthStore, AUTH_STORAGE_KEY: 'hockia-auth' }
})
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), debug: vi.fn(), warn: vi.fn(), info: vi.fn() } }))
vi.mock('@/lib/sentryHelpers', () => ({ reportSupabaseError: vi.fn() }))

import { oauthErrorMessage, noEmailMessage, accountUnavailableMessage, isAccountUnavailable } from '@/lib/oauthErrorMessage'
import AuthCallback from '@/pages/AuthCallback'

// The message became a function (it follows the interface language); tests run in English.
const NO_EMAIL_MESSAGE = noEmailMessage()

describe('oauthErrorMessage', () => {
  it('names the missing email for the Supabase provider error', () => {
    expect(oauthErrorMessage('Error getting user email from external provider', 'x')).toBe(NO_EMAIL_MESSAGE)
  })
  it('keeps the fallback for anything else', () => {
    expect(oauthErrorMessage('access_denied', 'Sign-in failed. Please try again.')).toBe('Sign-in failed. Please try again.')
    expect(oauthErrorMessage(null, 'fallback')).toBe('fallback')
  })
})

describe('AuthCallback · Facebook account without email', () => {
  afterEach(() => { window.history.replaceState({}, '', '/') })

  it('says why and offers email sign-up instead of "Try Again"', async () => {
    window.history.replaceState({}, '', '/auth/callback#error=server_error&error_code=unexpected_failure&error_description=Error+getting+user+email+from+external+provider')
    render(<MemoryRouter initialEntries={['/auth/callback']}><AuthCallback /></MemoryRouter>)
    expect(await screen.findByTestId('auth-no-email')).toBeInTheDocument()
    expect(screen.getByText(NO_EMAIL_MESSAGE)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign up with email' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try Again' })).not.toBeInTheDocument()
  })

  it('also reads the error from the query string', async () => {
    window.history.replaceState({}, '', '/auth/callback?error=server_error&error_description=Error+getting+user+email+from+external+provider')
    render(<MemoryRouter initialEntries={['/auth/callback']}><AuthCallback /></MemoryRouter>)
    expect(await screen.findByTestId('auth-no-email')).toBeInTheDocument()
  })
})

/**
 * A frozen under-18 account (or a blocked one) gets "User is banned" from
 * Supabase. "Sign-in failed. Please try again." made members retry in a loop
 * (2026-11-22); they are told the account is closed and where to go.
 */
describe('closed account (User is banned)', () => {
  afterEach(() => { window.history.replaceState({}, '', '/') })

  it('recognises the Supabase answer and its error code', () => {
    expect(isAccountUnavailable('User is banned')).toBe(true)
    expect(isAccountUnavailable('user_banned')).toBe(true)
    expect(isAccountUnavailable('access_denied')).toBe(false)
    expect(isAccountUnavailable(null)).toBe(false)
  })

  it('says the account is closed instead of "try again"', () => {
    expect(oauthErrorMessage('User is banned', 'Sign-in failed. Please try again.')).toBe(accountUnavailableMessage())
    // One message for every closed account: it never guesses the reason.
    expect(accountUnavailableMessage()).toMatch(/team@inhockia\.com/)
    expect(accountUnavailableMessage()).not.toMatch(/18/)
  })

  it('AuthCallback goes back to sign in and offers the juniors waitlist, not "Try Again"', async () => {
    window.history.replaceState({}, '', '/auth/callback?error=access_denied&error_code=user_banned&error_description=User+is+banned')
    render(<MemoryRouter initialEntries={['/auth/callback']}><AuthCallback /></MemoryRouter>)
    expect(await screen.findByTestId('auth-account-unavailable')).toBeInTheDocument()
    expect(screen.getByText(accountUnavailableMessage())).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Under 18? Join the Juniors waitlist' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try Again' })).not.toBeInTheDocument()
  })
})

/**
 * Email links work once. A mail security scanner can open the confirmation
 * link before the member does (2026-12-06): the account is confirmed, the
 * link is spent, and "Verification Error / Try Again" sent the member round
 * in a loop. They are told to sign in instead.
 */
describe('AuthCallback with a spent email link (otp_expired)', () => {
  afterEach(() => { window.history.replaceState({}, '', '/') })

  it('sends the member to sign in instead of "Try Again"', async () => {
    window.history.replaceState({}, '', '/auth/callback#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired')
    render(<MemoryRouter initialEntries={['/auth/callback']}><AuthCallback /></MemoryRouter>)
    expect(await screen.findByTestId('auth-link-spent')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'This link was already used' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try Again' })).not.toBeInTheDocument()
    expect(screen.queryByText('Verification Error')).not.toBeInTheDocument()
  })

  it('also reads the code from the query string', async () => {
    window.history.replaceState({}, '', '/auth/callback?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired')
    render(<MemoryRouter initialEntries={['/auth/callback']}><AuthCallback /></MemoryRouter>)
    expect(await screen.findByTestId('auth-link-spent')).toBeInTheDocument()
  })

  it('keeps the general error screen for other failures', async () => {
    window.history.replaceState({}, '', '/auth/callback#error=access_denied&error_code=bad_oauth_state&error_description=Something+else')
    render(<MemoryRouter initialEntries={['/auth/callback']}><AuthCallback /></MemoryRouter>)
    expect(await screen.findByText('Verification Error')).toBeInTheDocument()
    expect(screen.queryByTestId('auth-link-spent')).not.toBeInTheDocument()
  })
})
