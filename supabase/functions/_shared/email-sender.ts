// NOTE: This file runs on Supabase Edge Functions (Deno runtime).
declare const Deno: { env: { get(key: string): string | undefined } }

/**
 * Consolidated Email Sending Module with Tracking
 *
 * Sends emails via Resend API and records each send in the email_sends table.
 * Adds Resend tags for webhook event correlation.
 *
 * Features:
 *   - Individual send with retry + rate limit handling
 *   - Batch send (up to 100 per request) with retry
 *   - Recipient whitelist guard (EMAIL_ALLOWED_RECIPIENTS)
 *   - Automatic recording to email_sends table
 *   - Resend tags for webhook correlation
 */

// deno-lint-ignore-file
// @ts-ignore: Deno URL imports are resolved at runtime in Supabase Edge Functions.
import { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { captureException } from './sentry.ts'
import { accountMailRefusal, getSuppressedSet, isSuppressed, type AccountMailRefusal } from './suppression.ts'
import { isHeldByQuota } from './email-quota.ts'

// ============================================================================
// Constants
// ============================================================================

const RESEND_API_URL = 'https://api.resend.com/emails'
const RESEND_BATCH_API_URL = 'https://api.resend.com/emails/batch'
const SENDER_EMAIL = 'Hockia <team@inhockia.com>'
const REPLY_TO_EMAIL = 'team@inhockia.com'
const HOCKIA_BASE_URL = Deno.env.get('PUBLIC_SITE_URL') ?? 'https://inhockia.com'
const UNSUBSCRIBE_URL = `${HOCKIA_BASE_URL}/settings`
const UNSUBSCRIBE_MAILTO = 'mailto:team@inhockia.com?subject=Unsubscribe'

const BATCH_SIZE = 100
const BATCH_API_DELAY_MS = 600
const MAX_RETRIES = 3
const RETRY_DELAY_BASE_MS = 1000

// Thundering-herd guard for 429s. Resend caps at 5 req/sec; weekly digest
// fan-out (notify-profile-views — N parallel webhook invocations on the
// same INSERT burst) used to retry simultaneously after the same
// `Retry-After: 1` and 429 again. We add 0–base ms of random jitter so
// parallel callers spread across a wider window. Sentry SUPABASE-EDGE-
// FUNCTIONS-4 had 85 events over 10 weekly runs before this guard.
function computeRetryDelayMs(retryAfter: string | null, retryCount: number): number {
  const baseMs = retryAfter
    ? parseInt(retryAfter, 10) * 1000
    : RETRY_DELAY_BASE_MS * Math.pow(2, retryCount)
  const jitterMs = Math.random() * baseMs
  return baseMs + jitterMs
}

// ============================================================================
// Types
// ============================================================================

export interface Logger {
  info: (message: string, meta?: Record<string, unknown>) => void
  warn: (message: string, meta?: Record<string, unknown>) => void
  error: (message: string, meta?: Record<string, unknown>) => void
}

export function createLogger(prefix: string, correlationId: string): Logger {
  return {
    info: (message: string, meta?: Record<string, unknown>) =>
      console.log(`[${prefix}][${correlationId}] ${message}`, meta ?? ''),
    warn: (message: string, meta?: Record<string, unknown>) =>
      console.warn(`[${prefix}][${correlationId}] ${message}`, meta ?? ''),
    error: (message: string, meta?: Record<string, unknown>) =>
      console.error(`[${prefix}][${correlationId}] ${message}`, meta ?? ''),
  }
}

export interface SendResult {
  success: boolean
  resendEmailId?: string
  error?: string
  /** True when the email was dropped by the quota guard (see ./email-quota.ts). */
  held?: boolean
  /** Set when nothing was sent on purpose, so a caller that must know can tell
   *  "sent" from "skipped": not on the test whitelist, or a suppressed address. */
  skipped?: 'whitelist' | 'suppressed'
  /** With accountNotice and 'suppressed': the cause and its date. */
  refusal?: AccountMailRefusal
  /** The mail service never gave a clear answer: the email may have left. */
  uncertain?: boolean
}

export interface BatchSendResult {
  success: boolean
  sent: string[]
  failed: string[]
  resendEmailIds: string[]
  stats: {
    totalRecipients: number
    sent: number
    failed: number
    durationMs: number
    batchApiCalls: number
  }
  /** True when the whole batch was dropped by the quota guard (see ./email-quota.ts). */
  held?: boolean
}

export interface RecipientInfo {
  email: string
  recipientId?: string
  recipientRole?: string
  recipientCountry?: string
  recipientName?: string
  variant?: string
}

// ============================================================================
// Helpers
// ============================================================================

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function isRecipientAllowed(to: string, logger: Logger): boolean {
  // A member who signed in with Apple may have no address (''). In a batch, one
  // empty recipient makes Resend refuse the whole request.
  if (!to?.trim()) return false
  const allowedRecipients = Deno.env.get('EMAIL_ALLOWED_RECIPIENTS')
  if (!allowedRecipients || allowedRecipients.trim() === '') return true
  const allowedList = allowedRecipients.split(',').map(e => e.trim().toLowerCase())
  const isAllowed = allowedList.includes(to.toLowerCase())
  if (!isAllowed) {
    logger.info('Recipient not on whitelist, skipping email', {
      recipient: to,
      whitelistCount: allowedList.length,
    })
  }
  return isAllowed
}

// ============================================================================
// Suppression list (bounce / complaint / unsubscribe)
// ============================================================================
// Audit (High): transactional mail had NO suppression — only outreach
// campaigns filtered email_sends.status. Continuing to mail hard-bounces and
// spam-complainers tanks sender reputation (and deliverability for ALL mail,
// including auth/magic-link) and is a CAN-SPAM/GDPR problem. resend-webhook
// already records these statuses onto email_sends.status.
// The rule, its lookups and the one-time release of a bounce live in
// ./suppression.ts, shared by single sends and batches.

// ============================================================================
// Record send to database
// ============================================================================

async function recordSend(
  supabase: SupabaseClient,
  params: {
    resendEmailId: string | null
    templateKey: string
    campaignId?: string
    recipientEmail: string
    recipientId?: string
    recipientRole?: string
    recipientCountry?: string
    subject: string
    status?: string
    variant?: string
    metadata?: Record<string, unknown>
  },
  logger: Logger
): Promise<void> {
  try {
    const { error } = await supabase.from('email_sends').insert({
      resend_email_id: params.resendEmailId,
      template_key: params.templateKey,
      campaign_id: params.campaignId || null,
      recipient_email: params.recipientEmail,
      recipient_id: params.recipientId || null,
      recipient_role: params.recipientRole || null,
      recipient_country: params.recipientCountry || null,
      subject: params.subject,
      status: params.status || 'sent',
      variant: params.variant || null,
      metadata: params.metadata || {},
    })
    if (error) {
      logger.warn('Failed to record email send', { error: error.message, recipient: params.recipientEmail })
      captureException(new Error(`DB record send failed: ${error.message}`), {
        functionName: 'email-sender/recordSend',
        tags: { template_key: params.templateKey, ...(params.campaignId ? { campaign_id: params.campaignId } : {}) },
        extra: { recipient: params.recipientEmail },
      })
    }
  } catch (err) {
    logger.warn('Error recording email send', {
      error: err instanceof Error ? err.message : 'Unknown',
      recipient: params.recipientEmail,
    })
    captureException(err, {
      functionName: 'email-sender/recordSend',
      tags: { template_key: params.templateKey, ...(params.campaignId ? { campaign_id: params.campaignId } : {}) },
      extra: { recipient: params.recipientEmail },
    })
  }
}

// ============================================================================
// Individual Send with Tracking
// ============================================================================

/**
 * Send a single email via Resend with retry logic, tags, and DB recording.
 */
export async function sendTrackedEmail(params: {
  supabase: SupabaseClient
  resendApiKey: string
  to: string
  subject: string
  html: string
  text: string
  templateKey: string
  campaignId?: string
  recipientId?: string
  recipientRole?: string
  recipientCountry?: string
  logger: Logger
  isTest?: boolean
  /** Optional metadata stamped onto the SUCCESS row in email_sends (jsonb).
   *  Lets callers key precise idempotency/lookup off a stable id (e.g.
   *  { digest, publisher_id, week_start }) instead of fuzzy subject matching.
   *  Omitted → {} (unchanged for existing callers). */
  metadata?: Record<string, unknown>
  /** About the person's own account (closed, open again): only a permanent
   *  bounce or a spam complaint stops it, and it carries no unsubscribe link. */
  accountNotice?: boolean
  /** The mail service sends one email per key in 24 hours, whatever is retried. */
  idempotencyKey?: string
}): Promise<SendResult> {
  const { supabase, resendApiKey, to, subject, html, text, templateKey,
    campaignId, recipientId, recipientRole, recipientCountry, logger, isTest, metadata, accountNotice = false, idempotencyKey } = params

  if (!isRecipientAllowed(to, logger)) {
    return { success: true, skipped: 'whitelist' }
  }

  // Near the monthly allowance, bulk email gives way to sign-in email. Not an
  // error and not retried: the email is dropped.
  if (await isHeldByQuota(supabase, templateKey, false, logger)) {
    return { success: false, held: true, error: 'quota_hold' }
  }

  if (accountNotice) {
    const refusal = await accountMailRefusal(supabase, to, logger)
    if (refusal) return { success: true, skipped: 'suppressed', refusal }
  } else if (await isSuppressed(supabase, to, logger)) {
    logger.info('Recipient suppressed (bounced/complained/unsubscribed), skipping email', {
      recipient: to,
      templateKey,
    })
    return { success: true, skipped: 'suppressed' }
  }

  const tags = [
    { name: 'template_key', value: templateKey },
  ]
  if (campaignId) {
    tags.push({ name: 'campaign_id', value: campaignId })
  }
  if (isTest) {
    tags.push({ name: 'test', value: 'true' })
  }

  let lastError = ''
  for (let retryCount = 0; retryCount <= MAX_RETRIES; retryCount++) {
    try {
      const response = await fetch(RESEND_API_URL, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
          ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
        },
        body: JSON.stringify({
          from: SENDER_EMAIL,
          to,
          reply_to: REPLY_TO_EMAIL,
          subject,
          html,
          text,
          tags,
          ...(accountNotice ? {} : {
            headers: {
              'List-Unsubscribe': `<${UNSUBSCRIBE_URL}>, <${UNSUBSCRIBE_MAILTO}>`,
              'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
            },
          }),
        }),
      })

      if (response.status === 429 && retryCount < MAX_RETRIES) {
        const retryAfter = response.headers.get('Retry-After')
        const delayMs = computeRetryDelayMs(retryAfter, retryCount)
        logger.warn('Rate limited, retrying', { recipient: to, retryCount: retryCount + 1, delayMs })
        await delay(delayMs)
        continue
      }

      if (response.status >= 500 && retryCount < MAX_RETRIES) {
        const delayMs = RETRY_DELAY_BASE_MS * Math.pow(2, retryCount)
        logger.warn('Server error, retrying', { status: response.status, recipient: to, retryCount: retryCount + 1, delayMs })
        await delay(delayMs)
        continue
      }

      if (!response.ok) {
        const errorData = await response.text()
        lastError = `Resend API error: ${response.status} - ${errorData}`
        logger.error('Resend API error', { status: response.status, error: errorData, recipient: to })
        captureException(new Error(lastError), {
          functionName: 'email-sender/sendTrackedEmail',
          tags: { template_key: templateKey, ...(campaignId ? { campaign_id: campaignId } : {}), http_status: String(response.status) },
          extra: { recipient: to },
        })
        // Record as failed
        await recordSend(supabase, {
          resendEmailId: null, templateKey, campaignId,
          recipientEmail: to, recipientId, recipientRole, recipientCountry,
          subject, status: 'failed', metadata: { error: lastError },
        }, logger)
        // 409: this key is already in use, so an email may be on its way.
        return { success: false, error: lastError, ...(response.status >= 500 || response.status === 409 ? { uncertain: true } : {}) }
      }

      const result = await response.json()
      const resendEmailId = result.id

      logger.info('Email sent successfully', { emailId: resendEmailId, recipient: to })

      // Record successful send
      if (!isTest) {
        await recordSend(supabase, {
          resendEmailId, templateKey, campaignId,
          recipientEmail: to, recipientId, recipientRole, recipientCountry,
          subject, metadata,
        }, logger)
      }

      return { success: true, resendEmailId }
    } catch (error) {
      lastError = error instanceof Error ? error.message : 'Unknown error'
      if (retryCount < MAX_RETRIES) {
        const delayMs = RETRY_DELAY_BASE_MS * Math.pow(2, retryCount)
        logger.warn('Network error, retrying', { error: lastError, recipient: to, retryCount: retryCount + 1, delayMs })
        await delay(delayMs)
        continue
      }
    }
  }

  logger.error('Failed to send email after retries', { error: lastError, recipient: to })
  captureException(new Error(`Email send failed after ${MAX_RETRIES} retries: ${lastError}`), {
    functionName: 'email-sender/sendTrackedEmail',
    tags: { template_key: templateKey, ...(campaignId ? { campaign_id: campaignId } : {}) },
    extra: { recipient: to, maxRetries: MAX_RETRIES },
  })
  await recordSend(supabase, {
    resendEmailId: null, templateKey, campaignId,
    recipientEmail: to, recipientId, recipientRole, recipientCountry,
    subject, status: 'failed', metadata: { error: lastError },
  }, logger)
  return { success: false, error: lastError, uncertain: true }
}

