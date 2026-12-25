/** The link that adds an email, opened twice or too late: a member who signs in with Apple has no password (design 2026-12-25). */
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase', () => ({ AUTH_STORAGE_KEY: 'hockia-auth', supabase: { rpc: vi.fn(async () => ({ data: null, error: null })), auth: {
  getSession: vi.fn(async () => ({ data: { session: null }, error: null })),
  onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
} } }))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() } }))

import AuthCallback from '@/pages/AuthCallback'

const open = (search: string) => {
  window.history.replaceState(null, '', `/auth/callback${search}#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired`)
  render(<MemoryRouter initialEntries={[`/auth/callback${search}`]}><AuthCallback /></MemoryRouter>)
}
afterEach(() => window.history.replaceState(null, '', '/'))

describe('a used or expired link', () => {
  it('from "Add your email" goes back to Hockia, with no word about a password', async () => {
    open('?link=email')
    expect(await screen.findByText('This link was already used')).toBeTruthy()
    expect(screen.getByText(/send a new link/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Open Hockia' })).toBeTruthy()
    expect(screen.queryByText(/password/)).toBeNull()
  })

  it('from sign-up still says how to sign in', async () => {
    open('')
    expect(await screen.findByText(/sign in with your email and password/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy()
  })
})
