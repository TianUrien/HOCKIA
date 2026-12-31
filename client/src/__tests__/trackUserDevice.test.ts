import { describe, it, expect, vi, beforeEach } from 'vitest'

const rpc = vi.fn()
const runtime = vi.fn(() => 'web')
const version = vi.fn(async (): Promise<{ version: string; build: string } | null> => null)

vi.mock('@/lib/supabase', () => ({ supabase: { rpc: (...args: unknown[]) => rpc(...args) } }))
vi.mock('@/lib/appVersion', () => ({ getRuntimePlatform: () => runtime(), getAppVersion: () => version() }))
vi.mock('@/lib/detectPlatform', () => ({ detectPlatform: () => 'ios' }))

import { trackUserDevice, deviceSurface, resetDeviceTrackingForTests } from '@/lib/trackUserDevice'

const KEY = 'hockia-device-tracked'
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('trackUserDevice', () => {
  beforeEach(() => {
    rpc.mockReset()
    runtime.mockReturnValue('web')
    version.mockResolvedValue(null)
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

  it('the native app sends its version; the browser never does', async () => {
    rpc.mockResolvedValue({ error: null })
    runtime.mockReturnValue('ios-native')
    version.mockResolvedValue({ version: ' 1.3.31 ', build: '48' })
    trackUserDevice('user-1')
    await flush()
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_surface: 'app', p_app_version: '1.3.31' })

    resetDeviceTrackingForTests()
    sessionStorage.clear()
    rpc.mockClear()
    runtime.mockReturnValue('web')
    trackUserDevice('user-1')
    await flush()
    expect(version).toHaveBeenCalledTimes(1)
    expect(rpc.mock.calls[0][1]).not.toHaveProperty('p_app_version')
  })

  it('a shell that cannot say its version still records the device', async () => {
    rpc.mockResolvedValue({ error: null })
    runtime.mockReturnValue('android-native')
    version.mockRejectedValueOnce(new Error('plugin missing'))
    trackUserDevice('user-1')
    await flush()
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_surface: 'app' })
    expect(rpc.mock.calls[0][1]).not.toHaveProperty('p_app_version')
    expect(sessionStorage.getItem(KEY)).toBe('user-1')
  })

  it('steps down one argument at a time when the database is older than the app', async () => {
    runtime.mockReturnValue('ios-native')
    version.mockResolvedValue({ version: '1.3.31', build: '48' })
    rpc.mockResolvedValueOnce({ error: { code: 'PGRST202' } })
      .mockResolvedValueOnce({ error: { code: 'PGRST202' } })
      .mockResolvedValueOnce({ error: null })
    trackUserDevice('user-1')
    await flush()
    expect(rpc).toHaveBeenCalledTimes(3)
    expect(rpc.mock.calls[1][1]).toHaveProperty('p_surface', 'app')
    expect(rpc.mock.calls[1][1]).not.toHaveProperty('p_app_version')
    expect(rpc.mock.calls[2][1]).not.toHaveProperty('p_surface')
    expect(sessionStorage.getItem(KEY)).toBe('user-1')
  })

  it('an error that is not "unknown function" is not retried with fewer arguments', async () => {
    runtime.mockReturnValue('ios-native')
    version.mockResolvedValue({ version: '1.3.31', build: '48' })
    rpc.mockResolvedValueOnce({ error: { code: '23503' } })
    trackUserDevice('user-1')
    await flush()
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(sessionStorage.getItem(KEY)).toBeNull()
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
