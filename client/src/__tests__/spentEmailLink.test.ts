import { describe, expect, it, vi } from 'vitest'
import { rerouteSpentEmailLink, spentEmailLinkPath } from '@/lib/spentEmailLink'

/**
 * A spent email link whose return address Supabase does not accept falls
 * back to the home page with the error in the address. The landing page
 * ignored it (staging, 2026-12-07); it is now sent to /auth/callback, which
 * explains it.
 */
const SPENT = '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired&sb='

describe('spentEmailLinkPath', () => {
  it('sends a spent link on the home page to the callback, error included', () => {
    expect(spentEmailLinkPath({ pathname: '/', search: '', hash: SPENT })).toBe(`/auth/callback${SPENT}`)
  })

  it('reads the code from the query string too', () => {
    const search = '?error=access_denied&error_code=otp_expired'
    expect(spentEmailLinkPath({ pathname: '/', search, hash: '' })).toBe(`/auth/callback${search}`)
  })

  it('leaves the home page alone without that code', () => {
    expect(spentEmailLinkPath({ pathname: '/', search: '', hash: '' })).toBeNull()
    expect(spentEmailLinkPath({ pathname: '/', search: '?ref=club', hash: '#opportunities' })).toBeNull()
    expect(spentEmailLinkPath({ pathname: '/', search: '', hash: '#error=access_denied&error_code=user_banned' })).toBeNull()
    expect(spentEmailLinkPath({ pathname: '/', search: '', hash: '#access_token=abc&type=magiclink' })).toBeNull()
  })

  it('leaves other pages to their own messages', () => {
    expect(spentEmailLinkPath({ pathname: '/auth/callback', search: '', hash: SPENT })).toBeNull()
    expect(spentEmailLinkPath({ pathname: '/reset-password', search: '', hash: SPENT })).toBeNull()
    expect(spentEmailLinkPath({ pathname: '/email-action', search: '', hash: SPENT })).toBeNull()
  })
})

describe('rerouteSpentEmailLink', () => {
  it('replaces the address once and keeps the history length', () => {
    const replaceState = vi.fn()
    const win = { location: { pathname: '/', search: '', hash: SPENT }, history: { replaceState } } as unknown as Pick<Window, 'location' | 'history'>
    expect(rerouteSpentEmailLink(win)).toBe(true)
    expect(replaceState).toHaveBeenCalledExactlyOnceWith(null, '', `/auth/callback${SPENT}`)
  })

  it('does nothing on an ordinary arrival', () => {
    const replaceState = vi.fn()
    const win = { location: { pathname: '/', search: '', hash: '' }, history: { replaceState } } as unknown as Pick<Window, 'location' | 'history'>
    expect(rerouteSpentEmailLink(win)).toBe(false)
    expect(replaceState).not.toHaveBeenCalled()
  })
})
