import type { PostMediaItem } from '@/types/homeFeed'

/** What an edit saved. Null: the post was deleted. */
export type PostChange = { content: string; images: PostMediaItem[] | null } | null

type Listener = (postId: string, change: PostChange) => void
const listeners = new Set<Listener>()

/**
 * A member's post was edited or deleted. Every place that keeps a copy of it
 * (the post page, the profiles' short memory) takes the change at once: the old
 * text after Save reads as a failed edit (UX lead 2026-12-20).
 */
export function onPostChange(fn: Listener): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}
export function announcePostChange(postId: string, change: PostChange): void { listeners.forEach((fn) => fn(postId, change)) }

/** The list with the change in it; the same list when the post is not there. */
export function changePostIn<T>(items: T[], postId: string, change: PostChange): T[] {
  const isIt = (item: T) => (item as { post_id?: string }).post_id === postId
  if (!items.some(isIt)) return items
  return change ? items.map((item) => (isIt(item) ? { ...item, ...change } : item)) : items.filter((item) => !isIt(item))
}

/** The same for a profile's preview, whose total counts the post too. */
export function changeProfilePosts<T extends { posts: unknown[]; postCount: number }>(data: T, postId: string, change: PostChange): T {
  const posts = changePostIn(data.posts, postId, change)
  return posts === data.posts ? data : { ...data, posts, postCount: change ? data.postCount : Math.max(0, data.postCount - 1) }
}
