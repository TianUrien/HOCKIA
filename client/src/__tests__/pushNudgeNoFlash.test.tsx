/**
 * The Inbox reminder "Turn on notifications" must not flash (founder, on a
 * staging iPhone, 2026-12-22): the Inbox is rebuilt on every return from a
 * chat, the hook started each time from "not subscribed", and the row showed
 * for a few frames before the check hid it, so the list jumped.
 *
 * Rule: nothing is shown until this device's state is known, and what was
 * found is remembered for the life of the app, so a rebuilt screen starts from
 * the answer. A failed read never turns a subscribed phone into an unsubscribed
 * one.
 */
import { act, render, renderHook, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  user: { id: 'u-0' } as { id: string } | null,
  receive: 'granted' as string,
  rows: [{ id: 'row' }] as { id: string }[] | null,
  error: null as { message: string } | null,
  release: null as null | (() => void),
  reads: 0,
}))

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true, getPlatform: () => 'ios' },
}))
vi.mock('@capacitor/push-notifications', () => ({
  PushNotifications: { checkPermissions: async () => ({ receive: h.receive }) },
}))
vi.mock('@/lib/isNative', () => ({ IS_NATIVE: true }))
vi.mock('@/lib/auth', () => ({ useAuthStore: () => ({ user: h.user }) }))
vi.mock('@/lib/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('@/lib/nativePush', () => ({
  forgetNativePushToken: vi.fn(),
  registerNativePushToken: vi.fn(async () => 'token'),
  saveNativePushToken: vi.fn(async () => {}),
}))
vi.mock('@/lib/analytics', () => ({ trackPushSubscribe: vi.fn() }))
vi.mock('@/lib/supabase', () => {
  const chain: Record<string, unknown> = {}
  for (const k of ['select', 'eq', 'not', 'delete']) chain[k] = () => chain
  // The stored-token read answers only when the test lets it, so the frames
  // before the answer can be looked at.
  chain.limit = () => new Promise((resolve) => {
    h.reads += 1
    const answer = () => resolve({ data: h.error ? null : h.rows, error: h.error })
    if (h.release === null) h.release = answer
    else answer()
  })
  return { supabase: { from: () => chain } }
})

import { PushNudgeRow } from '@/components/inbox/PushNudgeRow'
import { usePushSubscription } from '@/hooks/usePushSubscription'

const ROW = 'inbox-push-nudge'
let n = 0
/** A new member per test: what the hook remembers is kept per member. */
const freshMember = () => { n += 1; h.user = { id: `u-${n}` } }
/** Hold the stored-token read until `answer()`. */
const hold = () => { h.release = null }
const answer = async () => {
  await waitFor(() => expect(h.release).toBeTypeOf('function'))
  await act(async () => { h.release?.() })
}
const immediate = () => { h.release = () => {} }

beforeEach(() => {
  freshMember()
  h.receive = 'granted'
  h.rows = [{ id: 'row' }]
  h.error = null
  h.reads = 0
  hold()
})

describe('Inbox notifications reminder', () => {
  it('shows nothing while the first check runs, and nothing after, on a subscribed phone', async () => {
    render(<PushNudgeRow />)
    expect(screen.queryByTestId(ROW)).toBeNull()
    await answer()
    expect(screen.queryByTestId(ROW)).toBeNull()
  })

  it('shows the reminder once the check says this phone is not subscribed', async () => {
    h.rows = []
    render(<PushNudgeRow />)
    expect(screen.queryByTestId(ROW)).toBeNull()
    await answer()
    expect(await screen.findByTestId(ROW)).toBeTruthy()
  })

  it('a rebuilt Inbox starts from the answer: no reminder on its first frame when subscribed', async () => {
    const first = render(<PushNudgeRow />)
    await answer()
    first.unmount()

    hold()
    render(<PushNudgeRow />)
    // Checked again in the background, but nothing is drawn meanwhile.
    expect(screen.queryByTestId(ROW)).toBeNull()
    await answer()
    expect(screen.queryByTestId(ROW)).toBeNull()
    expect(h.reads).toBe(2)
  })

  it('a rebuilt Inbox shows the reminder at once when the phone is known to be unsubscribed', async () => {
    h.rows = []
    const first = render(<PushNudgeRow />)
    await answer()
    first.unmount()

    hold()
    render(<PushNudgeRow />)
    expect(screen.getByTestId(ROW)).toBeTruthy()
    // Let the background check finish before the test ends.
    await answer()
    expect(screen.getByTestId(ROW)).toBeTruthy()
  })

  it('a phone that blocks Hockia says so from the first frame it is shown, with no button', async () => {
    h.receive = 'denied'
    immediate()
    render(<PushNudgeRow />)
    const row = await screen.findByTestId(ROW)
    expect(row.querySelector('button')).toBeNull()
  })
})

describe('usePushSubscription memory', () => {
  it('is unknown until checked, then known', async () => {
    const { result } = renderHook(() => usePushSubscription())
    expect(result.current.isChecked).toBe(false)
    expect(result.current.isSubscribed).toBe(false)
    await answer()
    expect(result.current.isChecked).toBe(true)
    expect(result.current.isSubscribed).toBe(true)
    expect(result.current.permission).toBe('granted')
  })

  it('a failed read keeps what was known', async () => {
    const first = renderHook(() => usePushSubscription())
    await answer()
    expect(first.result.current.isSubscribed).toBe(true)
    first.unmount()

    h.error = { message: 'offline' }
    hold()
    const { result } = renderHook(() => usePushSubscription())
    await answer()
    expect(result.current.isChecked).toBe(true)
    expect(result.current.isSubscribed).toBe(true)
  })

  it('a failed first read stays unknown, so no screen asks', async () => {
    h.error = { message: 'offline' }
    const { result } = renderHook(() => usePushSubscription())
    await answer()
    expect(result.current.isChecked).toBe(false)
  })

  it('does not carry one member\'s answer to another', async () => {
    const { result, rerender } = renderHook(() => usePushSubscription())
    await answer()
    expect(result.current.isSubscribed).toBe(true)

    freshMember()
    h.rows = []
    hold()
    rerender()
    await waitFor(() => expect(result.current.isChecked).toBe(false))
    expect(result.current.isSubscribed).toBe(false)
    await answer()
    expect(result.current.isChecked).toBe(true)
    expect(result.current.isSubscribed).toBe(false)
  })

  it('turning notifications on and off updates what a rebuilt screen starts from', async () => {
    h.rows = []
    const first = renderHook(() => usePushSubscription())
    await answer()
    immediate()
    await act(async () => { await first.result.current.subscribe() })
    expect(first.result.current.isSubscribed).toBe(true)
    first.unmount()

    hold()
    const second = renderHook(() => usePushSubscription())
    expect(second.result.current.isChecked).toBe(true)
    expect(second.result.current.isSubscribed).toBe(true)
    await answer()
  })
})
