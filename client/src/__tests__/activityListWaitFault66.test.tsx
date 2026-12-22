/**
 * Fault 66, design review: on a first visit the Activity list waits for what
 * sits above it (the cards and the Requests block) so it is not pushed down,
 * but never more than 800 ms, and never again once it has shown. The requests
 * a member last saw open at once on a later visit and are forgotten on sign-out.
 */
import { act, render, renderHook, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const cards = vi.hoisted(() => ({ settled: false }))
const edges = vi.hoisted(() => ({ rows: [] as Array<Record<string, unknown>>, hold: false, fail: false, reads: 0 }))

vi.mock('@/components/pulse/ActivityCards', async () => {
  const { useLayoutEffect } = await import('react')
  return { ActivityCards: ({ onSettled }: { onSettled?: () => void }) => { useLayoutEffect(() => { if (cards.settled) onSettled?.() }); return cards.settled ? <div data-testid="activity-cards" /> : null } }
})
vi.mock('@/lib/toast', () => ({ useToastStore: (sel?: (s: { addToast: () => void }) => unknown) => (sel ? sel({ addToast: vi.fn() }) : { addToast: vi.fn() }) }))
const row = { id: 'n1', kind: 'profile_viewed', createdAt: new Date().toISOString(), readAt: null, clearedAt: null, sourceEntityId: null, actor: { fullName: 'Sam', avatarUrl: null, role: 'club' }, metadata: {} }
vi.mock('@/lib/notifications', () => ({
  useNotificationStore: (sel: (s: Record<string, unknown>) => unknown) => sel({ notifications: [row], loading: false, markRead: vi.fn(), markAllRead: vi.fn(), respondToFriendRequest: vi.fn(), pendingFriendshipId: null }),
}))
vi.mock('@/lib/trackDbEvent', () => ({ trackDbEvent: vi.fn() }))
vi.mock('@/hooks/useRespondToClubInvite', () => ({ useRespondToClubInvite: () => ({ pendingId: null, respond: vi.fn() }) }))
vi.mock('@/lib/auth', () => ({ useAuthStore: (sel: (s: unknown) => unknown) => sel({ user: { id: 'me' }, profile: { id: 'me', role: 'coach' }, refreshProfile: vi.fn() }) }))
vi.mock('@/hooks/friendshipEdgeCache', () => ({ invalidateFriendshipEdges: vi.fn() }))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      const answer = () => {
        if (table !== 'profile_friend_edges') return Promise.resolve({ data: [{ id: 'p1', full_name: 'Alex' }], error: null })
        edges.reads += 1
        if (edges.hold) return new Promise(() => {})
        return Promise.resolve(edges.fail ? { data: null, error: { message: 'down' } } : { data: edges.rows, error: null })
      }
      const q: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'order', 'in']) q[m] = () => q
      q.then = (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => answer().then(ok, no)
      return q
    },
  },
}))

import { ABOVE_LIST_WAIT_MS, InboxActivity } from '@/components/inbox/InboxActivity'
import { useFriendRequests } from '@/hooks/useFriendRequests'
import { forgetSessionMemory } from '@/lib/sessionMemory'

const view = (requestsLoading = false) => <MemoryRouter><InboxActivity requestsLoading={requestsLoading} requestsBlock={<div data-testid="requests-block" />} /></MemoryRouter>
const cardsVisible = () => { const el = screen.queryByTestId('activity-cards'); return Boolean(el && !el.closest('.hidden')) }
const listShown = () => screen.queryByTestId('activity-skeleton') === null

describe('the Activity list and what sits above it', () => {
  beforeEach(() => { vi.useFakeTimers(); forgetSessionMemory(); cards.settled = false })
  afterEach(() => { vi.useRealTimers() })

  it('waits for the cards, and shows with them in the same frame', () => {
    const screenView = render(view())
    expect(listShown()).toBe(false)
    cards.settled = true
    screenView.rerender(view())
    expect(listShown()).toBe(true)
    expect(screen.getByTestId('activity-cards')).toBeInTheDocument()
  })

  it('a source that never answers: the list shows after 800 ms, not before', () => {
    render(view())
    act(() => { vi.advanceTimersByTime(ABOVE_LIST_WAIT_MS - 1) })
    expect(listShown()).toBe(false)
    act(() => { vi.advanceTimersByTime(1) })
    expect(listShown()).toBe(true)
    expect(ABOVE_LIST_WAIT_MS).toBe(800)
  })

  it('waits for the Requests block too, under the same limit', () => {
    cards.settled = true
    const screenView = render(view(true))
    expect(listShown()).toBe(false)
    screenView.rerender(view(false))
    expect(listShown()).toBe(true)
    expect(screen.getByTestId('requests-block')).toBeInTheDocument()
  })

  it('requests that never answer do not hide the list past 800 ms; what is late comes in together, once', () => {
    cards.settled = true
    const screenView = render(view(true))
    // The cards have answered, but they wait for the Requests block: one move, not two.
    expect(cardsVisible()).toBe(false)
    expect(screen.queryByTestId('requests-block')).toBeNull()
    act(() => { vi.advanceTimersByTime(ABOVE_LIST_WAIT_MS) })
    expect(listShown()).toBe(true)
    expect(cardsVisible()).toBe(false)
    screenView.rerender(view(false))
    expect(cardsVisible()).toBe(true)
    expect(screen.getByTestId('requests-block')).toBeInTheDocument()
  })

  it('the Requests block never shows alone above a placeholder, to be pushed down by the cards', () => {
    const screenView = render(view(false))
    expect(screen.queryByTestId('requests-block')).toBeNull()
    cards.settled = true
    screenView.rerender(view(false))
    expect(screen.getByTestId('requests-block')).toBeInTheDocument()
    expect(cardsVisible()).toBe(true)
  })

  it('once shown, the list does not go back to its placeholder', () => {
    cards.settled = true
    const screenView = render(view(false))
    expect(listShown()).toBe(true)
    screenView.rerender(view(true))
    expect(listShown()).toBe(true)
  })
})

describe('the requests a member last saw', () => {
  beforeEach(() => { forgetSessionMemory(); Object.assign(edges, { rows: [{ id: 'f1', profile_id: 'me', friend_id: 'p1', requester_id: 'p1', status: 'pending', created_at: '2026-12-20T10:00:00Z' }], hold: false, fail: false, reads: 0 }) })

  it('open at once on a later visit, refresh behind, and are forgotten when the session ends', async () => {
    const first = renderHook(() => useFriendRequests())
    expect(first.result.current.loading).toBe(true)
    await waitFor(() => expect(first.result.current.loading).toBe(false))
    expect(first.result.current.incoming.map((r) => r.friendshipId)).toEqual(['f1'])
    first.unmount()

    edges.hold = true
    const later = renderHook(() => useFriendRequests())
    expect(later.result.current.loading).toBe(false)
    expect(later.result.current.incoming.map((r) => r.friendshipId)).toEqual(['f1'])
    await waitFor(() => expect(edges.reads).toBe(2))
    later.unmount()

    forgetSessionMemory()
    const afterSignOut = renderHook(() => useFriendRequests())
    expect(afterSignOut.result.current.loading).toBe(true)
    expect(afterSignOut.result.current.incoming).toEqual([])
  })

  it('a read that fails answers, so the block does not hold the list', async () => {
    edges.fail = true
    const hook = renderHook(() => useFriendRequests())
    await waitFor(() => expect(hook.result.current.loading).toBe(false))
    expect(hook.result.current.incoming).toEqual([])
  })
})