// ============================================================================
// Batch Send with Tracking
// ============================================================================

interface ResendBatchResponse {
  data?: Array<{ id: string }>
  errors?: Array<{ index: number; message: string }>
}

async function sendBatchWithRetry(
  resendApiKey: string,
  // deno-lint-ignore no-explicit-any
  emailPayloads: Array<Record<string, any>>,
  logger: Logger,
  retryCount = 0
): Promise<{ sent: string[]; failed: Array<{ email: string; error: string }>; resendEmailIds: string[] }> {
  const sent: string[] = []
  const failed: Array<{ email: string; error: string }> = []
  const resendEmailIds: string[] = []

  try {
    const response = await fetch(RESEND_BATCH_API_URL, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
        'x-batch-validation': 'permissive',
      },
      body: JSON.stringify(emailPayloads),
    })

    if (response.status === 429 && retryCount < MAX_RETRIES) {
      const retryAfter = response.headers.get('Retry-After')
      const delayMs = computeRetryDelayMs(retryAfter, retryCount)
      logger.warn('Batch rate limited, retrying', { batchSize: emailPayloads.length, retryCount: retryCount + 1, delayMs })
      await delay(delayMs)
      return sendBatchWithRetry(resendApiKey, emailPayloads, logger, retryCount + 1)
    }

    if (response.status >= 500 && retryCount < MAX_RETRIES) {
      const delayMs = RETRY_DELAY_BASE_MS * Math.pow(2, retryCount)
      logger.warn('Batch server error, retrying', { status: response.status, batchSize: emailPayloads.length, retryCount: retryCount + 1 })
      await delay(delayMs)
      return sendBatchWithRetry(resendApiKey, emailPayloads, logger, retryCount + 1)
    }

    if (!response.ok) {
      const errorData = await response.text()
      logger.error('Batch API error', { status: response.status, error: errorData, batchSize: emailPayloads.length })
      captureException(new Error(`Batch API error: ${response.status} - ${errorData}`), {
        functionName: 'email-sender/sendBatchWithRetry',
        tags: { http_status: String(response.status) },
        extra: { batchSize: emailPayloads.length },
      })
      emailPayloads.forEach(p => {
        failed.push({ email: p.to, error: `Batch API error: ${response.status}` })
      })
      return { sent, failed, resendEmailIds }
    }

    const result: ResendBatchResponse = await response.json()

    const failedIndices = new Set<number>()
    if (result.errors?.length) {
      result.errors.forEach(err => {
        failedIndices.add(err.index)
        const email = emailPayloads[err.index]?.to || `index-${err.index}`
        failed.push({ email, error: err.message })
      })
    }

    emailPayloads.forEach((payload, index) => {
      if (!failedIndices.has(index)) {
        sent.push(payload.to)
      }
    })

    if (result.data) {
      resendEmailIds.push(...result.data.map(d => d.id))
    }

    logger.info('Batch sent', {
      batchSize: emailPayloads.length,
      sent: sent.length,
      failed: failed.length,
      emailIds: resendEmailIds.slice(0, 5),
    })

    return { sent, failed, resendEmailIds }
  } catch (error) {
    if (retryCount < MAX_RETRIES) {
      const delayMs = RETRY_DELAY_BASE_MS * Math.pow(2, retryCount)
      logger.warn('Batch network error, retrying', {
        error: error instanceof Error ? error.message : 'Unknown',
        batchSize: emailPayloads.length,
        retryCount: retryCount + 1,
      })
      await delay(delayMs)
      return sendBatchWithRetry(resendApiKey, emailPayloads, logger, retryCount + 1)
    }

    const errorMessage = error instanceof Error ? error.message : 'Unknown error'
    logger.error('Batch failed after retries', { error: errorMessage, batchSize: emailPayloads.length })
    captureException(error, {
      functionName: 'email-sender/sendBatchWithRetry',
      extra: { batchSize: emailPayloads.length, maxRetries: MAX_RETRIES },
    })
    emailPayloads.forEach(p => {
      failed.push({ email: p.to, error: errorMessage })
    })
    return { sent, failed, resendEmailIds }
  }
}

