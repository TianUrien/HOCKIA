/**
 * Fault 54: the notifications switch in Settings holds still until this
 * device's state is known, and never stays locked when the check gets no
 * answer.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { PUSH_STATE_WAIT_MS, usePushStatePending } from '@/hooks/usePushStatePending'

const read = (p: string) => readFileSync(resolve(__dirname, p), 'utf-8')

describe('usePushStatePending', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('holds while the state is unknown and lets go the moment it is known', () => {
    const { result, rerender } = renderHook((p: { isSupported: boolean; isChecked: boolean }) => usePushStatePending(p), { initialProps: { isSupported: true, isChecked: false } })
    expect(result.current).toBe(true)
    rerender({ isSupported: true, isChecked: true })
    expect(result.current).toBe(false)
  })

  it('a state already known (remembered from earlier in the session) never holds', () => {
    const { result } = renderHook(() => usePushStatePending({ isSupported: true, isChecked: true }))
    expect(result.current).toBe(false)
  })

  it('a check that never answers does not lock the switch: it lets go after the wait', () => {
    const { result } = renderHook(() => usePushStatePending({ isSupported: true, isChecked: false }))
    act(() => { vi.advanceTimersByTime(PUSH_STATE_WAIT_MS - 1) })
    expect(result.current).toBe(true)
    act(() => { vi.advanceTimersByTime(1) })
    expect(result.current).toBe(false)
  })

  it('a device without notifications is not waiting for anything', () => {
    const { result } = renderHook(() => usePushStatePending({ isSupported: false, isChecked: false }))
    expect(result.current).toBe(false)
  })
})

describe('both Settings screens use it on the notifications switch', () => {
  it('phone: the switch is disabled while pending', () => {
    const src = read('../components/settings/SettingsMobile.tsx')
    expect(src).toContain('const pushPending = usePushStatePending(push)')
    expect(src).toContain("disabled={!push.isSupported || pushPending || push.loading || busy === 'notify_push'}")
  })

  it('desktop: the switch is disabled and dimmed while pending', () => {
    const src = read('../pages/SettingsPage.tsx')
    expect(src).toContain('const pushPending = usePushStatePending(push)')
    expect(src).toContain("disabled={!push.isSupported || push.permission === 'denied' || push.loading || pushPending}")
  })
})
