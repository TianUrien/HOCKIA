// deno-lint-ignore-file no-explicit-any
import { getServiceClient } from '../_shared/supabase-client.ts'
import { captureException } from '../_shared/sentry.ts'
import { corsHeaders } from '../_shared/cors.ts'
import { assertServiceRole } from '../_shared/webhook-auth.ts'
import {
  digestSpreadMs,
  ProfileViewWebhookPayload,
  RecipientData,
  ViewerProfile,
  composeStatsLine,
  composeTrendLine,
  generateEmailHtml,
  generateEmailText,
  profileViewsCtaLabel,
  profileViewsFallbackSubject,
  viewCountPhrase,
} from '../_shared/profile-views-email.ts'
import { renderTemplate } from '../_shared/email-renderer.ts'
import { type MemberLanguage, readMemberLanguage } from '../_shared/member-language.ts'
import { sendTrackedEmail, createLogger } from '../_shared/email-sender.ts'

/**
 * ============================================================================
 * Profile View Digest Email Edge Function
 * ============================================================================
 *
 * Purpose:
 * - Sends a daily digest email summarising who viewed the user's profile
 * - Triggered by database webhook on INSERT to profile_view_email_queue
 * - pg_cron runs enqueue_profile_view_emails() daily at 4:00 AM UTC
 *
 * Safety guarantees:
 * 1. Only processes real accounts (is_test_account = false)
 * 2. Respects notify_profile_views preference
 * 3. EMAIL_ALLOWED_RECIPIENTS whitelist for staging safety
 *
 * Webhook configuration:
 * - Trigger on: INSERT on profile_view_email_queue table
 * ============================================================================
 */

