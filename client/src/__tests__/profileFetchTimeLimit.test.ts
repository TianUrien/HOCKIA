import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** A profile request that never answers ends like one that fails, so the sign-in loader cannot stay forever. */
const single = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase', () => ({
  AUTH_STORAGE_KEY: 'hockia-auth',
  supabase: {
    auth: { onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })) },
    from: vi.fn(() => ({ select: () => ({ eq: () => ({ single }) }) })),
    rpc: vi.fn(async () => ({ data: null, error: null })),
  },
}))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), debug: vi.fn(), warn: vi.fn(), info: vi.fn() } }))

import { PROFILE_FETCH_LIMIT_MS, useAuthStore } from '@/lib/auth'

describe('the profile request has a time limit', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    useAuthStore.setState({ profile: null, profileStatus: 'idle' })
  })
  afterEach(() => vi.useRealTimers())

  it('a request that never answers ends in the error state, and a retry can then succeed', async () => {
    single.mockReturnValueOnce(new Promise(() => {}))
    const first = useAuthStore.getState().fetchProfile('u1')
    await vi.advanceTimersByTimeAsync(PROFILE_FETCH_LIMIT_MS - 1)
    expect(useAuthStore.getState().profileStatus).toBe('fetching')
    await vi.advanceTimersByTimeAsync(1)
    await first
    expect(useAuthStore.getState().profileStatus).toBe('error')

    single.mockResolvedValueOnce({ data: { id: 'u1', role: 'player', full_name: 'A Member' }, error: null })
    await useAuthStore.getState().fetchProfile('u1', { force: true })
    expect(useAuthStore.getState().profileStatus).toBe('loaded')
  })
})
