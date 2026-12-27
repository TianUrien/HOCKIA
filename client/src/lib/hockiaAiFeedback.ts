/**
 * Member rating of one Hockia AI answer (table `hockia_ai_feedback`, migration
 * 20261202180000). One row per (member, answer): rating again replaces it,
 * clearing deletes it. The question and the answer are saved as the member
 * saw them so the admin page can judge the answer on its own.
 */
import { supabase } from '@/lib/supabase'
import { logger } from '@/lib/logger'

export type AiFeedbackRating = 'up' | 'down'
export const AI_FEEDBACK_REASONS = ['wrong', 'not_asked', 'vague', 'offensive', 'other'] as const
export type AiFeedbackReason = (typeof AI_FEEDBACK_REASONS)[number]

export interface AiFeedbackGiven { rating: AiFeedbackRating; detailSent: boolean }

/** Ratings given in this session, by answer id, so closing and reopening the sheet keeps the selected thumb. */
export const aiFeedbackGiven = new Map<string, AiFeedbackGiven>()

export const AI_FEEDBACK_COMMENT_MAX = 500
const QUESTION_MAX = 1000
const ANSWER_MAX = 2000

export interface AiFeedbackInput {
  userId: string
  messageId: string
  rating: AiFeedbackRating
  reason?: AiFeedbackReason | null
  comment?: string | null
  question?: string | null
  answer?: string | null
  kind?: string | null
  language?: string | null
}

const clip = (value: string | null | undefined, max: number): string | null => {
  const text = value?.trim()
  return text ? text.slice(0, max) : null
}

/** The row sent to the database: a thumbs up never carries a reason or a note. */
export function aiFeedbackRow(input: AiFeedbackInput) {
  const down = input.rating === 'down'
  return {
    user_id: input.userId,
    message_id: input.messageId.slice(0, 80),
    rating: input.rating,
    reason: down ? input.reason ?? null : null,
    comment: down ? clip(input.comment, AI_FEEDBACK_COMMENT_MAX) : null,
    question: clip(input.question, QUESTION_MAX),
    answer: clip(input.answer, ANSWER_MAX),
    answer_kind: clip(input.kind, 40),
    language: clip(input.language, 10),
  }
}

/** Saves (or replaces) the rating. Returns false when it could not be saved. */
export async function saveAiFeedback(input: AiFeedbackInput): Promise<boolean> {
  const { error } = await supabase
    .from('hockia_ai_feedback')
    .upsert(aiFeedbackRow(input), { onConflict: 'user_id,message_id' })
  if (error) {
    logger.error('[hockiaAiFeedback] save failed', error)
    return false
  }
  return true
}

/** Removes the rating (the member tapped the selected thumb again). */
export async function clearAiFeedback(userId: string, messageId: string): Promise<boolean> {
  const { error } = await supabase
    .from('hockia_ai_feedback')
    .delete()
    .eq('user_id', userId)
    .eq('message_id', messageId.slice(0, 80))
  if (error) {
    logger.error('[hockiaAiFeedback] clear failed', error)
    return false
  }
  return true
}
