// Fault 81, second part (design's review of PR 991): sending while the earlier
// messages load must not lose the message, sent or refused; and what the
// member adds to the field while a send is in flight stays.
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
const h = vi.hoisted(() => ({ fetches: [] as Array<(v: unknown) => void>, insertFails: false, inserted: 0, created: null as null | (() => void) }))
vi.mock('@/lib/supabase', () => {
  const chain = (table: string): unknown => {
    let answer: Promise<unknown> = Promise.resolve({ data: [], error: null, count: 0 })
    const proxy: unknown = new Proxy(function () {}, {
      get: (_t, prop) => {
        if (prop === 'then') return (a: (v: unknown) => unknown, b: (v: unknown) => unknown) => answer.then(a, b)
        if (prop === 'limit' && table === 'messages') return () => { answer = new Promise((r) => { h.fetches.push(r) }); return proxy }
        if (prop === 'insert' && table === 'messages') return (row: object) => {
          h.inserted += 1
          const result = h.insertFails ? { data: null, error: { code: '42501', message: 'refused' } } : { data: [{ id: 'm-new', sent_at: new Date().toISOString(), ...row }], error: null }
          return { select: () => Promise.resolve(result) }
        }
        if (prop === 'insert' && table === 'conversations') return (row: object) => ({ select: () => new Promise((r) => { h.created = () => r({ data: [{ id: 'conv-9', ...row }], error: null }) }) })
        return () => proxy
      },
    })
    return proxy
  }
  return { supabase: { from: (t: string) => chain(t), rpc: () => Promise.resolve({ data: null, error: null }),
    channel: () => { const c = { on: () => c, subscribe: () => c, unsubscribe: () => {} }; return c }, removeChannel: vi.fn() } }
})
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() } }))
vi.mock('@/lib/toast', () => { const s = { addToast: () => {} }; return { useToastStore: (f?: (x: typeof s) => unknown) => (f ? f(s) : s) } })
vi.mock('@/lib/unread', () => { const s = { initialize: () => {}, refresh: () => {}, adjust: () => {} }; return { useUnreadStore: (f: (x: typeof s) => unknown) => f(s) } })
vi.mock('@/lib/rateLimit', () => ({ checkMessageRateLimit: () => Promise.resolve(null), formatRateLimitError: () => '' }))
vi.mock('@/lib/sentryHelpers', () => ({ reportSupabaseError: vi.fn() }))
vi.mock('@sentry/react', () => ({ addBreadcrumb: vi.fn(), captureException: vi.fn() }))
vi.mock('@/lib/trackDbEvent', () => ({ trackDbEvent: vi.fn() }))
vi.mock('@/lib/analytics', () => ({ trackMessageSend: vi.fn(), trackConversationStart: vi.fn() }))
vi.mock('@/lib/monitor', () => ({ monitor: { measure: (_n: string, fn: () => Promise<unknown>) => fn() } }))
import { useChat } from '@/hooks/useChat'
import { clearCachedThreads, writeCachedThread } from '@/lib/chatThreadCache'
import type { Conversation } from '@/types/chat'
const person = { id: 'brand-9', full_name: 'b', username: 'b', avatar_url: null, role: 'brand' }
const pending = { id: 'pending-brand-9', participant_one_id: 'user-1', participant_two_id: 'brand-9', isPending: true, origin: 'Direct', otherParticipant: person } as unknown as Conversation
const real = { ...pending, id: 'conv-9', isPending: false } as unknown as Conversation
const old = { id: 'm-old', conversation_id: 'conv-9', sender_id: 'brand-9', content: 'Earlier', sent_at: '2026-12-01T10:00:00Z', read_at: null }
beforeEach(() => { h.fetches.length = 0; h.insertFails = false; h.inserted = 0; window.localStorage.clear(); clearCachedThreads() })
const run = async () => {
  const v = renderHook(({ c }: { c: Conversation }) => useChat({ conversation: c, currentUserId: 'user-1', onConversationCreated: () => {} }), { initialProps: { c: pending } })
  act(() => { v.result.current.setNewMessage('Hello there') })
  v.rerender({ c: real })
  await waitFor(() => expect(h.fetches.length).toBeGreaterThan(0))
  await act(async () => { await v.result.current.sendMessage('Hello there') })
  await act(async () => { h.fetches.forEach((r) => r({ data: [old], error: null })) })
  await waitFor(() => expect(v.result.current.loading).toBe(false))
  return { text: v.result.current.newMessage, bubbles: v.result.current.messages.map((m) => [m.content, m.status]) }
}
describe('sending while the earlier messages load, realtime echo not in yet', () => {
  it('sent: the message is on screen', async () => { const r = await run(); expect(r.bubbles.map((b) => b[0])).toContain('Hello there') })
  it('refused: a failed bubble or the text is still there', async () => { h.insertFails = true; const r = await run(); expect(r.text === 'Hello there' || r.bubbles.some((b) => b[0] === 'Hello there')).toBe(true) })
  it('chat already seen this session (shown from memory), sent while it refreshes', async () => {
    (writeCachedThread as unknown as (...a: unknown[]) => void)('user-1', 'conv-9', { messages: [{ ...old, status: 'delivered' }, { ...old, id: 'm-gone', content: 'No longer on the server', status: 'delivered' }], hasMore: false })
    const v = renderHook(({ c }: { c: Conversation }) => useChat({ conversation: c, currentUserId: 'user-1', onConversationCreated: () => {} }), { initialProps: { c: real } })
    // Shown from memory at once, with no loading state.
    expect(v.result.current.loading).toBe(false)
    await waitFor(() => expect(h.fetches.length).toBeGreaterThan(0))
    await act(async () => { await v.result.current.sendMessage('Hello there') })
    await act(async () => { h.fetches.forEach((r) => r({ data: [old], error: null })) })
    await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
    expect(v.result.current.messages.map((m) => m.content)).toEqual(['Earlier', 'Hello there'])
  })
  it('first message to someone new: what is added while the chat is being created stays', async () => {
    const v = renderHook(() => useChat({ conversation: pending, currentUserId: 'user-1', onConversationCreated: () => {} }))
    act(() => { v.result.current.setNewMessage('Hello there') })
    let sent: Promise<unknown> = Promise.resolve()
    await act(async () => { sent = v.result.current.sendMessage('Hello there'); await new Promise((r) => setTimeout(r, 5)) })
    expect(h.created).not.toBeNull()
    act(() => { v.result.current.setNewMessage('Hello there, one more thing') })
    await act(async () => { h.created!(); await sent })
    expect(v.result.current.newMessage).toContain('one more thing')
  })
  it.each([[' Hello there'], ['\nHello there'], ['Hello there '], ['  Hello there  ']])('the field is empty after sending %j', async (text) => {
    const v = renderHook(() => useChat({ conversation: real, currentUserId: 'user-1', onConversationCreated: () => {} }))
    await waitFor(() => expect(h.fetches.length).toBeGreaterThan(0))
    await act(async () => { h.fetches.forEach((r) => r({ data: [old], error: null })) })
    act(() => { v.result.current.setNewMessage(text) })
    await act(async () => { await v.result.current.sendMessage(v.result.current.newMessage) })
    expect(v.result.current.newMessage).toBe('')
  })
})
