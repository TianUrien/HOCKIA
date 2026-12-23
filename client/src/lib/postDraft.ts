import { create } from 'zustand'
import { supabase } from '@/lib/supabase'
import { currentLanguage } from '@/i18n'

// "Write a post with me" (Create with Hockia AI, founder decision 3, 2026-12-11):
// the member says what happened, post-draft writes one Home post from it, and
// the post opens in the composer, filled. Nothing is posted until the member
// taps Post there.

/** Matches the function's NOTE_MAX: what the member can tell Hockia AI. */
export const POST_NOTE_MAX = 600
export const POST_NOTE_MIN = 3

export type PostDraftFailure = 'unavailable' | 'limit'
export type PostDraftResult = { post: string } | { post: null; reason: PostDraftFailure }

export async function draftPost(note: string): Promise<PostDraftResult> {
  const { data, error } = await supabase.functions.invoke('post-draft', { body: { note, locale: currentLanguage() } })
  if (error) return { post: null, reason: 'unavailable' }
  const r = data as { post?: unknown; reason?: unknown } | null
  if (typeof r?.post === 'string' && r.post.trim()) return { post: r.post }
  return { post: null, reason: r?.reason === 'limit' ? 'limit' : 'unavailable' }
}

interface PostDraftHandoff {
  /** A written post waiting for the Home composer to open with it. */
  text: string | null
  hand: (text: string) => void
  /** The composer takes it once. */
  take: () => string | null
}

/** Hands a written post from the Hockia AI sheet to the Home composer. */
export const usePostDraftHandoff = create<PostDraftHandoff>((set, get) => ({
  text: null,
  hand: (text) => set({ text }),
  take: () => { const t = get().text; if (t !== null) set({ text: null }); return t },
}))
