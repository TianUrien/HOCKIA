import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Fault 81: what a member types in a chat must not disappear when the chat
// stops being "pending" (the list of chats arrives, or the first message
// creates the chat) while they are still typing to the same person.

const inserts: Array<{ table: string; row: unknown }> = []

vi.mock('@/lib/supabase', () => {
  // Every query chain resolves to an empty, successful answer; inserts are kept.
  const chain = (table: string): unknown => {
    const answer = { data: [], error: null, count: 0 }
    const proxy: unknown = new Proxy(function () {}, {
      get: (_t, prop) => {
        if (prop === 'then') return (resolve: (v: unknown) => unknown) => Promise.resolve(answer).then(resolve)
        if (prop === 'insert') {
          return (row: unknown) => {
            inserts.push({ table, row })
            const result = { data: [{ id: 'm-new', sent_at: new Date().toISOString(), ...(row as object) }], error: null }
            const done = Promise.resolve(result)
            return Object.assign(done, { select: () => Object.assign(Promise.resolve(result), { single: () => Promise.resolve({ data: result.data[0], error: null }) }) })
          }
        }
        return () => proxy
      },
    })
    return proxy
  }
  return {
    supabase: {
      from: (table: string) => chain(table),
      rpc: () => Promise.resolve({ data: null, error: null }),
      channel: () => { const c = { on: () => c, subscribe: () => c, unsubscribe: () => {} }; return c },
      removeChannel: vi.fn(),
    },
  }
})
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() } }))
vi.mock('@/lib/toast', () => {
  const store = { addToast: () => {} }
  return { useToastStore: (selector?: (s: typeof store) => unknown) => (selector ? selector(store) : store) }
})
vi.mock('@/lib/unread', () => {
  const store = { initialize: () => {}, refresh: () => {}, adjust: () => {} }
  return { useUnreadStore: (selector: (s: typeof store) => unknown) => selector(store) }
})
vi.mock('@/lib/rateLimit', () => ({ checkMessageRateLimit: () => Promise.resolve(null), formatRateLimitError: () => 'rate limited' }))
vi.mock('@/lib/sentryHelpers', () => ({ reportSupabaseError: vi.fn() }))
vi.mock('@sentry/react', () => ({ addBreadcrumb: vi.fn(), captureException: vi.fn() }))
vi.mock('@/lib/trackDbEvent', () => ({ trackDbEvent: vi.fn() }))
vi.mock('@/lib/analytics', () => ({ trackMessageSend: vi.fn(), trackConversationStart: vi.fn() }))
vi.mock('@/lib/monitor', () => ({ monitor: { measure: (_name: string, fn: () => Promise<unknown>) => fn() } }))

import { useChat } from '@/hooks/useChat'
import { loadMessageDraft, saveMessageDraft } from '@/lib/messageDrafts'
import type { Conversation } from '@/types/chat'

const ME = 'user-1'
const person = (id: string) => ({ id, full_name: id, username: id, avatar_url: null, role: 'brand' })
const pendingWith = (other: string) => ({
  id: `pending-${other}`, participant_one_id: ME, participant_two_id: other, isPending: true, origin: 'Direct', otherParticipant: person(other),
}) as unknown as Conversation
const realWith = (id: string, other: string) => ({
  id, participant_one_id: ME, participant_two_id: other, isPending: false, origin: 'Direct', otherParticipant: person(other),
}) as unknown as Conversation

const open = (first: Conversation) => renderHook(
  ({ conversation }: { conversation: Conversation }) => useChat({ conversation, currentUserId: ME, onConversationCreated: () => {} }),
  { initialProps: { conversation: first } },
)

beforeEach(() => {
  inserts.length = 0
  window.localStorage.clear()
})

