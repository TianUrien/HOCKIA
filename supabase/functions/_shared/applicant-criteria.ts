/**
 * Hockia AI on a club's applicants screen (2026-11-30).
 *
 * A club reviewing its applicants asked Hockia AI which players had played
 * international hockey and got a community-wide search: the question was
 * about the people in front of it. When the app says the chat was opened from
 * an applicants screen, people questions are answered from that opening's
 * applicants first, with one tap to search all of Hockia instead.
 *
 * Pure functions, no Deno globals, so they are unit-tested directly.
 */
import { detectInternationalIntent, LOOSE_INTL_HINT } from './international-taxonomy.ts'
import type { EntityType } from './intent-router.ts'

export interface ApplicantCriteria {
  /** Played for a national team (any national_team career entry). */
  international: boolean
  /** Holds an EU passport (either nationality is an EU country). */
  eu: boolean
}

const EU_PASSPORT = /\b(?:eu|european|europe(?:an)?\s+union)\s+(?:passport|citizen(?:ship)?|nationality)s?\b|\bpasaporte\s+(?:europeo|de\s+la\s+ue|ue)\b|\bciudadan[ií]a\s+europea\b/i

export function applicantCriteria(query: string): ApplicantCriteria {
  const q = query || ''
  return {
    international: detectInternationalIntent(q) !== null || LOOSE_INTL_HINT.test(q),
    eu: EU_PASSPORT.test(q),
  }
}

export function hasApplicantCriteria(c: ApplicantCriteria): boolean {
  return c.international || c.eu
}

/** The member asked for the whole platform, not their applicants. */
const ALL_OF_HOCKIA = /\b(?:all\s+of\s+hockia|across\s+hockia|on\s+hockia|in\s+hockia|whole\s+community|the\s+community|everyone|todo\s+hockia|toda\s+la\s+comunidad|en\s+hockia)\b/i

export function wantsAllOfHockia(query: string): boolean {
  return ALL_OF_HOCKIA.test(query || '')
}

/** Questions about people a club could recruit (players or coaches). */
const PEOPLE_WORDS = /\b(?:players?|athletes?|candidates?|applicants?|coaches?|goalkeepers?|keepers?|defenders?|midfielders?|forwards?|strikers?|who|anyone|someone|jugador(?:a|es|as)?|postulantes?|candidat[oa]s?|entrenador(?:a|es|as)?|arquer[oa]s?|qui[eé]n(?:es)?)\b/i

/**
 * True when a question asked from the applicants screen should be answered
 * from that opening's applicants: it is about people (or already about the
 * owner's applicants), and the member did not ask for all of Hockia.
 */
export function shouldScopeToApplicants(params: { query: string; entityType: EntityType }): boolean {
  const { query, entityType } = params
  if (wantsAllOfHockia(query)) return false
  if (entityType === 'own_applicants' || entityType === 'players' || entityType === 'coaches') return true
  if (entityType === 'unknown') return PEOPLE_WORDS.test(query || '')
  return false
}

/** The query sent when the member taps "Search all of Hockia". */
export function allOfHockiaQuery(query: string): string {
  const q = (query || '').trim().replace(/[?.!\s]+$/, '')
  return `${q} across all of Hockia`
}

/**
 * The community search behind "See N more on Hockia": the same need as the
 * opening (role, gender, position) plus the criteria asked for, outside the
 * applicants. Phrased so nl-search's own parser applies every part of it.
 */
export function outsideSearchQuery(params: {
  criteria: ApplicantCriteria
  opportunityType: 'player' | 'coach'
  gender: string | null
  /** Display position ("Midfielder"), or null for "any position". */
  positionLabel: string | null
}): string {
  const { criteria, opportunityType, gender, positionLabel } = params
  const g = gender === 'Women' ? "women's " : gender === 'Men' ? "men's " : ''
  const noun = opportunityType === 'coach'
    ? 'coaches'
    : positionLabel ? `${positionLabel.toLowerCase()}s` : 'players'
  const parts: string[] = []
  if (criteria.international) parts.push('have played international hockey')
  if (criteria.eu) parts.push('hold an EU passport')
  const who = parts.length ? ` who ${parts.join(' and ')}` : ''
  return `available ${g}${noun}${who} across all of Hockia`
}

/** A title that says the club takes any position ("…Player - any position"). */
export const ANY_POSITION_TITLE = /\b(?:any|all)\s+positions?\b|\bcualquier\s+posici[oó]n\b|\btodas\s+las\s+posiciones\b/i

/** "Women's 1st Team Player - any position" → "Women's 1st Team Player". */
export function openingNameFromTitle(title: string): string {
  const cleaned = title
    .replace(/\s*\((?:any|all)\s+positions?\)\s*/i, ' ')
    .replace(/\s*[-–—:|,]\s*(?:any|all)\s+positions?\b.*$/i, '')
    .replace(/\s*[-–—:|,]\s*(?:cualquier\s+posici[oó]n|todas\s+las\s+posiciones)\b.*$/i, '')
    .trim()
  return cleaned || title.trim()
}
