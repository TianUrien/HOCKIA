import { queryClient } from '@/lib/queryClient'
import { useAuthStore } from '@/lib/auth'
import type { BrandResults } from '@/lib/brandResults'

/**
 * The brand's amber "waiting for your reply" card (fault 69, founder
 * 2026-12-23). The server counts a conversation as waiting while its last
 * message is from the other person and unread, and names the oldest one.
 * Kept apart from brandResults.ts so the chat can refresh the card without
 * loading the brand texts.
 */
type Waiting = BrandResults['waiting']

/** Who the card names and where its tap goes. Without a name or a chat in the answer: today's words and Messages. */
export function waitingCard(w: Waiting): { name: string | null; more: number; to: string } {
  const name = w.name?.trim() || null
  if (!name || !w.conversation_id) return { name: null, more: 0, to: '/messages' }
  return { name, more: Math.max(0, w.count - 1), to: w.count <= 1 ? `/messages?conversation=${w.conversation_id}` : '/messages' }
}

const NOBODY: Waiting = { count: 0, oldest_at: null, conversation_id: null, name: null }

/** The card as it reads once this conversation no longer waits; the next read corrects the rest. */
export function withoutConversation(w: Waiting, conversationId: string): Waiting {
  if (w.conversation_id !== conversationId) return w
  return w.count <= 1 ? NOBODY : { count: w.count - 1, oldest_at: w.oldest_at, conversation_id: null, name: null }
}

/**
 * A brand read or answered a conversation: the card it left behind must not
 * show the old line when the brand comes back. Drops the conversation from
 * what is kept, then reads again (kept screens included).
 */
export function refreshBrandWaiting(conversationId?: string): void {
  if (useAuthStore.getState().profile?.role !== 'brand') return
  if (conversationId) {
    queryClient.setQueriesData<BrandResults>({ queryKey: ['brand-results'] }, (d) => (d?.waiting ? { ...d, waiting: withoutConversation(d.waiting, conversationId) } : d))
  }
  void queryClient.refetchQueries({ queryKey: ['brand-results'], type: 'all' })
}
