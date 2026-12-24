import { describe, it, expect, vi, beforeEach } from 'vitest'

const rpc = vi.fn()
const runtime = vi.fn(() => 'web')

vi.mock('@/lib/supabase', () => ({ supabase: { rpc: (...args: unknown[]) => rpc(...args) } }))
vi.mock('@/lib/appVersion', () => ({ getRuntimePlatform: () => runtime() }))
vi.mock('@/lib/detectPlatform', () => ({ detectPlatform: () => 'ios' }))

import { trackUserDevice, deviceSurface, resetDeviceTrackingForTests } from '@/lib/trackUserDevice'

const KEY = 'hockia-device-tracked'
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('trackUserDevice', () => {
  beforeEach(() => {
    rpc.mockReset()
    runtime.mockReturnValue('web')
    sessionStorage.clear()
    resetDeviceTrackingForTests()
  })

  it('sends platform and surface, and marks the session only after a call that worked', async () => {
    rpc.mockResolvedValue({ error: null })
    trackUserDevice('user-1')
    await flush()
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(rpc).toHaveBeenCalledWith('track_user_device', expect.objectContaining({
      p_platform: 'ios', p_surface: 'browser', p_is_pwa: false,
    }))
    expect(sessionStorage.getItem(KEY)).toBe('user-1')
  })

  it('does not mark the session when the database answers with an error, and retries later', async () => {
    rpc.mockResolvedValueOnce({ error: { code: '23503' } })
    trackUserDevice('user-1')
    await flush()
    expect(sessionStorage.getItem(KEY)).toBeNull()

    rpc.mockResolvedValueOnce({ error: null })
    trackUserDevice('user-1')
    await flush()
    expect(rpc).toHaveBeenCalledTimes(2)
    expect(sessionStorage.getItem(KEY)).toBe('user-1')
  })

  it('does not mark the session when the request itself fails', async () => {
    rpc.mockRejectedValueOnce(new Error('offline'))
    trackUserDevice('user-1')
    await flush()
    expect(sessionStorage.getItem(KEY)).toBeNull()
  })

  it('falls back to the three-argument call when the database does not know the surface yet', async () => {
    rpc.mockResolvedValueOnce({ error: { code: 'PGRST202' } }).mockResolvedValueOnce({ error: null })
    trackUserDevice('user-1')
    await flush()
    expect(rpc).toHaveBeenCalledTimes(2)
    expect(rpc.mock.calls[1][1]).not.toHaveProperty('p_surface')
    expect(sessionStorage.getItem(KEY)).toBe('user-1')
  })

  it('tracks once per member: the same member is skipped, a second member is recorded', async () => {
    rpc.mockResolvedValue({ error: null })
    trackUserDevice('user-1')
    await flush()
    trackUserDevice('user-1')
    await flush()
    expect(rpc).toHaveBeenCalledTimes(1)

    trackUserDevice('user-2')
    await flush()
    expect(rpc).toHaveBeenCalledTimes(2)
    expect(sessionStorage.getItem(KEY)).toBe('user-2')
  })

  it('makes one call when two auth events arrive together', async () => {
    rpc.mockResolvedValue({ error: null })
    trackUserDevice('user-1')
    trackUserDevice('user-1')
    await flush()
    expect(rpc).toHaveBeenCalledTimes(1)
  })

  it('does nothing without a member id', async () => {
    trackUserDevice('')
    await flush()
    expect(rpc).not.toHaveBeenCalled()
  })

  it('names the surface from the runtime, never from the user agent', () => {
    runtime.mockReturnValue('ios-native')
    expect(deviceSurface()).toBe('app')
    runtime.mockReturnValue('android-native')
    expect(deviceSurface()).toBe('app')
    runtime.mockReturnValue('pwa')
    expect(deviceSurface()).toBe('installed_web')
    runtime.mockReturnValue('web')
    expect(deviceSurface()).toBe('browser')
  })
})
