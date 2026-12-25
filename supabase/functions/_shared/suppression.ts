// NOTE: This file runs on Supabase Edge Functions (Deno runtime).

/**
 * Who must not be mailed: one rule for single sends and for batches.
 *
 * An address is suppressed when a past send to it bounced, was reported as
 * spam, or was unsubscribed (resend-webhook writes those onto
 * email_sends.status).
 *
 * A bounce can be forgiven once: a row in email_suppression_releases says
 * "bounces of sends made up to this moment no longer count for this address".
 * That moment is when the cause was fixed, not when the row was written.
 * A send made after the release that bounces suppresses the address again, by
 * itself. A complaint or an unsubscribe is never forgiven.
 *
 * Failure directions, on purpose:
 *   - the bounce lookup fails  -> the send goes ahead (transactional mail,
 *     auth included, must not vanish), and Sentry hears about it;
 *   - the release lookup fails -> the address stays suppressed.
 */

// deno-lint-ignore-file
// @ts-ignore: Deno URL imports are resolved at runtime in Supabase Edge Functions.
import { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { captureException } from './sentry.ts'

interface Logger {
  warn: (message: string, meta?: Record<string, unknown>) => void
}

export const SUPPRESSED_STATUSES = ['bounced', 'complained', 'unsubscribed']
/** The only status a release forgives. */
const FORGIVABLE_STATUS = 'bounced'
const NEVER_FORGIVEN_STATUSES = SUPPRESSED_STATUSES.filter((s) => s !== FORGIVABLE_STATUS)

export interface SuppressionRow {
  recipient_email: string
  status?: string | null
  created_at?: string | null
}

/**
 * THE rule. `releasedAt` is the address's release, if it has one.
 * Anything unreadable counts as suppressed: a release only ever forgives a
 * bounce it can date.
 */
export function countsAsSuppressed(row: SuppressionRow, releasedAt: string | undefined | null): boolean {
  if (row.status !== FORGIVABLE_STATUS) return true
  if (!releasedAt || !row.created_at) return true
  const released = Date.parse(releasedAt)
  const sent = Date.parse(row.created_at)
  if (Number.isNaN(released) || Number.isNaN(sent)) return true
  return sent > released
}

// Match on exact + lowercased address (emails are normally stored lowercase;
// we avoid ILIKE because an underscore in a local-part would act as a wildcard).
function recipientVariants(email: string): string[] {
  return Array.from(new Set([email, email.toLowerCase()]))
}

// PostgREST filters travel in the URL. Every address in one `.in()` made a
// request of tens of KB that failed, and the check then allowed everyone: that
// is how bounced addresses kept getting the opening email (measured
// 2026-12-23: 2,176 sends after a first bounce). So lookups go in chunks.
const LOOKUP_CHUNK = 50
// PostgREST returns at most 1,000 rows; an address can have many bounced sends.
const LOOKUP_PAGE = 1000

/** Releases for these addresses, keyed by lowercased address. A failed read returns none for its chunk. */
async function fetchReleases(supabase: SupabaseClient, emails: string[], logger: Logger): Promise<Map<string, string>> {
  const releases = new Map<string, string>()
  const keys = Array.from(new Set(emails.map((e) => e.toLowerCase())))
  for (let i = 0; i < keys.length; i += LOOKUP_CHUNK) {
    const chunk = keys.slice(i, i + LOOKUP_CHUNK)
    const { data, error } = await supabase
      .from('email_suppression_releases')
      .select('email, released_at')
      .in('email', chunk)
    if (error) {
      logger.warn('Suppression release lookup failed; these addresses stay suppressed', { error: error.message, chunkSize: chunk.length })
      continue
    }
    for (const row of (data ?? []) as Array<{ email?: string; released_at?: string }>) {
      if (row?.email && row?.released_at) releases.set(row.email.toLowerCase(), row.released_at)
    }
  }
  return releases
}

/** Single send. The common case (no suppressed row at all) costs one query, as before. */
export async function isSuppressed(supabase: SupabaseClient, to: string, logger: Logger): Promise<boolean> {
  const variants = recipientVariants(to)
  const { data, error } = await supabase
    .from('email_sends')
    .select('id')
    .in('status', SUPPRESSED_STATUSES)
    .in('recipient_email', variants)
    .limit(1)
  if (error) {
    // Fail OPEN: a suppression-lookup failure must not silently drop
    // transactional mail (incl. auth). The whitelist guard still applies.
    logger.warn('Suppression check failed; allowing send', { error: error.message, recipient: to })
    return false
  }
  if ((data?.length ?? 0) === 0) return false

  const releasedAt = (await fetchReleases(supabase, [to], logger)).get(to.toLowerCase())
  if (!releasedAt) return true

  // Released: is there anything the release does not forgive? Two bounded
  // reads, each judged by the same rule the batch uses.
  const hard = await supabase
    .from('email_sends')
    .select('recipient_email, status, created_at')
    .in('status', NEVER_FORGIVEN_STATUSES)
    .in('recipient_email', variants)
    .limit(1)
  const newestBounce = await supabase
    .from('email_sends')
    .select('recipient_email, status, created_at')
    .in('status', [FORGIVABLE_STATUS])
    .in('recipient_email', variants)
    .order('created_at', { ascending: false })
    .limit(1)
  if (hard.error || newestBounce.error) {
    // We know the address has suppressed rows and could not date them.
    logger.warn('Suppression detail check failed; address stays suppressed', {
      error: (hard.error ?? newestBounce.error)?.message,
    })
    return true
  }
  const rows = [...(hard.data ?? []), ...(newestBounce.data ?? [])] as SuppressionRow[]
  return rows.some((row) => countsAsSuppressed(row, releasedAt))
}

/** Why an address can take no email about its own account, and since when. */
export interface AccountMailRefusal { cause: 'bounced' | 'complained'; at: string | null }

/**
 * The rule for a message about the person's own account (it was closed, it is
 * open again). Stricter evidence than the rule above: only a permanent bounce
 * or a spam complaint stops it. A temporary bounce or leaving the news does
 * not (Legal, 2026-12-25; most bounces on record are temporary).
 * A failed lookup lets the send go ahead, like isSuppressed.
 */
export async function accountMailRefusal(supabase: SupabaseClient, to: string, logger: Logger): Promise<AccountMailRefusal | null> {
  const { data, error } = await supabase.rpc('account_mail_refusal', { p_email: to })
  if (error) {
    logger.warn('Account mail refusal check failed; allowing send', { error: error.message })
    return null
  }
  return (data as AccountMailRefusal | null) ?? null
}

/** Batch. Returns the lowercased addresses to leave out. */
export async function getSuppressedSet(supabase: SupabaseClient, emails: string[], logger: Logger): Promise<Set<string>> {
  // Per address: a row no release forgives, and the newest bounce seen.
  const hard = new Set<string>()
  const newestBounce = new Map<string, string | null>()
  const variants = Array.from(new Set(emails.flatMap(recipientVariants)))
  for (let i = 0; i < variants.length; i += LOOKUP_CHUNK) {
    const chunk = variants.slice(i, i + LOOKUP_CHUNK)
    for (let from = 0; ; from += LOOKUP_PAGE) {
      const { data, error } = await supabase
        .from('email_sends')
        .select('recipient_email, status, created_at')
        .in('status', SUPPRESSED_STATUSES)
        .in('recipient_email', chunk)
        .order('id', { ascending: true })
        .range(from, from + LOOKUP_PAGE - 1)
      if (error) {
        // Still fails open, for this chunk only, and no longer in silence.
        logger.warn('Batch suppression check failed; allowing this chunk', { error: error.message, chunkSize: chunk.length })
        captureException(new Error('Batch suppression check failed; bounced addresses may be mailed'), {
          functionName: 'email-sender/getSuppressedSet',
          extra: { chunkSize: chunk.length },
        })
        break
      }
      const rows = (data ?? []) as SuppressionRow[]
      for (const row of rows) {
        const key = row.recipient_email.toLowerCase()
        if (row.status !== FORGIVABLE_STATUS || !row.created_at) {
          hard.add(key)
          continue
        }
        const seen = newestBounce.get(key)
        if (seen === undefined || (seen !== null && Date.parse(row.created_at) > Date.parse(seen))) {
          newestBounce.set(key, row.created_at)
        }
      }
      if (rows.length < LOOKUP_PAGE) break
    }
  }

  const suppressed = new Set<string>(hard)
  const forgivable = Array.from(newestBounce.keys()).filter((key) => !hard.has(key))
  if (forgivable.length === 0) return suppressed
  const releases = await fetchReleases(supabase, forgivable, logger)
  for (const key of forgivable) {
    const row: SuppressionRow = { recipient_email: key, status: FORGIVABLE_STATUS, created_at: newestBounce.get(key) }
    if (countsAsSuppressed(row, releases.get(key))) suppressed.add(key)
  }
  return suppressed
}