Deno.serve(async (req: Request) => {
  const correlationId = crypto.randomUUID().slice(0, 8)
  const logger = createLogger('NOTIFY_PROFILE_VIEWS', correlationId)

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  // SECURITY (2026-08-08): `verify_jwt` only proves the caller sent *a* valid
  // Supabase JWT — and the anon key is public. Database webhooks call us with a
  // service_role token, which an attacker cannot mint. See _shared/webhook-auth.ts.
  const unauthorized = assertServiceRole(req)
  if (unauthorized) return unauthorized

  try {
    logger.info('=== Received webhook request ===')

    const resendApiKey = Deno.env.get('RESEND_API_KEY')

    if (!resendApiKey) {
      logger.error('RESEND_API_KEY not configured')
      return new Response(
        JSON.stringify({ error: 'RESEND_API_KEY not configured' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Parse the webhook payload
    const payload: ProfileViewWebhookPayload = await req.json()
    logger.info('Parsed payload', {
      type: payload.type,
      table: payload.table,
      queueId: payload.record?.id,
      recipientId: payload.record?.recipient_id,
      uniqueViewers: payload.record?.unique_viewers,
    })

    // Only process profile_view_email_queue events
    if (payload.table !== 'profile_view_email_queue') {
      logger.info('Ignoring non-queue event')
      return new Response(
        JSON.stringify({ message: 'Ignored - not a profile view email queue event' }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (payload.type !== 'INSERT') {
      logger.info('Ignoring non-INSERT event', { type: payload.type })
      return new Response(
        JSON.stringify({ message: 'Ignored - not a new queue entry' }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const queueRecord = payload.record
    const supabase = getServiceClient()

    // Fetch recipient profile
    const { data: recipient, error: recipientError } = await supabase
      .from('profiles')
      .select('id, email, full_name, is_test_account, onboarding_completed, notify_profile_views')
      .eq('id', queueRecord.recipient_id)
      .single()

    if (recipientError || !recipient) {
      logger.error('Failed to fetch recipient profile', { error: recipientError?.message })
      return new Response(
        JSON.stringify({ error: 'Failed to fetch recipient profile' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    logger.info('Fetched recipient', {
      recipientId: recipient.id,
      name: recipient.full_name,
      isTestAccount: recipient.is_test_account,
      notifyProfileViews: recipient.notify_profile_views,
    })

    // Safety check: skip test accounts
    if (recipient.is_test_account) {
      logger.info('Ignoring digest for test account', { recipientId: recipient.id })
      await markQueueProcessed(supabase, queueRecord.id, logger)
      return new Response(
        JSON.stringify({ message: 'Ignored - recipient is a test account' }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Skip recipients who haven't completed onboarding or have no email
    if (!recipient.onboarding_completed) {
      logger.info('Ignoring digest - recipient has not completed onboarding', { recipientId: recipient.id })
      await markQueueProcessed(supabase, queueRecord.id, logger)
      return new Response(
        JSON.stringify({ message: 'Ignored - recipient has not completed onboarding' }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (!recipient.email) {
      logger.info('Ignoring digest - recipient has no email address', { recipientId: recipient.id })
      await markQueueProcessed(supabase, queueRecord.id, logger)
      return new Response(
        JSON.stringify({ message: 'Ignored - recipient has no email address' }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Check notification preference
    if (recipient.notify_profile_views === false) {
      logger.info('Recipient has disabled profile view digest emails', { recipientId: recipient.id })
      await markQueueProcessed(supabase, queueRecord.id, logger)
      return new Response(
        JSON.stringify({ message: 'Ignored - recipient disabled profile view digests' }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Fetch top viewer profiles
    let viewers: ViewerProfile[] = []
    if (queueRecord.top_viewer_ids && queueRecord.top_viewer_ids.length > 0) {
      const { data: viewerProfiles, error: viewerError } = await supabase
        .from('profiles')
        .select('id, full_name, role, avatar_url, base_location')
        .in('id', queueRecord.top_viewer_ids)

      if (viewerError) {
        logger.error('Failed to fetch viewer profiles', { error: viewerError.message })
      } else if (viewerProfiles) {
        // Preserve order from top_viewer_ids
        const viewerMap = new Map<string, ViewerProfile>()
        for (const vp of viewerProfiles) {
          viewerMap.set(vp.id, vp as ViewerProfile)
        }
        viewers = queueRecord.top_viewer_ids
          .map(id => viewerMap.get(id))
          .filter((v): v is ViewerProfile => v !== undefined)
      }
    }

    logger.info('Fetched viewer profiles', { count: viewers.length })

    // Role breakdown + week-over-week trend, both computed at enqueue time
    // (queue columns). Empty strings on pre-upgrade rows — the template
    // paragraphs are conditional and simply drop.
    // The recipient's interface language, read on its own (fails to English).
    const language = await readMemberLanguage(supabase, recipient.id)
    const statsFor = (lang: MemberLanguage) => ({
      uniqueViewers: queueRecord.unique_viewers,
      totalViews: queueRecord.total_views,
      anonymousViewers: queueRecord.anonymous_viewers,
      statsLine: composeStatsLine(queueRecord.viewers_by_role ?? null, lang),
      trendLine: composeTrendLine(queueRecord.total_views, queueRecord.views_prior_7d ?? null, lang),
    })
    const stats = statsFor(language)

    const HOCKIA_BASE_URL = Deno.env.get('PUBLIC_SITE_URL') ?? 'https://inhockia.com'

    // Built for the language of the row actually used.
    const templateVars = (lang: MemberLanguage) => {
      const s = statsFor(lang)
      return {
        first_name: recipient.full_name?.split(' ')[0]?.trim() || (lang === 'es' ? '' : 'there'),
        view_count: viewCountPhrase(s.uniqueViewers, lang),
        unique_viewers: String(s.uniqueViewers),
        total_views: String(s.totalViews),
        anonymous_viewers: String(s.anonymousViewers),
        stats_line: s.statsLine,
        trend_line: s.trendLine,
        // The Home Pulse carries the weekly-visibility card — a richer landing
        // than the old dashboard viewers deep-link (2026-07 digest UX lesson:
        // land people where the next action is).
        // ?tab=pulse is REQUIRED since Feed became the default tab (2026-07-27):
        // bare /home now lands on the feed, which carries no visibility card.
        cta_url: `${HOCKIA_BASE_URL}/home?tab=pulse`,
        // Label matches the destination: the Pulse (visibility card when it
        // applies), NOT the viewers list — don't promise that list.
        cta_label: profileViewsCtaLabel(lang),
        settings_url: `${HOCKIA_BASE_URL}/settings`,
      }
    }

    // Try DB template, fall back to hardcoded
    let subject: string
    let emailHtml: string
    let emailText: string

    const rendered = await renderTemplate(supabase, 'profile_view_digest', templateVars, language)
    if (rendered) {
      subject = rendered.subject
      emailHtml = rendered.html
      emailText = rendered.text
      logger.info('Using DB template for profile_view_digest', { language: rendered.language })
    } else {
      emailHtml = generateEmailHtml(recipient as RecipientData, viewers, stats, language)
      emailText = generateEmailText(recipient as RecipientData, viewers, stats, language)
      subject = profileViewsFallbackSubject(stats.uniqueViewers, language)
      logger.info('Falling back to hardcoded template', { language })
    }

    // The weekly generator inserts every recipient's queue row in one
    // statement, and each INSERT fires this webhook at once — 63 sends in
    // the same second on 2026-09-21 blew through Resend's 10 req/s and six
    // members never got their digest (Sentry SUPABASE-EDGE-FUNCTIONS-B).
    // Spread the burst: each invocation waits a random slice of a window
    // sized to its batch (the rows sharing its created_at) before its single
    // send, which keeps the batch under the limit; the sender's own 429 retry
    // with jitter covers the residue. 2026-10-28: the window was a fixed 8 s
    // and 4 of 122 digests failed on 2026-10-26.
    const { count: batchSize, error: batchError } = await supabase
      .from('profile_view_email_queue')
      .select('id', { count: 'exact', head: true })
      .eq('created_at', queueRecord.created_at)
    if (batchError) logger.warn('Could not size the digest batch', { error: batchError.message })
    const spreadMs = digestSpreadMs(batchError ? null : batchSize)
    await new Promise((resolve) => setTimeout(resolve, Math.floor(Math.random() * spreadMs)))

    // Send tracked email
    const result = await sendTrackedEmail({
      supabase,
      resendApiKey,
      to: recipient.email,
      subject,
      html: emailHtml,
      text: emailText,
      templateKey: 'profile_view_digest',
      recipientId: recipient.id,
      logger,
    })

    // A row is processed only once the email actually went out. A failed
    // send leaves processed_at NULL so the failure stays visible in the
    // queue (founder ruling 2026-09-24: no resend of missed digests —
    // next week's covers them — but never mark a miss as done).
    // Dropped on purpose by the quota guard (_shared/email-quota.ts): not a
    // failure, nothing to retry, and no send is recorded.
    // The row stays unprocessed, like any digest that did not go out; next
    // week's digest covers it.
    if (result.held) {
      logger.info('Profile view digest not sent: bulk email is on hold')
      return new Response(JSON.stringify({ success: true, held: true }), {
        status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    if (!result.success) {
      logger.error('Failed to send profile view digest email', { error: result.error })
      return new Response(
        JSON.stringify({ error: 'Failed to send email', details: result.error }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    await markQueueProcessed(supabase, queueRecord.id, logger)

    logger.info('=== Profile view digest email sent successfully ===', {
      recipient: recipient.email,
      subject,
      uniqueViewers: stats.uniqueViewers,
      resendEmailId: result.resendEmailId,
    })

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Profile view digest email sent',
        recipient: recipient.email,
        uniqueViewers: stats.uniqueViewers,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )

  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error'
    logger.error('Unhandled error', { error: errorMessage })
    captureException(error, { functionName: 'notify-profile-views', correlationId })
    return new Response(
      JSON.stringify({ error: 'Internal server error', details: errorMessage }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})

/**
 * Mark a queue row as processed (audit trail).
 */
async function markQueueProcessed(
  supabase: any,
  queueId: string,
  logger: { error: (msg: string, meta?: Record<string, unknown>) => void }
): Promise<void> {
  const { error } = await supabase
    .from('profile_view_email_queue')
    .update({ processed_at: new Date().toISOString() })
    .eq('id', queueId)

  if (error) {
    logger.error('Failed to mark queue row as processed', {
      queueId,
      error: error.message,
    })
  }
}
