// NOTE: This file runs on Supabase Edge Functions (Deno runtime).

/**
 * Email quota guard.
 *
 * One sending account, one monthly allowance, shared with the sign-in,
 * confirmation and password emails. When the cycle is nearly used up
 * (email_quota_status() says "hold"), bulk email is dropped so those keep
 * their room. Dropped email is not queued.
 *
 *   bulk      openings, digests, reminders, campaigns
 *   essential everything a member is waiting for or that carries a deadline:
 *             messages, applications, references asked of them, friend
 *             requests, account notices, alerts to the founder
 *
 * A template nobody classified is essential: an unknown email is never
 * dropped by accident. The test file lists every template the functions send,
 * so a new one has to be placed on purpose.
 *
 * If the status cannot be read, nothing is held: the guard must not be the
 * reason a notification is lost.
 */

// deno-lint-ignore-file
// @ts-ignore: Deno URL imports are resolved at runtime in Supabase Edge Functions.
import { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'

interface Logger {
  info: (message: string, meta?: Record<string, unknown>) => void
  warn: (message: string, meta?: Record<string, unknown>) => void
}

export type EmailClass = 'bulk' | 'essential'

/** Single sends that are held at the hold level. Batches are always bulk. */
export const BULK_TEMPLATES: ReadonlySet<string> = new Set([
  'vacancy_notification',
  'profile_view_digest',
  'application_digest',
  'admin_market_digest',
  'onboarding_reminder',
  'reference_reminder',
  'club_reminder',
])

/** Single sends that always go. Listed so the test can tell "placed" from "forgotten". */
export const ESSENTIAL_TEMPLATES: ReadonlySet<string> = new Set([
  'message_digest',
  'application_notification',
  'application_status',
  'application_expiry',
  'club_new_applications',
  'friend_request',
  'reference_request',
  'reference_accepted',
  // Tells a publisher their role is about to close by itself.
  'opportunity_renewal',
  // The person's own account: closed, or open again.
  'account_closed',
  'account_reopened',
  // Their content came down, and the day its files are deleted.
  'content_removed',
  'admin_ai_spend_alert',
  'admin_email_quota_alert',
  'admin_file_hold_reminder',
])

export function emailClass(templateKey: string, isBatch: boolean): EmailClass {
  if (isBatch) return 'bulk'
  if (BULK_TEMPLATES.has(templateKey)) return 'bulk'
  // age_gate_* are account notices with dates the member must be able to rely on.
  return 'essential'
}

export interface QuotaStatus {
  state: 'ok' | 'warn' | 'hold'
  used?: number
  limit?: number
  pct?: number
  cycle_end?: string
}

const CACHE_MS = 60_000
let cached: { at: number; status: QuotaStatus } | null = null

/** For tests. */
export function resetQuotaCache(): void {
  cached = null
}

/** The current status, read at most once a minute per running function. Never throws. */
export async function readQuotaStatus(supabase: SupabaseClient, logger: Logger, now: number = Date.now()): Promise<QuotaStatus> {
  if (cached && now - cached.at < CACHE_MS) return cached.status
  let status: QuotaStatus = { state: 'ok' }
  try {
    const { data, error } = await supabase.rpc('email_quota_status')
    if (error) {
      logger.warn('Email quota status could not be read; holding nothing', { error: error.message })
    } else if (data && (data.state === 'ok' || data.state === 'warn' || data.state === 'hold')) {
      status = data as QuotaStatus
    } else {
      logger.warn('Email quota status had an unexpected shape; holding nothing')
    }
  } catch (err) {
    logger.warn('Email quota status threw; holding nothing', { error: err instanceof Error ? err.message : String(err) })
  }
  cached = { at: now, status }
  return status
}

/** True when this email must be dropped to keep room for sign-in email. */
export async function isHeldByQuota(
  supabase: SupabaseClient,
  templateKey: string,
  isBatch: boolean,
  logger: Logger,
): Promise<boolean> {
  if (emailClass(templateKey, isBatch) !== 'bulk') return false
  const status = await readQuotaStatus(supabase, logger)
  if (status.state !== 'hold') return false
  logger.info('Bulk email dropped: the monthly allowance is nearly used', {
    templateKey, used: status.used, limit: status.limit, pct: status.pct,
  })
  return true
}
