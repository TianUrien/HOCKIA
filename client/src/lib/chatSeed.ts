import type { Conversation, ConversationParticipant } from '@/types/chat'

/**
 * What a conversation row in the list already knows about the chat it opens:
 * enough to draw the chat's header at once, before the Messages page has
 * loaded its own list (iPhone review 2026-12-22: a grey header for 200 to
 * 300 ms on every chat opened from the Inbox). Travels in the navigation
 * state; a chat opened from a notification or a link has none.
 */
export interface ChatSeed {
  conversationId: string
  participant: ConversationParticipant
}

const ROLES: ReadonlyArray<ConversationParticipant['role']> = ['player', 'coach', 'club', 'umpire', 'brand']

export function chatSeedState(row: {
  conversation_id: string
  other_participant_id: string | null
  other_participant_name: string | null
  other_participant_username: string | null
  other_participant_avatar: string | null
  other_participant_role: string | null
}): { chatSeed: ChatSeed } | undefined {
  const role = ROLES.find((r) => r === row.other_participant_role)
  if (!row.other_participant_id || !row.other_participant_name || !role) return undefined
  return {
    chatSeed: {
      conversationId: row.conversation_id,
      participant: {
        id: row.other_participant_id,
        full_name: row.other_participant_name,
        username: row.other_participant_username,
        avatar_url: row.other_participant_avatar,
        role,
      },
    },
  }
}

/** The seed for this conversation, if the navigation state carries a well-formed one. */
export function readChatSeed(state: unknown, conversationId: string | null): ChatSeed | null {
  if (!conversationId || !state || typeof state !== 'object') return null
  const seed = (state as { chatSeed?: unknown }).chatSeed
  if (!seed || typeof seed !== 'object') return null
  const { conversationId: id, participant } = seed as Partial<ChatSeed>
  if (id !== conversationId || !participant || typeof participant !== 'object') return null
  if (typeof participant.id !== 'string' || typeof participant.full_name !== 'string' || !ROLES.includes(participant.role)) return null
  return { conversationId: id, participant }
}

/** A stand-in conversation for the header until the real row has loaded. */
export function seedConversation(seed: ChatSeed, viewerId: string): Conversation {
  return {
    id: seed.conversationId,
    participant_one_id: viewerId,
    participant_two_id: seed.participant.id,
    created_at: '',
    updated_at: '',
    last_message_at: null,
    otherParticipant: seed.participant,
  }
}
