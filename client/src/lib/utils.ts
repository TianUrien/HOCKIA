import { type ClassValue, clsx } from 'clsx'
import { dayFirst } from './dayFirst'
import { tCommon } from '@/i18n/ns/common'
import { intlLocale } from '@/i18n/format'

/**
 * Utility function to merge class names
 * Combines clsx for conditional classes
 */
export function cn(...inputs: ClassValue[]) {
  return clsx(inputs)
}

/**
 * Build 1–2 letter initials from a person/club/brand name. Handles
 * null/undefined and all-whitespace input by returning '?'.
 *
 * Centralized from 9 near-identical inline implementations across
 * dashboards, admin pages, FriendsTab, CommentsTab, ConversationList,
 * and ApplicantCard. All produced the same 2-letter uppercase initials;
 * minor variations (filter Boolean vs length>0) merged into one.
 */
/**
 * Initials, letters only (design audit 2026-10-21, Batch C): bracketed and
 * parenthesised tags are dropped ("[QA] iOS Layout" → "IL"), digits and
 * punctuation never become initials, then the first letter of the first and
 * last remaining words ("Ana María López" → "AL"). "?" when nothing is left.
 */
export function getInitials(name: string | null | undefined): string {
  const firstLetters = (text: string) => text
    .split(/\s+/)
    .map((w) => w.match(/\p{L}/u)?.[0])
    .filter((c): c is string => Boolean(c))
  const raw = name ?? ''
  const stripped = firstLetters(raw.replace(/\[[^\]]*\]|\([^)]*\)/g, ' '))
  // A name that is only a tag ("[QA]") keeps its letters rather than "?".
  const letters = stripped.length > 0 ? stripped : firstLetters(raw)
  const picked = letters.length > 1 ? [letters[0], letters[letters.length - 1]] : letters.slice(0, 1)
  return picked.join('').toUpperCase() || '?'
}

/**
 * Parse a date-only string (YYYY-MM-DD) without timezone conversion.
 * 
 * JavaScript's `new Date("YYYY-MM-DD")` interprets the string as UTC midnight,
 * which causes the date to shift by -1 day when displayed in timezones behind UTC.
 * 
 * This function parses the date components and creates a local Date object,
 * ensuring the date displays exactly as stored.
 * 
 * @param dateString - A date string in YYYY-MM-DD format (e.g., "1993-02-26")
 * @returns A Date object set to midnight in the local timezone, or null if invalid
 */
export function parseDateOnly(dateString: string | null | undefined): Date | null {
  if (!dateString) return null
  
  // Handle ISO datetime strings (with time component) - use as-is
  if (dateString.includes('T')) {
    const d = new Date(dateString)
    return Number.isNaN(d.getTime()) ? null : d
  }
  
  // Parse YYYY-MM-DD format without timezone conversion
  // Validate strictly to avoid rollover dates like 2025-02-31.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateString)) return null

  const [yearStr, monthStr, dayStr] = dateString.split('-')
  const year = Number(yearStr)
  const month = Number(monthStr)
  const day = Number(dayStr)
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null
  if (month < 1 || month > 12) return null
  if (day < 1 || day > 31) return null

  // Create date using local timezone (month is 0-indexed)
  const date = new Date(year, month - 1, day)
  if (Number.isNaN(date.getTime())) return null

  // Ensure the constructed date matches the input components exactly (no rollover)
  if (date.getFullYear() !== year) return null
  if (date.getMonth() !== month - 1) return null
  if (date.getDate() !== day) return null

  return date
}

/**
 * Format date to readable string.
 * Handles date-only strings (YYYY-MM-DD) correctly without timezone shift.
 */
