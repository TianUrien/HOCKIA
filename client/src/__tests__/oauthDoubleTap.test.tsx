/**
 * A second tap on a social sign-in button while the first sheet is still
 * opening is the same intent. It must not start a second sign-in: on iOS the
 * second browser is refused ("Unable to display URL", Sentry
 * JAVASCRIPT-REACT-F3) and the member saw a sign-in error over a sign-in that
 * was working. A deliberate retry after the window still starts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'

const mocks = vi.hoisted(() => ({ startOAuthSignIn: vi.fn(() => new Promise<void>(() => undefined)) }))

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }))
vi.mock('@/lib/oauthSignIn', () => ({ startOAuthSignIn: mocks.startOAuthSignIn }))
vi.mock('@/lib/analytics', () => ({ trackLogin: vi.fn(), trackSignUpStart: vi.fn(), trackEvent: vi.fn() }))
vi.mock('@/hooks/useFacebookLoginEnabled', () => ({ useFacebookLoginEnabled: () => false }))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), debug: vi.fn() } }))

import { OAUTH_RETAP_WINDOW_MS, OAuthButtons } from '@/components/auth/OAuthButtons'

describe('social sign-in ignores a quick second tap', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-12T10:00:00Z'))
    mocks.startOAuthSignIn.mockClear()
  })
  afterEach(() => { vi.useRealTimers() })

  it('two taps 1.2 s apart start one sign-in and show no error', () => {
    const onError = vi.fn()
    render(<OAuthButtons intent="signin" onError={onError} />)
    const apple = screen.getByRole('button', { name: /continue with apple/i })
    fireEvent.click(apple)
    vi.setSystemTime(new Date(Date.now() + 1200))
    fireEvent.click(apple)
    expect(mocks.startOAuthSignIn).toHaveBeenCalledTimes(1)
    expect(onError).not.toHaveBeenCalled()
  })

  it('a quick tap on the other provider is ignored too', () => {
    render(<OAuthButtons intent="signin" onError={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /continue with apple/i }))
    fireEvent.click(screen.getByRole('button', { name: /continue with google/i }))
    expect(mocks.startOAuthSignIn).toHaveBeenCalledTimes(1)
    expect(mocks.startOAuthSignIn).toHaveBeenCalledWith('apple')
  })

  it('a retry after the window starts again (the member closed the sheet)', () => {
    render(<OAuthButtons intent="signin" onError={vi.fn()} />)
    const apple = screen.getByRole('button', { name: /continue with apple/i })
    fireEvent.click(apple)
    vi.setSystemTime(new Date(Date.now() + OAUTH_RETAP_WINDOW_MS + 1))
    fireEvent.click(apple)
    expect(mocks.startOAuthSignIn).toHaveBeenCalledTimes(2)
  })
})
