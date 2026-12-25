import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const signOut = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase', () => ({ supabase: { auth: { signOut } } }))

const answer = (body: string) => new Response(body, { status: 403 })

describe('an account blocked while the app is open', () => {
  const replace = vi.fn()
  beforeEach(() => {
    vi.resetModules(); signOut.mockReset().mockResolvedValue({ error: null }); replace.mockReset()
    vi.stubGlobal('location', { ...window.location, replace })
  })
  afterEach(() => { vi.unstubAllGlobals() })

  it('is signed out once and reads the closed-account message', async () => {
    const { onForbidden, ACCOUNT_CLOSED_URL } = await import('@/lib/accountBlocked')
    await Promise.all([onForbidden(answer('{"code":"account_blocked"}')), onForbidden(answer('{"code":"account_blocked"}'))])
    expect(signOut).toHaveBeenCalledTimes(1)
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(replace).toHaveBeenCalledWith(ACCOUNT_CLOSED_URL)
  })
  it('leaves even when the sign-out fails', async () => {
    signOut.mockRejectedValue(new Error('offline'))
    const { onForbidden } = await import('@/lib/accountBlocked')
    await onForbidden(answer('{"code":"account_blocked"}')).catch(() => {})
    expect(replace).toHaveBeenCalledTimes(1)
  })
  it('any other 403 changes nothing', async () => {
    const { onForbidden } = await import('@/lib/accountBlocked')
    await onForbidden(answer('{"code":"42501"}'))
    await onForbidden(answer('not json'))
    await onForbidden(answer('null'))
    expect(signOut).not.toHaveBeenCalled()
    expect(replace).not.toHaveBeenCalled()
  })
})
