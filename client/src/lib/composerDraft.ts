/**
 * The unfinished Home post: its text and the photos or videos already uploaded.
 *
 * Closing the composer loses nothing (fault 82, founder 2026-12-25). Before, only
 * the text was kept, for the browser session: in 30 days 27 members picked photos,
 * closed, and found them gone.
 *
 *   - Kept on this device for 7 days after the last change, per member and per mode.
 *   - Cleared on publish, on "Discard" and on sign-out (clearPersonalDraftsOnDevice).
 *   - Editing a published post never touches the draft: that post is its own source.
 */
import type { UploadedMedia } from '@/components/home/PostMediaUploader'
import { supabase } from '@/lib/supabase'
import { deleteStorageObject, extractStoragePath } from '@/lib/storage'
import { logger } from '@/lib/logger'

/** Same prefix as in profileDrafts.ts, which clears it on sign-out. */
const KEY_PREFIX = 'hockia-composer-draft'
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000
const BUCKET = 'user-posts'
/** What a post can hold: the server refuses more (create_user_post). */
export const MAX_POST_MEDIA = 5

export type ComposerMode = 'post' | 'transfer'
export interface ComposerDraft { content: string; media: UploadedMedia[] }

const storageKey = (userId: string, mode: ComposerMode) => `${KEY_PREFIX}:${userId}:${mode}`

const isMedia = (m: unknown): m is UploadedMedia => {
  const item = m as Partial<UploadedMedia> | null
  return typeof item?.url === 'string' || typeof item?.video_id === 'string'
}

export function getDraft(userId: string | undefined, mode: ComposerMode): ComposerDraft {
  const none: ComposerDraft = { content: '', media: [] }
  if (!userId) return none
  try {
    const raw = localStorage.getItem(storageKey(userId, mode))
    if (!raw) return none
    const saved = JSON.parse(raw) as { content?: unknown; media?: unknown; savedAt?: unknown }
    const draft: ComposerDraft = {
      content: typeof saved.content === 'string' ? saved.content : '',
      media: Array.isArray(saved.media) ? saved.media.filter(isMedia) : [],
    }
    if (typeof saved.savedAt === 'number' && Date.now() - saved.savedAt < MAX_AGE_MS) return draft
    clearDraft(userId, mode)
    void deleteUnpublishedMedia(userId, draft.media)
    return none
  } catch {
    return none
  }
}

/** False when the device refused to store it: then nobody may say it is saved. */
export function saveDraft(userId: string | undefined, mode: ComposerMode, { content, media }: ComposerDraft): boolean {
  if (!userId) return false
  if (!content.trim() && media.length === 0) { clearDraft(userId, mode); return true }
  try {
    localStorage.setItem(storageKey(userId, mode), JSON.stringify({ content, media, savedAt: Date.now() }))
    return true
  } catch {
    // Storage full or blocked: the composer still works, only without a draft.
    return false
  }
}

export function clearDraft(userId: string | undefined, mode: ComposerMode): void {
  if (!userId) return
  try {
    localStorage.removeItem(storageKey(userId, mode))
  } catch {
    // ignore
  }
}

/** Signing out: the draft and its files go while the session can still delete them. */
export async function discardDraftOnSignOut(userId: string): Promise<void> {
  const { media } = getDraft(userId, 'post')
  clearDraft(userId, 'post')
  await deleteUnpublishedMedia(userId, media)
}

/**
 * Deletes the files of media the member took out of an unpublished post. Never one
 * a post shows: a publish whose answer was lost, or a second tab, can leave a
 * published photo in a draft. When that cannot be checked, the file stays.
 */
export async function deleteUnpublishedMedia(userId: string, media: UploadedMedia[]): Promise<void> {
  await Promise.all(media.map(async ({ url, video_id }) => {
    try {
      if (video_id) {
        // The function refuses a video that a post uses, and one of another member.
        await supabase.functions.invoke('video-delete', { body: { videoId: video_id } })
        return
      }
      if (!url || !extractStoragePath(url, BUCKET)?.startsWith(`${userId}/`)) return
      const { count, error } = await supabase
        .from('user_posts')
        .select('id', { count: 'exact', head: true })
        .eq('author_id', userId)
        .contains('images', JSON.stringify([{ url }]))
      if (error || count !== 0) return
      await deleteStorageObject({ bucket: BUCKET, publicUrl: url, context: 'composer:unpublished' })
    } catch (err) {
      logger.warn('[composerDraft] Could not delete an unpublished file', err)
    }
  }))
}