/**
 * Send tracked batch emails via Resend Batch API.
 * Records each successful send in email_sends.
 */
export async function sendTrackedBatch(params: {
  supabase: SupabaseClient
  resendApiKey: string
  recipients: RecipientInfo[]
  subject: string
  html: string
  text: string
  templateKey: string
  campaignId?: string
  logger: Logger
  /** Optional per-recipient rendering. Returns {html, text, subject} overrides for each recipient.
   *  Used to personalize emails (e.g. greeting by name) which improves deliverability
   *  by making each email's content unique instead of byte-identical. */
  renderForRecipient?: (recipient: RecipientInfo) => { html: string; text: string; subject: string }
  /** Optional metadata stamped onto every SUCCESS row in email_sends (jsonb).
   *  Lets callers key precise idempotency/lookup off a stable id (e.g.
   *  { vacancy_id }) instead of fuzzy subject matching. Omitted → {} (unchanged
   *  for existing callers). Failure rows keep their own { error } metadata. */
  metadata?: Record<string, unknown>
}): Promise<BatchSendResult> {
  const { supabase, resendApiKey, recipients, subject, html, text,
    templateKey, campaignId, logger, renderForRecipient, metadata } = params

  const startTime = Date.now()
  const allSent: string[] = []
  const allFailed: string[] = []
  const allResendIds: string[] = []

  // A batch is always bulk (openings, campaigns). Near the monthly allowance
  // it is dropped whole, before any lookup, so sign-in email keeps its room.
  if (await isHeldByQuota(supabase, templateKey, true, logger)) {
    return {
      success: false,
      held: true,
      sent: [],
      failed: recipients.map(r => r.email),
      resendEmailIds: [],
      stats: { totalRecipients: recipients.length, sent: 0, failed: recipients.length, durationMs: Date.now() - startTime, batchApiCalls: 0 },
    }
  }

  // Filter through whitelist, then drop suppressed recipients
  // (bounced/complained/unsubscribed) so we never re-mail addresses that
  // damage sender reputation.
  const whitelisted = recipients.filter(r => isRecipientAllowed(r.email, logger))
  const suppressedSet = await getSuppressedSet(supabase, whitelisted.map(r => r.email), logger)
  const filtered = whitelisted.filter(r => {
    if (suppressedSet.has(r.email.toLowerCase())) {
      logger.info('Recipient suppressed (bounced/complained/unsubscribed), skipping batch email', {
        recipient: r.email,
        templateKey,
      })
      return false
    }
    return true
  })
  if (filtered.length === 0) {
    logger.info('No recipients after whitelist + suppression filtering')
    return {
      success: true, sent: [], failed: [], resendEmailIds: [],
      stats: { totalRecipients: 0, sent: 0, failed: 0, durationMs: 0, batchApiCalls: 0 },
    }
  }

  const tags = [{ name: 'template_key', value: templateKey }]
  if (campaignId) tags.push({ name: 'campaign_id', value: campaignId })

  const totalBatches = Math.ceil(filtered.length / BATCH_SIZE)
  logger.info('Starting tracked batch send', {
    totalRecipients: filtered.length,
    totalBatches,
  })

  for (let i = 0; i < filtered.length; i += BATCH_SIZE) {
    const batch = filtered.slice(i, i + BATCH_SIZE)
    const batchNumber = Math.floor(i / BATCH_SIZE) + 1

    logger.info(`Processing batch ${batchNumber}/${totalBatches}`, { batchSize: batch.length })

    const emailPayloads = batch.map(r => {
      // Per-recipient rendering creates unique HTML per email (improves deliverability)
      const content = renderForRecipient
        ? renderForRecipient(r)
        : { html, text, subject }

      return {
        from: SENDER_EMAIL,
        to: r.email,
        reply_to: REPLY_TO_EMAIL,
        subject: content.subject,
        html: content.html,
        text: content.text,
        tags,
        headers: {
          'List-Unsubscribe': `<${UNSUBSCRIBE_URL}>, <${UNSUBSCRIBE_MAILTO}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
      }
    })

    const batchResult = await sendBatchWithRetry(resendApiKey, emailPayloads, logger)

    allSent.push(...batchResult.sent)
    allFailed.push(...batchResult.failed.map(f => f.email))
    allResendIds.push(...batchResult.resendEmailIds)

    // Record sends to database
    const sendRows = batch
      .filter(r => batchResult.sent.includes(r.email))
      .map((r, idx) => {
        const recipientSubject = renderForRecipient
          ? renderForRecipient(r).subject
          : subject
        return {
          resend_email_id: batchResult.resendEmailIds[idx] || null,
          template_key: templateKey,
          campaign_id: campaignId || null,
          recipient_email: r.email,
          recipient_id: r.recipientId || null,
          recipient_role: r.recipientRole || null,
          recipient_country: r.recipientCountry || null,
          subject: recipientSubject,
          status: 'sent',
          variant: r.variant || null,
          metadata: metadata || {},
        }
      })

    if (sendRows.length > 0) {
      const { error } = await supabase.from('email_sends').insert(sendRows)
      if (error) {
        logger.warn('Failed to record batch sends', { error: error.message, count: sendRows.length })
        captureException(new Error(`DB batch send recording failed: ${error.message}`), {
          functionName: 'email-sender/sendTrackedBatch',
          tags: { template_key: templateKey, ...(campaignId ? { campaign_id: campaignId } : {}) },
          extra: { rowCount: sendRows.length },
        })
      }
    }

    // Record failures
    const failRows = batch
      .filter(r => batchResult.failed.some(f => f.email === r.email))
      .map(r => {
        const recipientSubject = renderForRecipient
          ? renderForRecipient(r).subject
          : subject
        return {
          resend_email_id: null,
          template_key: templateKey,
          campaign_id: campaignId || null,
          recipient_email: r.email,
          recipient_id: r.recipientId || null,
          recipient_role: r.recipientRole || null,
          recipient_country: r.recipientCountry || null,
          subject: recipientSubject,
          status: 'failed',
          variant: r.variant || null,
          metadata: { error: batchResult.failed.find(f => f.email === r.email)?.error },
        }
      })

    if (failRows.length > 0) {
      const { error } = await supabase.from('email_sends').insert(failRows)
      if (error) {
        logger.warn('Failed to record batch failures', { error: error.message, count: failRows.length })
        captureException(new Error(`DB batch failure recording failed: ${error.message}`), {
          functionName: 'email-sender/sendTrackedBatch',
          tags: { template_key: templateKey, ...(campaignId ? { campaign_id: campaignId } : {}) },
          extra: { rowCount: failRows.length },
        })
      }
    }

    if (i + BATCH_SIZE < filtered.length) {
      await delay(BATCH_API_DELAY_MS)
    }
  }

  const durationMs = Date.now() - startTime
  const stats = {
    totalRecipients: filtered.length,
    sent: allSent.length,
    failed: allFailed.length,
    durationMs,
    batchApiCalls: totalBatches,
  }

  logger.info('Tracked batch send completed', { ...stats })

  return {
    success: allFailed.length === 0,
    sent: allSent,
    failed: allFailed,
    resendEmailIds: allResendIds,
    stats,
  }
}
