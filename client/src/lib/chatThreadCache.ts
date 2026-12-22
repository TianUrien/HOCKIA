/**
 * The newest page of each chat opened in this session, so reopening a chat
 * shows its last messages at once while the fresh page loads behind (iPhone
 * review 2026-12-22: grey bubbles for 200 to 300 ms on a chat just seen).
 * Memory only, per signed-in member, and never the source of truth: the fetch
 * that follows replaces what was shown, so a message deleted meanwhile goes.
 */
const MAX_CHATS = 20

export interface CachedThread<T> {
  messages: T[]
  hasMore: boolean
}

const threads = new Map<string, CachedThread<unknown>>()
const keyOf = (userId: string, conversationId: string) => `${userId}:${conversationId}`

export function readCachedThread<T>(userId: string | null | undefined, conversationId: string | null | undefined): CachedThread<T> | null {
  if (!userId || !conversationId) return null
  return (threads.get(keyOf(userId, conversationId)) as CachedThread<T> | undefined) ?? null
}

export function writeCachedThread<T>(userId: string | null | undefined, conversationId: string | null | undefined, thread: CachedThread<T>): void {
  if (!userId || !conversationId) return
  const key = keyOf(userId, conversationId)
  threads.delete(key)
  threads.set(key, thread)
  while (threads.size > MAX_CHATS) {
    const oldest = threads.keys().next().value
    if (oldest === undefined) break
    threads.delete(oldest)
  }
}

/** A chat the member deleted for themselves: its messages leave the memory too. */
export function dropCachedThread(conversationId: string | null | undefined): void {
  if (!conversationId) return
  for (const key of [...threads.keys()]) if (key.endsWith(`:${conversationId}`)) threads.delete(key)
}

/** Sign-out (any way a session ends), account deletion and a block: nothing is kept. */
export function clearCachedThreads(): void {
  threads.clear()
}
