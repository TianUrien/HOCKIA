/**
 * Fault 61, design review: the session's chat memory holds private messages,
 * so it is emptied when the session ends, when a chat is deleted and when a
 * member is blocked; and what comes from it is simply there, with no entrance.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'

const h = vi.hoisted(() => ({ rpc: vi.fn(async () => ({ data: null, error: null as unknown })) }))
vi.mock('@/lib/supabase', () => ({
  AUTH_STORAGE_KEY: 'hockia-auth',
  supabase: {
    auth: { onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })), signOut: vi.fn(async () => ({ error: null })) },
    from: vi.fn(),
    rpc: h.rpc,
    getChannels: vi.fn(() => []),
    removeAllChannels: vi.fn(),
  },
}))
vi.mock('@/features/chat-v2/components/MessageBubble', () => ({ MessageBubble: () => null }))

import { useAuthStore } from '@/lib/auth'
import { blockMember } from '@/lib/blockMember'
import { deleteConversationForMe } from '@/lib/conversationActions'
import { dropCachedThread, readCachedThread, writeCachedThread } from '@/lib/chatThreadCache'
import { MessageList } from '@/features/chat-v2/components/MessageList'

const keep = (user: string, chat: string) => writeCachedThread(user, chat, { messages: [{ id: `${chat}-m1` }], hasMore: false })

describe('chat memory is emptied', () => {
  beforeEach(() => { h.rpc.mockReset(); h.rpc.mockResolvedValue({ data: null, error: null }); keep('me', 'c1'); keep('me', 'c2') })

  it('on sign-out: nothing of any chat is left', async () => {
    await useAuthStore.getState().signOut()
    expect(readCachedThread('me', 'c1')).toBeNull()
    expect(readCachedThread('me', 'c2')).toBeNull()
  })

  it('a deleted chat leaves, the others stay', async () => {
    await deleteConversationForMe('c1')
    expect(readCachedThread('me', 'c1')).toBeNull()
    expect(readCachedThread('me', 'c2')).not.toBeNull()
  })

  it('a delete the server refused keeps the chat', async () => {
    h.rpc.mockResolvedValue({ data: null, error: { message: 'nope' } })
    await expect(deleteConversationForMe('c1')).rejects.toBeTruthy()
    expect(readCachedThread('me', 'c1')).not.toBeNull()
  })

  it('blocking a member keeps no chat in memory', async () => {
    await blockMember('me', 'u2')
    expect(readCachedThread('me', 'c1')).toBeNull()
    expect(readCachedThread('me', 'c2')).toBeNull()
  })

  it('dropping a chat only matches that chat', () => {
    keep('me', 'xc1')
    dropCachedThread('c1')
    expect(readCachedThread('me', 'xc1')).not.toBeNull()
    expect(readCachedThread('me', 'c1')).toBeNull()
  })
})

describe('remembered messages have no entrance', () => {
  const message = (id: string) => ({ id, conversation_id: 'c1', sender_id: 'u2', content: id, sent_at: `2026-12-22T10:00:0${id.slice(-1)}Z`, read_at: null }) as never
  const list = (instantIds?: ReadonlySet<string>) => render(
    <MessageList
      messages={[message('m1'), message('m2')]}
      currentUserId="me"
      scrollContainerRef={{ current: null }}
      queueReadReceipt={vi.fn()}
      retryMessage={vi.fn()}
      deleteFailedMessage={vi.fn()}
      editMessage={vi.fn()}
      deleteMessage={vi.fn()}
      isLoadingMore={false}
      unreadMetadata={{ firstUnreadId: null, unreadCount: 0 }}
      instantIds={instantIds}
    />,
  )
  const entering = (c: HTMLElement) => [...c.querySelectorAll('.chat-message-wrapper')].map((el) => el.classList.contains('chat-bubble-enter'))

  it('a first load still fades in', () => {
    expect(entering(list().container)).toEqual([true, true])
  })
  it('from memory: there at once, and a message that is new still enters', () => {
    expect(entering(list(new Set(['m1'])).container)).toEqual([false, true])
  })
})
