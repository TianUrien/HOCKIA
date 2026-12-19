import type { UserPostFeedItem } from '@/types/homeFeed'

/**
 * The post a card just opened, so its page draws it at once while it reads the
 * latest (UX lead 2026-12-19). Only the one tapped, and only for that opening:
 * a link, a reload or a later visit reads the post first.
 */
let opened: UserPostFeedItem | null = null

export function rememberOpenedPost(item: UserPostFeedItem): void { opened = item }
export function openedPost(postId: string | undefined): UserPostFeedItem | null { return opened && opened.post_id === postId ? opened : null }
export function forgetOpenedPost(): void { opened = null }
