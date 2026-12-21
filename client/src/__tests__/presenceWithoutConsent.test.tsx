/** Someone who declined cookies and is in the chat must not get "unread messages" emails. */
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ rpc: vi.fn<(fn: string, args?: Record<string, unknown>) => Promise<{ error: null }>>(() => Promise.resolve({ error: null })), store: { user: { id: 'u1' } as object | null, profile: { id: 'u1' } as object | null } }))
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: m.rpc } }))
vi.mock('@/lib/auth', () => ({ useAuthStore: () => m.store }))

import { useEngagementTracking } from '@/hooks/useEngagementTracking'
import { saveConsent } from '@/lib/cookieConsent'

beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); sessionStorage.clear(); m.rpc.mockClear() })
afterEach(() => vi.useRealTimers())

const minutes = (n: number) => act(() => { for (let i = 0; i < n * 2; i++) { document.dispatchEvent(new Event('keydown')); vi.advanceTimersByTime(30_000) } })

it('a member who declined is still seen as here, at most every 2 minutes and with nothing stored', () => {
  saveConsent('declined')
  const { unmount } = renderHook(() => useEngagementTracking())
  minutes(4)
  expect(m.rpc).toHaveBeenCalledTimes(3)
  expect(m.rpc.mock.calls.every(([fn, args]) => fn === 'record_presence' && args === undefined)).toBe(true)
  expect(sessionStorage).toHaveLength(0)
  unmount()
})

it('time in the app is measured every 30 seconds only after a yes', () => {
  saveConsent('accepted')
  const { unmount } = renderHook(() => useEngagementTracking())
  minutes(1)
  expect(m.rpc).toHaveBeenCalledTimes(3)
  expect(m.rpc.mock.calls[0][0]).toBe('record_engagement_heartbeat')
  expect(sessionStorage.getItem('hockia_engagement_session_id')).toBeTruthy()
  unmount()
})
