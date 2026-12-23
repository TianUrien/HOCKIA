import { withOutputLanguage, type MemberLanguage } from './ai-language.ts'

// Hockia AI "Write a post with me" on Home (Create with Hockia AI, founder
// decision 3, 2026-12-11): the member says what happened in their own words,
// Hockia AI writes one Home post from it. Nothing is posted here: the draft
// opens in the post composer, where the member edits it and taps Post.
//
// Claims policy: only what the member said and their own profile facts. No
// invented scores, results, stats, people, clubs, titles or quotes; no age,
// date of birth or contact details; no promises; no hashtags or emojis.

export const NOTE_MAX = 600
export const NOTE_MIN = 3
export const POST_MAX = 700

export const POST_DRAFT_SYSTEM = `You write short Home posts for Hockia, a field hockey network where players, coaches, umpires, clubs and brands share their hockey.
The member tells you what happened. You write the post they will publish under their own name.
Rules:
- Use ONLY what the member said and the profile facts given. Never invent scores, results, stats, minutes, goals, titles, dates, people, clubs, teams, places or quotes.
- Field hockey, never ice hockey.
- Write as the member: first person, warm and plain, like a person posting, not an announcement. A club or brand writes as "we".
- Keep the member's facts and tone; fix spelling, grammar and order. Under ${POST_MAX} characters, and no longer than what they told you: if they wrote one sentence, the post may be one sentence.
- Never add details, opinions, feelings or wishes the member did not say (no "this time", "great way to start the season", "proud of the team", "can't wait for the next one" unless they said so).
- Never mention age, date of birth, gender, looks, religion, health details, or contact details (email, phone, links, handles).
- Never name or tag anyone the member did not name. Never add hashtags or emojis.
- No promises or superlatives ("best", "guaranteed", "world-class").
- Never use em dashes (—) in your answers; use a period, a colon, a comma or parentheses.
- If the member's words are thin, keep the post short and honest rather than padding it. Short and true beats long and invented.
- The language is English unless the member wrote in another language or asks otherwise.`

const POST_DRAFT_LANGUAGE_EN = '- The language is English unless the member wrote in another language or asks otherwise.'
const POST_DRAFT_LANGUAGE_ES = '- The language is Spanish unless the member wrote in another language or asks otherwise.'

/** The system prompt for the member's language; English is POST_DRAFT_SYSTEM unchanged. */
export function postDraftSystem(lang: MemberLanguage = 'en'): string {
  if (lang !== 'es') return POST_DRAFT_SYSTEM
  return withOutputLanguage(POST_DRAFT_SYSTEM.replace(POST_DRAFT_LANGUAGE_EN, POST_DRAFT_LANGUAGE_ES), 'es')
}

export const POST_DRAFT_TOOL = {
  name: 'propose_post',
  description: 'Return the Home post for the member to review, edit and publish.',
  input_schema: {
    type: 'object',
    properties: {
      post: { type: 'string', description: 'The post text, written as the member.' },
    },
    required: ['post'],
  },
}

export interface PostFacts {
  role: string
  name?: string | null
  position?: string | null
  current_club?: string | null
  base_location?: string | null
}

const label = (s?: string | null) => (s ? s.replace(/_/g, ' ') : null)

/** The profile facts as the model reads them; empty ones are left out. */
export function postFactLines(f: PostFacts): string {
  const lines = [`Role: ${f.role}`]
  if (f.name) lines.push(`${f.role === 'club' || f.role === 'brand' ? 'Name' : 'First name'}: ${f.name}`)
  if (f.position) lines.push(`Position: ${label(f.position)}`)
  if (f.current_club) lines.push(`Current club: ${f.current_club}`)
  if (f.base_location) lines.push(`Based in: ${f.base_location}`)
  return lines.join('\n')
}

/** The member's words, cleaned: one line of spaces, capped. */
export function cleanNote(raw: unknown): string {
  return typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim().slice(0, NOTE_MAX) : ''
}

// A phone number has 9+ digits; "2019-2023" (8) and season ranges are fine.
const CONTACT = /[\w.+-]+@[\w-]+\.[\w.]+|https?:\/\/|www\.|(^|\s)@\w{2,}|(?:\+?\d[\s().-]{0,2}){9,}/i
const CLAIMS = /\b(guarantee[sd]?|world[- ]class|years? old|\d{1,2} ?(yo|y\/o))\b/i
const CLAIMS_ES = /(garantiz|de clase mundial|\b\d{1,2} años de edad\b|\btengo \d{1,2} años\b)/i
const HASHTAG = /(^|\s)#[\p{L}\d_]+/u
const EMOJI = /\p{Extended_Pictographic}/gu

/**
 * Keep the draft when it respects the rules; null otherwise. Emojis and em
 * dashes are cleaned out rather than dropping the draft; contact details,
 * hashtags, age and promises drop it.
 */
export function validatePostDraft(raw: unknown, lang: MemberLanguage = 'en'): string | null {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  let post = typeof o.post === 'string' ? o.post : ''
  post = post.replace(EMOJI, '').replace(/\s*—\s*/g, ', ').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim()
  if (post.length < 2) return null
  if (CONTACT.test(post) || CLAIMS.test(post) || HASHTAG.test(post)) return null
  if (lang === 'es' && CLAIMS_ES.test(post)) return null
  if (post.length > POST_MAX) {
    const cut = post.slice(0, POST_MAX)
    const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '))
    post = end > 80 ? cut.slice(0, end + 1) : `${cut.slice(0, POST_MAX - 1).trimEnd()}…`
  }
  return post
}
