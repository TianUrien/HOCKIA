/**
 * Fault 61, the iPhone review of the store build (2026-12-22):
 *   2. a chat opens with its real header and field, never a grey flash
 *   3. the chat header line is never cut mid-word beside "active today"
 *   4. a reference from a club reads "Club", not "Club, Club"
 *   6. social links are named as the platforms write themselves
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const h = vi.hoisted(() => ({
  profile: null as Record<string, unknown> | null,
  chat: { loading: true, messages: [] as unknown[] },
}))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: h.profile }) }) }) }),
  },
}))
vi.mock('@/hooks/useChat', () => ({
  useChat: () => ({
    messages: h.chat.messages,
    loading: h.chat.loading,
    sending: false,
    newMessage: '',
    setNewMessage: vi.fn(),
    hasMoreMessages: false,
    isLoadingMore: false,
    sendMessage: vi.fn(),
    loadOlderMessages: vi.fn(),
    retryMessage: vi.fn(),
    deleteFailedMessage: vi.fn(),
    editMessage: vi.fn(),
    deleteMessage: vi.fn(),
    hideMessageForMe: vi.fn(),
    queueReadReceipt: vi.fn(),
    markConversationAsRead: vi.fn(),
  }),
}))
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => true }))
vi.mock('@/hooks/useSafeArea', () => ({ useSafeArea: () => undefined }))
vi.mock('@/features/chat-v2/components/RemovedAccountNotice', () => ({ RemovedAccountNotice: () => null }))

import { ChatHeader } from '@/features/chat-v2/components/ChatHeader'
import ChatWindowV2 from '@/features/chat-v2/ChatWindowV2'
import { identityLine, repeatsRole } from '@/lib/identity'
import { socialPlatformName } from '@/lib/socialLinks'
import { chatSeedState, readChatSeed, seedConversation } from '@/lib/chatSeed'
import { clearCachedThreads, readCachedThread, writeCachedThread } from '@/lib/chatThreadCache'
import { relationshipText } from '@/lib/referenceRelationships'

const participant = (id: string, role: string) => ({ id, full_name: 'Sam Reed', username: null, avatar_url: null, role }) as never
const header = (id: string, role: string) => render(
  <MemoryRouter>
    <ChatHeader participant={participant(id, role)} onBack={vi.fn()} profilePath={null} isMobile conversationId="c1" />
  </MemoryRouter>,
)
const recent = new Date().toISOString()
const line = () => screen.getByTestId('chat-header').querySelector('.text-caption')?.textContent?.replace(/\s+/g, ' ').trim()

describe('chat header line (fault 61, 3)', () => {
  it('a player active today shows the position alone, whole', async () => {
    h.profile = { role: 'player', position: 'midfielder', show_last_active: true, last_active_at: recent }
    header('line-p1', 'player')
    await waitFor(() => expect(line()).toBe('Midfielder active today'))
  })

  it('a player with no activity shown keeps the full line', async () => {
    h.profile = { role: 'player', position: 'midfielder', show_last_active: false, last_active_at: recent }
    header('line-p2', 'player')
    await waitFor(() => expect(line()).toBe('Player, Midfielder'))
  })

  it('a coach active today shows the specialisation alone', async () => {
    h.profile = { role: 'coach', coach_specialization: 'head_coach', coach_specialization_custom: null, show_last_active: true, last_active_at: recent }
    header('line-c1', 'coach')
    await waitFor(() => expect(line()).toMatch(/^Head coach active today$/i))
  })

  it('a club active today keeps "Club": the league gives way whole', async () => {
    h.profile = { role: 'club', mens_league_division: 'Serie A1', womens_league_division: null, show_last_active: true, last_active_at: recent }
    header('line-k1', 'club')
    await waitFor(() => expect(line()).toBe('Club active today'))
  })

  it('a player with no position, active today, still says who they are', async () => {
    h.profile = { role: 'player', position: null, show_last_active: true, last_active_at: recent }
    header('line-p3', 'player')
    await waitFor(() => expect(line()).toBe('Player active today'))
  })
})

describe('a reference says the role once (fault 61, 4)', () => {
  it('"Club" from a club is not repeated', () => {
    expect(identityLine('club', relationshipText('Club'))).toBe('Club')
    expect(repeatsRole('club', 'Club')).toBe(true)
  })
  it('a different relationship still follows the role', () => {
    expect(identityLine('club', relationshipText('Former Club'))).toBe('Club, Former Club')
    expect(identityLine('coach', 'Head Coach')).toBe('Coach, Head Coach')
    expect(repeatsRole('coach', 'Head Coach')).toBe(false)
  })
  it('"Player" from a player is not repeated either', () => {
    expect(identityLine('player', 'Player')).toBe('Player')
  })
})

describe('social link names (fault 61, 6)', () => {
  it('each platform as it writes itself', () => {
    expect(socialPlatformName('linkedin')).toBe('LinkedIn')
    expect(socialPlatformName('tiktok')).toBe('TikTok')
    expect(socialPlatformName('instagram')).toBe('Instagram')
    expect(socialPlatformName('facebook')).toBe('Facebook')
  })
  it('an unknown stored key keeps its text', () => {
    expect(socialPlatformName('mastodon')).toBe('mastodon')
  })
})

describe('the list row seeds the chat header (fault 61, 2)', () => {
  const row = {
    conversation_id: 'c1', other_participant_id: 'u2', other_participant_name: 'Sam Reed',
    other_participant_username: 'sam', other_participant_avatar: null, other_participant_role: 'coach',
  }
  it('a row gives a seed the page reads back for that chat only', () => {
    const state = chatSeedState(row)
    expect(readChatSeed(state, 'c1')?.participant).toEqual({ id: 'u2', full_name: 'Sam Reed', username: 'sam', avatar_url: null, role: 'coach' })
    expect(readChatSeed(state, 'c2')).toBeNull()
  })
  it('no seed without a name or a known role, and none from a notification', () => {
    expect(chatSeedState({ ...row, other_participant_name: null })).toBeUndefined()
    expect(chatSeedState({ ...row, other_participant_role: 'admin' })).toBeUndefined()
    expect(readChatSeed(null, 'c1')).toBeNull()
    expect(readChatSeed({ returnTo: '/home' }, 'c1')).toBeNull()
    expect(readChatSeed({ chatSeed: { conversationId: 'c1', participant: { id: 5 } } }, 'c1')).toBeNull()
  })
  it('the stand-in conversation carries the viewer and the other member', () => {
    const c = seedConversation(readChatSeed(chatSeedState(row), 'c1')!, 'me')
    expect([c.id, c.participant_one_id, c.participant_two_id, c.otherParticipant?.full_name]).toEqual(['c1', 'me', 'u2', 'Sam Reed'])
  })
})

describe('the session keeps each chat\'s last page (fault 61, 2)', () => {
  beforeEach(() => clearCachedThreads())
  it('per member and per chat', () => {
    writeCachedThread('me', 'c1', { messages: [{ id: 'm1' }], hasMore: false })
    expect(readCachedThread('me', 'c1')?.messages).toEqual([{ id: 'm1' }])
    expect(readCachedThread('other', 'c1')).toBeNull()
    expect(readCachedThread('me', 'c2')).toBeNull()
    expect(readCachedThread(null, 'c1')).toBeNull()
  })
  it('keeps the 20 chats opened last', () => {
    for (let i = 0; i < 25; i++) writeCachedThread('me', `c${i}`, { messages: [], hasMore: false })
    expect(readCachedThread('me', 'c0')).toBeNull()
    expect(readCachedThread('me', 'c4')).toBeNull()
    expect(readCachedThread('me', 'c5')).not.toBeNull()
    expect(readCachedThread('me', 'c24')).not.toBeNull()
  })
})

describe('a chat while it loads (fault 61, 2)', () => {
  beforeEach(() => { vi.useFakeTimers(); h.profile = null; h.chat = { loading: true, messages: [] } })
  afterEach(() => vi.useRealTimers())
  const open = () => render(
    <MemoryRouter>
      <ChatWindowV2
        conversation={{ id: 'c1', participant_one_id: 'me', participant_two_id: 'u2', created_at: '', updated_at: '', last_message_at: null, otherParticipant: participant('load-u2', 'coach') } as never}
        currentUserId="me"
        onBack={vi.fn()}
        onMessageSent={vi.fn()}
        onConversationCreated={vi.fn()}
        onConversationRead={vi.fn()}
        isImmersiveMobile
      />
    </MemoryRouter>,
  )

  it('the real header and a field that takes no text, and no grey bubbles for a quick load', () => {
    open()
    expect(screen.getByTestId('chat-header').textContent).toContain('Sam Reed')
    expect(screen.getByRole('textbox')).toBeDisabled()
    expect(screen.getByRole('button', { name: /send/i })).toBeDisabled()
    expect(screen.getByTestId('thread-loading-ground')).toBeInTheDocument()
    expect(screen.queryByTestId('thread-body-skeleton')).toBeNull()
    act(() => { vi.advanceTimersByTime(250) })
    expect(screen.queryByTestId('thread-body-skeleton')).toBeNull()
  })

  it('the grey bubbles only once it has taken 300 ms', () => {
    open()
    act(() => { vi.advanceTimersByTime(320) })
    expect(screen.getByTestId('thread-body-skeleton')).toBeInTheDocument()
    expect(screen.queryByTestId('thread-field-skeleton')).toBeNull()
    expect(screen.getByRole('textbox')).toBeDisabled()
  })

  it('ready: the field takes text and nothing grey is left', () => {
    h.chat = { loading: false, messages: [] }
    open()
    expect(screen.getByRole('textbox')).not.toBeDisabled()
    expect(screen.queryByTestId('thread-loading-ground')).toBeNull()
    expect(screen.queryByTestId('thread-body-skeleton')).toBeNull()
  })
})
