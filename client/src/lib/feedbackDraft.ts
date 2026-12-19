import { create } from 'zustand'
import type { FeedbackCategory } from '@/hooks/useFeedback'

/**
 * What a member has written in Send feedback and not sent yet. Kept outside the
 * sheet, because a drag or a tap outside closes it and some screens unmount it:
 * reopening shows the text again. In memory only, cleared once sent and on sign-out.
 */
interface FeedbackDraft {
  category: FeedbackCategory | null
  body: string
  isUrgent: boolean
}

const EMPTY: FeedbackDraft = { category: null, body: '', isUrgent: false }

export const useFeedbackDraft = create<FeedbackDraft>(() => EMPTY)

export const clearFeedbackDraft = () => useFeedbackDraft.setState(EMPTY)
