import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'

/** The server holds shared storage by the length the app sends. */
const m = vi.hoisted(() => ({ invoke: vi.fn(), duration: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke: m.invoke } } }))
vi.mock('@/lib/logger', () => ({ logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() } }))
vi.mock('@/lib/imageOptimization', () => ({ getVideoDuration: m.duration }))

import { useNativeVideoUpload } from '@/hooks/useNativeVideoUpload'

const file = new File(['x'], 'match.mp4', { type: 'video/mp4' })
const start = async () => {
  const { result } = renderHook(() => useNativeVideoUpload())
  await act(async () => { await result.current.upload(file, { title: 'Match', kind: 'full_match' }) })
  return m.invoke.mock.calls[0][1].body
}

describe('native video upload', () => {
  beforeEach(() => { vi.clearAllMocks(); m.invoke.mockResolvedValue({ data: null, error: new Error('stop here') }) })
  afterEach(() => { vi.useRealTimers() })

  it('sends the length of the video', async () => {
    m.duration.mockResolvedValue(50.4)
    expect(await start()).toMatchObject({ durationSeconds: 50.4, fileSize: 1, kind: 'full_match' })
  })

  it('still uploads when the phone cannot read the length', async () => {
    m.duration.mockRejectedValue(new Error('no metadata'))
    expect((await start()).durationSeconds).toBeUndefined()
  })

  it('does not wait for ever for it', async () => {
    vi.useFakeTimers()
    m.duration.mockReturnValue(new Promise(() => {}))
    const { result } = renderHook(() => useNativeVideoUpload())
    act(() => { void result.current.upload(file, { title: 'Match' }) })
    // The reader is loaded on demand: the clock moves only once it is waiting.
    await vi.waitFor(() => expect(m.duration).toHaveBeenCalledTimes(1))
    expect(m.invoke).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(3100) })
    expect(m.invoke).toHaveBeenCalledTimes(1)
  })
})