export function formatDate(date: Date | string): string {
  const d = typeof date === 'string' ? parseDateOnly(date) ?? new Date(date) : date
  return new Intl.DateTimeFormat(intlLocale(), {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(d)
}

/**
 * Format a date of birth string for display.
 * Ensures no timezone shift occurs for date-only values.
 * 
 * @param dateOfBirth - Date string in YYYY-MM-DD format
 * @returns Formatted date string (e.g., "February 26, 1993") or null if invalid
 */
export function formatDateOfBirth(dateOfBirth: string | null | undefined): string | null {
  const date = parseDateOnly(dateOfBirth)
  if (!date) return null
  
  return new Intl.DateTimeFormat(intlLocale(), {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(date)
}

/**
 * Calculate age from a date of birth string.
 * Handles date-only strings correctly without timezone shift.
 * 
 * @param dateOfBirth - Date string in YYYY-MM-DD format
 * @returns Age in years, or null if invalid
 */
export function calculateAge(dateOfBirth: string | null | undefined): number | null {
  const birthDate = parseDateOnly(dateOfBirth)
  if (!birthDate) return null
  
  const today = new Date()
  // Guard against future dates producing negative ages
  if (birthDate.getTime() > today.getTime()) return null

  let age = today.getFullYear() - birthDate.getFullYear()
  const monthDiff = today.getMonth() - birthDate.getMonth()
  
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
    age--
  }
  
  return age
}

/**
 * Debounce function for search inputs
 */
export function debounce<TArgs extends unknown[], TReturn>(
  func: (...args: TArgs) => TReturn,
  wait: number
): (...args: TArgs) => void {
  let timeout: NodeJS.Timeout | null = null

  return function executedFunction(...args: TArgs) {
    const later = () => {
      timeout = null
      func(...args)
    }

    if (timeout) {
      clearTimeout(timeout)
    }
    timeout = setTimeout(later, wait)
  }
}

/**
 * Sleep utility for async operations
 */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Truncate text to specified length
 */
export function truncate(str: string, length: number): string {
  if (str.length <= length) return str
  return str.slice(0, length) + '...'
}

/**
 * Title-case a relationship_type for display.
 *
 * The references bug-bundle migration normalises stored values to lowercase
 * so server-side dedup/comparison is reliable. Display-side we want the
 * original presentation (e.g. "head coach" → "Head Coach"), so capitalise
 * the first letter of every word at render time.
 */
export function formatRelationshipType(value: string | null | undefined): string {
  if (!value) return ''
  return value.replace(/\b\p{L}/gu, (c) => c.toUpperCase())
}

/**
 * Generate random ID
 */
export function generateId(): string {
  return Math.random().toString(36).substring(2) + Date.now().toString(36)
}

/**
 * Human-readable relative time string.
 *
 * @param dateString  ISO timestamp
 * @param compact     If true  → "5m ago", "3h ago", "2d ago"
 *                    If false → "5 minutes ago", "3 hours ago", "2 days ago"
 */
export function getTimeAgo(dateString: string, compact = false): string {
  const now = new Date()
  const date = new Date(dateString)
  const seconds = Math.floor((now.getTime() - date.getTime()) / 1000)

  if (compact) {
    if (seconds < 60) return tCommon('timeAgo.justNow')
    if (seconds < 3600) return tCommon('timeAgo.compactMinutes', { count: Math.floor(seconds / 60) })
    if (seconds < 86400) return tCommon('timeAgo.compactHours', { count: Math.floor(seconds / 3600) })
    if (seconds < 604800) return tCommon('timeAgo.compactDays', { count: Math.floor(seconds / 86400) })
    // Day first, like every date outside the signing road (lib/dayFirst).
    return dayFirst(date, { now }) ?? ''
  }

  const minutes = Math.floor(seconds / 60)
  const hours = Math.floor(minutes / 60)
  const days = Math.floor(hours / 24)
  const weeks = Math.floor(days / 7)

  if (minutes < 5) return tCommon('timeAgo.justNow')
  if (minutes < 60) return tCommon('timeAgo.minutes', { count: minutes })
  if (hours < 24) return tCommon('timeAgo.hours', { count: hours })
  if (days < 7) return tCommon('timeAgo.days', { count: days })
  if (weeks < 4) return tCommon('timeAgo.weeks', { count: weeks })
  return formatDate(dateString)
}

/**
 * Extract a user-friendly error message from Supabase or network errors.
 *
 * Technical DB/network errors are mapped to plain-English messages.
 * Only returns the raw message if it looks safe for end-users.
 * Falls back to the provided default otherwise.
 */

/** The friendly message is a key in the common catalog (technicalErrors.*). */
const TECHNICAL_ERROR_MAP = [
  // Friendship trigger refusals (blocked either way / uncontactable account):
  // one friendly line whoever blocked whom (founder ruling). Mirrors
  // lib/friendshipErrors, which the friend-request call sites use directly.
  [/friend request to a user you have blocked|^This user is not available right now\.?$/i, 'technicalErrors.notAccepting'],
  [/row-level security/i, 'technicalErrors.permission'],
  [/duplicate key|unique.?constraint|already exists/i, 'technicalErrors.duplicate'],
  [/violates check constraint/i, 'technicalErrors.invalidData'],
  [/violates foreign key/i, 'technicalErrors.missingRelated'],
  [/not found|does not exist/i, 'technicalErrors.notFound'],
  [/rate limit|too many requests|429/i, 'technicalErrors.rateLimit'],
  [/timeout|timed out|deadline exceeded/i, 'technicalErrors.timeout'],
  [/network|fetch|ERR_INTERNET|ECONNREFUSED|ENOTFOUND/i, 'technicalErrors.network'],
  [/JWT|token.*expired|auth.*expired/i, 'technicalErrors.sessionExpired'],
  [/FetchError/i, 'technicalErrors.network'],
] as const

export function extractErrorMessage(error: unknown, fallback: string): string {
  if (!error) return fallback

  // Extract the raw message string
  let raw = ''
  if (error instanceof Error) {
    raw = error.message ?? ''
  } else if (typeof error === 'object' && error !== null) {
    const obj = error as Record<string, unknown>
    if (typeof obj.message === 'string') raw = obj.message
    else if (typeof obj.error_description === 'string') raw = obj.error_description
  }

  if (!raw) return fallback

  // Map known technical patterns to user-friendly messages
  for (const [pattern, friendly] of TECHNICAL_ERROR_MAP) {
    if (pattern.test(raw)) return tCommon(friendly)
  }

  // If the raw message is short and doesn't look like a stack trace or SQL,
  // it's probably already user-friendly (e.g. from our own RPCs)
  const looksTechnical = /postgres|sql|supabase|pgrst|pg_|constraint|relation|column|schema|operator/i.test(raw)
  if (!looksTechnical && raw.length < 200) return raw

  return fallback
}

/**
 * Career order (in this shared module, not a file of its own: a new tiny
 * module became its own chunk and pushed the raw bundle over budget).
 * One order for a member's career, everywhere it is listed: current entries
 * first (a start date and no end date), then past entries by end date, newest
 * first, then by start date; entries without dates go last. Ties keep the
 * member's own order (display_order, highest first).
 */
type CareerDated = { start_date: string | null; end_date: string | null; display_order?: number | null }

const time = (d: string | null) => (d ? new Date(d).valueOf() || 0 : 0)
const rank = (e: CareerDated) => (e.start_date && !e.end_date ? 0 : e.start_date || e.end_date ? 1 : 2)

export function compareCareer(a: CareerDated, b: CareerDated): number {
  return rank(a) - rank(b)
    || time(b.end_date) - time(a.end_date)
    || time(b.start_date) - time(a.start_date)
    || (b.display_order ?? 0) - (a.display_order ?? 0)
}

export function sortCareer<T extends CareerDated>(rows: readonly T[]): T[] {
  return [...rows].sort(compareCareer)
}
