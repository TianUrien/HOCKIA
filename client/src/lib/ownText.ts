import { DESCRIPTION_MAX, type PostRoleDraft } from '@/lib/postRole'

/**
 * The two texts of "About the opportunity": the person's own and Hockia AI's
 * (founder, 2026-12-30: "no option to retrieve what I wrote"). The one on
 * screen is the draft's description, and typing changes that one; this keeps
 * the other, so going back and forth never loses a word of either.
 */
export interface TwoTexts {
  /** The text that is not on screen. */
  other: string
  /** Whose text is on screen. */
  shown: 'mine' | 'ai'
  /** What Hockia AI wrote, to tell its text from one the person corrected by hand. */
  aiWrote: string
}

export const OWN_ONLY: TwoTexts = { other: '', shown: 'mine', aiWrote: '' }

/** Hockia AI wrote `text` from the words the person typed somewhere else (start sheet, "fill from my words"). */
export const fromWords = (words: string, text: string): TwoTexts =>
  text.trim() ? { other: words.trim().slice(0, DESCRIPTION_MAX), shown: 'ai', aiWrote: text } : OWN_ONLY

/**
 * Hockia AI is about to put `next` over `onScreen`. The person's own text, or
 * Hockia AI's once they corrected it, becomes the text to go back to. Hockia
 * AI's untouched text does not push out the person's own.
 */
export function aiReplaces(t: TwoTexts, onScreen: string, next: string): TwoTexts {
  if (next === onScreen) return t
  const untouchedAi = t.shown === 'ai' && onScreen === t.aiWrote && t.other.trim() !== ''
  return { other: untouchedAi ? t.other : onScreen, shown: 'ai', aiWrote: next }
}

/** Show the other text. `description` goes on screen. */
export const switchText = (t: TwoTexts, onScreen: string): { texts: TwoTexts; description: string } => ({
  texts: { ...t, other: onScreen, shown: t.shown === 'ai' ? 'mine' : 'ai' },
  description: t.other,
})

export const canSwitch = (t: TwoTexts, onScreen: string): boolean => t.other.trim() !== '' && t.other.trim() !== onScreen.trim()

/** The same draft, whether or not autosave gave it its id meanwhile. */
export const sameDraft = (a: PostRoleDraft, b: PostRoleDraft): boolean => JSON.stringify({ ...a, id: null }) === JSON.stringify({ ...b, id: null })

/**
 * "Improve my text": what the revise mode is asked (at most 300 characters). Only its
 * description is used. English on purpose: it is read by the model. Tried on
 * staging three times on four texts: a looser wording changed who was speaking.
 */
export const IMPROVE_INSTRUCTION =
  'Correct spelling and unclear sentences in the description only. Leave every clear sentence exactly as it is; never swap a word for a synonym. Keep who is speaking and their job, every fact, number, date, requirement and list, in the same order and language. Add nothing.'
