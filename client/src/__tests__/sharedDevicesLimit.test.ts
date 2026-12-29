import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const rpc = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase', () => ({ supabase: { rpc } }))
vi.mock('@/lib/sentryHelpers', () => ({ reportSupabaseError: vi.fn() }))

import { getSharedDevices, SHARED_DEVICES_LIMIT_MS } from '@/features/admin/api/portalApi'

describe('accounts that share a phone or a network', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers(); rpc.mockReset() })

  it('gives the figures when they arrive in time, and leaves no timer behind', async () => {
    rpc.mockResolvedValue({ data: { same_device: 1, network_only: 2 }, error: null })
    await expect(getSharedDevices()).resolves.toEqual({ same_device: 1, network_only: 2 })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('fails, never zero, when they take too long', async () => {
    rpc.mockReturnValue(new Promise(() => {}))
    const read = expect(getSharedDevices()).rejects.toThrow('too long')
    await vi.advanceTimersByTimeAsync(SHARED_DEVICES_LIMIT_MS)
    await read
  })
})
