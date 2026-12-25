// NOTE: This file runs on Supabase Edge Functions (Deno runtime).

/**
 * Who must not be mailed: one rule for single sends and for batches.
 *
 * The rule lives in the database (`email_stopped_addresses`): a spam
 * complaint, an unsubscribe or a permanent bounce stops an address at once; a
 * temporary bounce stops it after 3 in a row, and an email that arrives starts
 * the count again. `email_suppression_releases` forgives older bounces.
 *
 * If the question cannot be answered after a second try, the send goes ahead
 * (transactional mail, account mail included, must not vanish) and Sentry
 * hears about it. Never let that pass in silence: it is how bounced addresses
 * got 2,283 emails until 2026-12-23.
 */

// deno-lint-ignore-file
// @ts-ignore: Deno URL imports are resolved at runtime in Supabase Edge Functions.
import { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { captureException } from './sentry.ts'

interface Logger {
  warn: (message: string, meta?: Record<string, unknown>) => void
}

/** The addresses travel in the body, not in the URL; this only bounds one answer. */
const LOOKUP_CHUNK = 500

async function stoppedAmong(supabase: SupabaseClient, emails: string[], logger: Logger, caller: string): Promise<string[]> {
  let message = ''
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data, error } = await supabase.rpc('email_stopped_addresses', { p_emails: emails })
    if (!error && Array.isArray(data)) return data as string[]
    message = error?.message ?? 'unexpected answer'
  }
  logger.warn('Suppression check failed; allowing these addresses', { error: message, count: emails.length })
  captureException(new Error('Suppression check failed; bounced addresses may be mailed'), {
    functionName: `email-sender/${caller}`,
    extra: { count: emails.length, error: message },
  })
  return []
}

/** Single send. */
export async function isSuppressed(supabase: SupabaseClient, to: string, logger: Logger): Promise<boolean> {
  return (await stoppedAmong(supabase, [to], logger, 'isSuppressed')).length > 0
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
  const addresses = Array.from(new Set(emails.map((e) => e.toLowerCase())))
  const stopped = new Set<string>()
  for (let i = 0; i < addresses.length; i += LOOKUP_CHUNK) {
    for (const email of await stoppedAmong(supabase, addresses.slice(i, i + LOOKUP_CHUNK), logger, 'getSuppressedSet')) stopped.add(email)
  }
  return stopped
}