describe('fault 81: typed text survives the pending chat becoming the real one', () => {
  it('(a) the list arrives with an existing chat: the text stays, and sending sends it once', async () => {
    const { result, rerender } = open(pendingWith('brand-9'))
    act(() => { result.current.setNewMessage('Hello, are you looking for ambassadors?') })

    rerender({ conversation: realWith('conv-9', 'brand-9') })

    expect(result.current.newMessage).toBe('Hello, are you looking for ambassadors?')
    await act(async () => { await result.current.sendMessage(result.current.newMessage) })
    const sent = inserts.filter((i) => i.table === 'messages')
    expect(sent).toHaveLength(1)
    expect((sent[0].row as { content: string; conversation_id: string }).content).toBe('Hello, are you looking for ambassadors?')
    expect((sent[0].row as { conversation_id: string }).conversation_id).toBe('conv-9')
    expect(result.current.newMessage).toBe('')
  })

  it('(b) the first message creates the chat while a second line is typed: the second line stays', async () => {
    const { result, rerender } = open(pendingWith('brand-9'))
    // The first message was sent: the field and the pending draft are empty again.
    act(() => { result.current.setNewMessage('') })
    act(() => { result.current.setNewMessage('And one more thing') })

    rerender({ conversation: realWith('conv-9', 'brand-9') })

    expect(result.current.newMessage).toBe('And one more thing')
    // The draft now lives under the real chat, and nothing is left under the pending one.
    await waitFor(() => expect(loadMessageDraft(ME, 'conv-9')).toBe('And one more thing'))
    expect(loadMessageDraft(ME, 'pending-brand-9')).toBe('')
  })

  it('(c) switching to another person never carries the text over', () => {
    const { result, rerender } = open(pendingWith('brand-9'))
    act(() => { result.current.setNewMessage('Only for brand 9') })

    rerender({ conversation: realWith('conv-4', 'player-4') })
    expect(result.current.newMessage).toBe('')

    rerender({ conversation: pendingWith('club-2') })
    expect(result.current.newMessage).toBe('')
    expect(loadMessageDraft(ME, 'conv-4')).toBe('')
  })

  it('(d) with an empty field, the real chat loads its own saved draft; typed text wins over it', () => {
    saveMessageDraft(ME, 'conv-9', 'Saved last week')
    const empty = open(pendingWith('brand-9'))
    empty.rerender({ conversation: realWith('conv-9', 'brand-9') })
    expect(empty.result.current.newMessage).toBe('Saved last week')
    empty.unmount()

    saveMessageDraft(ME, 'conv-9', 'Saved last week')
    const typing = open(pendingWith('brand-9'))
    act(() => { typing.result.current.setNewMessage('Typing right now') })
    typing.rerender({ conversation: realWith('conv-9', 'brand-9') })
    expect(typing.result.current.newMessage).toBe('Typing right now')
  })

  it('(e) the chat window is taken down and put back for the real chat, before the draft was saved: the text is back', () => {
    // What the messages page did for one render when the list arrived: no chat
    // selected, so the window unmounted with the text only in memory.
    const first = open(pendingWith('brand-9'))
    act(() => { first.result.current.setNewMessage('Typed a moment ago') })
    first.unmount()

    const second = open(realWith('conv-9', 'brand-9'))
    expect(second.result.current.newMessage).toBe('Typed a moment ago')
    expect(loadMessageDraft(ME, 'pending-brand-9')).toBe('')
    second.unmount()

    // Another person's chat does not get it.
    const other = open(realWith('conv-4', 'player-4'))
    expect(other.result.current.newMessage).toBe('')
  })

  it('a draft saved under the pending chat moves to the real one', () => {
    saveMessageDraft(ME, 'pending-brand-9', 'Written before the reload')
    const { result, rerender } = open(pendingWith('brand-9'))
    expect(result.current.newMessage).toBe('Written before the reload')
    rerender({ conversation: realWith('conv-9', 'brand-9') })
    expect(result.current.newMessage).toBe('Written before the reload')
    expect(loadMessageDraft(ME, 'pending-brand-9')).toBe('')
  })
})
