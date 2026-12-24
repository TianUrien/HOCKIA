// deno-lint-ignore-file no-explicit-any
import { getServiceClient } from '../_shared/supabase-client.ts'
import { captureException } from '../_shared/sentry.ts'
import { corsHeaders } from '../_shared/cors.ts'
import { assertServiceRole } from '../_shared/webhook-auth.ts'
import { renderTemplate } from '../_shared/email-renderer.ts'
import { sendTrackedEmail } from '../_shared/email-sender.ts'
import { EMAIL_LOGO_HTML } from '../_shared/email-brand.ts'
import { emailPositionLabel, readMemberLanguage, spanishPositionLabel } from '../_shared/member-language.ts'

/**
 * ============================================================================
 * Weekly Pending-Applications Digest (Task 1 of the application response loop)
 * ============================================================================
 *
 * Triggered by database webhook on INSERT to application_digest_queue
 * (pg_cron runs enqueue_application_digests() Mondays 09:00 UTC).
 *
 * Sends the publisher ONE email listing their pending applications, each
 * with a "Review" link to the applicant review in the app. Only sent while
 * something is waiting (the enqueue only queues publishers with pending
 * applications, and this function skips when none is still pending).
 *
 * B2 (20261009100000_b2_club_reminders.sql, founder spec 9 Oct 2026): the
 * one-click Good fit / Maybe / Not a fit token buttons are gone — decisions
 * happen in the app, where Hockia AI drafts the decline note. No new
 * email_action_tokens are minted. Links in emails already sent keep working:
 * the application-action endpoint and the /email-action page are unchanged.
 *
 * Idempotency: one send per (publisher, week) — checked against email_sends
 * via metadata.week_start before sending (webhook double-delivery safe).
 * ============================================================================
 */

const MAX_ROWS = 10

interface QueueRecord {
  id: string
  publisher_id: string
  week_start: string
  application_ids: string[]
  attempts: number
}

interface PendingRow {
  id: string
  applicant_id: string | null
  opportunity_id: string | null
  applicant_name: string
  position: string | null
  opportunity_title: string
  days_waiting: number
}

function createLogger(correlationId: string) {
  const prefix = `[NOTIFY_APPLICATION_DIGEST][${correlationId}]`
  return {
    info: (msg: string, meta?: Record<string, unknown>) => console.log(`${prefix} ${msg}`, meta ?? ''),
    warn: (msg: string, meta?: Record<string, unknown>) => console.warn(`${prefix} ${msg}`, meta ?? ''),
    error: (msg: string, meta?: Record<string, unknown>) => console.error(`${prefix} ${msg}`, meta ?? ''),
  }
}

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

Deno.serve(async (req: Request) => {
  const correlationId = crypto.randomUUID().slice(0, 8)
  const logger = createLogger(correlationId)

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  // SECURITY (2026-08-08): `verify_jwt` only proves the caller sent *a* valid
  // Supabase JWT — and the anon key is public. Database webhooks call us with a
  // service_role token, which an attacker cannot mint. See _shared/webhook-auth.ts.
  const unauthorized = assertServiceRole(req)
  if (unauthorized) return unauthorized

  try {
    const resendApiKey = Deno.env.get('RESEND_API_KEY')
    if (!resendApiKey) {
      logger.error('RESEND_API_KEY not configured')
      return json(500, { error: 'RESEND_API_KEY not configured' })
    }

    const payload = await req.json()
    if (payload.table !== 'application_digest_queue' || payload.type !== 'INSERT') {
      return json(200, { message: 'Ignored - not an application digest queue INSERT' })
    }

    const queueRecord = payload.record as QueueRecord
    const supabase = getServiceClient()
    const IS_STAGING = (Deno.env.get('SUPABASE_URL') ?? '').includes('ivjkdaylalhsteyyclvl')

    logger.info('Processing digest', {
      queueId: queueRecord.id,
      publisherId: queueRecord.publisher_id,
      weekStart: queueRecord.week_start,
      applicationCount: queueRecord.application_ids?.length,
    })

    const markProcessed = async () => {
      const { error } = await supabase
        .from('application_digest_queue')
        .update({ processed_at: new Date().toISOString() })
        .eq('id', queueRecord.id)
      if (error) logger.error('Failed to mark queue row processed', { error: error.message })
    }
    const recordFailure = async (message: string) => {
      const { error } = await supabase
        .from('application_digest_queue')
        .update({ attempts: (queueRecord.attempts ?? 0) + 1, last_error: message.slice(0, 500) })
        .eq('id', queueRecord.id)
      if (error) logger.error('Failed to record queue failure', { error: error.message })
    }

    // ── Publisher eligibility (re-checked at send time) ──
    const { data: publisher, error: publisherError } = await supabase
      .from('profiles')
      .select('id, email, full_name, role, is_test_account, onboarding_completed, notify_applications')
      .eq('id', queueRecord.publisher_id)
      .single()

    if (publisherError || !publisher) {
      await recordFailure(`publisher fetch failed: ${publisherError?.message}`)
      return json(500, { error: 'Failed to fetch publisher profile' })
    }

    if (
      (publisher.is_test_account && !IS_STAGING) ||
      !publisher.onboarding_completed ||
      !publisher.email ||
      publisher.notify_applications === false
    ) {
      logger.info('Publisher not eligible, skipping', { publisherId: publisher.id })
      await markProcessed()
      return json(200, { message: 'Ignored - publisher not eligible' })
    }

    // ── Master switch re-check ──
    const { data: settings } = await supabase
      .from('application_response_settings')
      .select('digest_enabled')
      .maybeSingle()
    if (!settings?.digest_enabled) {
      logger.info('Digest disabled in settings, skipping')
      await markProcessed()
      return json(200, { message: 'Ignored - digest disabled' })
    }

    // The publisher's interface language (profiles.ui_language), read on its
    // own and failing to English. Spanish copy: client/src/locales/glossary.md.
    const language = await readMemberLanguage(supabase, publisher.id)
    const es = language === 'es'
    const dayWord = (n: number) => es ? `${n} día${n === 1 ? '' : 's'}` : `${n} day${n === 1 ? '' : 's'}`

    // ── Idempotency: one send per (publisher, week) ──
    const { count: alreadySent } = await supabase
      .from('email_sends')
      .select('id', { count: 'exact', head: true })
      .eq('template_key', 'application_digest')
      .eq('status', 'sent')
      .eq('recipient_id', publisher.id)
      .eq('metadata->>week_start', queueRecord.week_start)
    if (alreadySent && alreadySent > 0) {
      logger.info('Digest already sent this week, skipping', { publisherId: publisher.id })
      await markProcessed()
      return json(200, { message: 'Ignored - already sent this week' })
    }

    // ── Re-fetch the applications: only rows STILL pending on OPEN
    //    opportunities (the publisher may have triaged since enqueue) ──
    const { data: apps, error: appsError } = await supabase
      .from('opportunity_applications')
      .select(`
        id,
        applied_at,
        status,
        opportunity:opportunities (id, title, status, application_deadline),
        applicant:profiles (id, full_name, position, is_blocked, frozen_minor_at)
      `)
      .in('id', queueRecord.application_ids ?? [])
      .eq('status', 'pending')

    if (appsError) {
      await recordFailure(`applications fetch failed: ${appsError.message}`)
      return json(500, { error: 'Failed to fetch applications' })
    }

    const nowMs = Date.now()
    // Inventory hygiene: never ask the publisher to triage a listing that is
    // closed OR past its application deadline (the daily closer usually
    // catches these; this guards the mid-week race).
    const todayIso = new Date().toISOString().slice(0, 10)
    const rows: PendingRow[] = (apps ?? [])
      .filter((a: any) =>
        // Hidden-profile invariant: a banned or frozen applicant is in neither
        // the rows nor the count.
        a.applicant && !a.applicant.is_blocked && !a.applicant.frozen_minor_at &&
        a.opportunity?.status === 'open' &&
        (!a.opportunity?.application_deadline || a.opportunity.application_deadline >= todayIso))
      .map((a: any) => ({
        id: a.id,
        applicant_id: a.applicant?.id ?? null,
        opportunity_id: a.opportunity?.id ?? null,
        applicant_name: a.applicant?.full_name?.trim() || (es ? 'Postulante' : 'An applicant'),
        position: es && a.applicant?.position
          ? spanishPositionLabel(a.applicant.position) ?? emailPositionLabel(a.applicant.position)
          : a.applicant?.position ? emailPositionLabel(a.applicant.position) : null,
        opportunity_title: a.opportunity?.title ?? (es ? 'tu oportunidad' : 'your opportunity'),
        days_waiting: Math.max(0, Math.floor((nowMs - new Date(a.applied_at).getTime()) / 86_400_000)),
      }))
      .sort((a, b) => b.days_waiting - a.days_waiting)

    if (rows.length === 0) {
      logger.info('No still-pending applications, skipping', { publisherId: publisher.id })
      await markProcessed()
      return json(200, { message: 'Ignored - nothing pending anymore' })
    }

    const shown = rows.slice(0, MAX_ROWS)
    const overflow = rows.length - shown.length

    // ── Compose ──
    const HOCKIA_BASE_URL = Deno.env.get('PUBLIC_SITE_URL') ?? 'https://inhockia.com'
    const firstName = publisher.full_name?.split(' ')[0]?.trim() || (es ? '' : 'there')
    // Spanish greeting without a name is "Hola:" (glossary).
    const greetingEs = firstName ? `Hola, ${firstName}:` : 'Hola:'
    const oldest = rows[0].days_waiting
    const subject = es
      ? rows.length === 1
        ? 'Tienes 1 postulación esperando tu respuesta en Hockia'
        : `Tienes ${rows.length} postulaciones esperando tu respuesta en Hockia`
      : rows.length === 1
      ? '1 applicant is waiting for your response on Hockia'
      : `${rows.length} applicants are waiting for your response on Hockia`

    const btn = (url: string, label: string) =>
      `<a href="${url}" style="display:inline-block;padding:8px 14px;margin:2px 6px 2px 0;border-radius:8px;font-size:13px;font-weight:600;text-decoration:none;background:#7c3aed;color:#ffffff;">${label}</a>`

    const rowsHtml = shown
      .map((r) => {
        const meta = [r.position, es ? `esperando hace ${dayWord(r.days_waiting)}` : `waiting ${r.days_waiting} day${r.days_waiting === 1 ? '' : 's'}`]
          .filter(Boolean)
          .join(', ')
        // Flow-investigation fixes (2026-07-14): recruiters won't triage an
        // applicant they can't SEE — the name + an explicit link open the
        // public profile (logged-out friendly, not AASA-claimed), and the
        // role title deep-links to that opportunity's applicant list.
        const profileUrl = r.applicant_id ? `${HOCKIA_BASE_URL}/players/id/${r.applicant_id}` : null
        const applicantsUrl = r.opportunity_id
          ? `${HOCKIA_BASE_URL}/dashboard/opportunities/${r.opportunity_id}/applicants`
          : null
        // B2: one Review link per row (the applicant review), no token buttons.
        const reviewUrl = r.opportunity_id
          ? `${HOCKIA_BASE_URL}/dashboard/opportunities/${r.opportunity_id}/applicants/${r.id}`
          : applicantsUrl
        const nameHtml = profileUrl
          ? `<a href="${profileUrl}" style="color:#0e0b1a;text-decoration:none;">${escapeHtml(r.applicant_name)}</a>`
          : escapeHtml(r.applicant_name)
        const titleHtml = applicantsUrl
          ? `<a href="${applicantsUrl}" style="color:#6b6878;text-decoration:underline;">${escapeHtml(r.opportunity_title)}</a>`
          : escapeHtml(r.opportunity_title)
        return `
        <tr>
          <td style="padding:14px 0;border-bottom:1px solid #e6e3ee;">
            <div style="font-size:15px;font-weight:600;color:#0e0b1a;">${nameHtml}${
              profileUrl
                ? ` &nbsp;<a href="${profileUrl}" style="font-size:13px;font-weight:600;color:#6c2bd9;text-decoration:none;">${es ? 'Ver perfil' : 'View profile'} &rarr;</a>`
                : ''
            }</div>
            <div style="font-size:13px;color:#6b6878;margin:2px 0 2px;">${escapeHtml(meta)}</div>
            <div style="font-size:13px;color:#6b6878;margin:0 0 8px;">${titleHtml}</div>
            ${reviewUrl ? `<div>${btn(reviewUrl, es ? 'Revisar' : 'Review')}</div>` : ''}
          </td>
        </tr>`
      })
      .join('')

    // The Pulse IS the triage surface (Phase 2/3): applicants-waiting card +
    // per-role health at the top of /home for clubs AND recruiting coaches.
    // The old generic /dashboard landing lost the one publisher who clicked
    // (12-second bounce without ever reaching his applicants).
    // ?tab=pulse REQUIRED since Feed became the default tab (2026-07-27):
    // bare /home now lands on the feed, i.e. back to a generic landing and
    // exactly the bounce this link was rewritten to avoid.
    const dashboardUrl = `${HOCKIA_BASE_URL}/home?tab=pulse`
    const fallbackHtml = `<!DOCTYPE html>
<html lang="${es ? 'es' : 'en'}"><body style="margin:0;padding:0;background:#f1eff6;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px;">
    <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:12px;padding:28px;">
      <tr><td>
        ${EMAIL_LOGO_HTML}
        <div style="font-size:20px;font-weight:700;color:#0e0b1a;">${es ? escapeHtml(greetingEs) : `Hi ${escapeHtml(firstName)},`}</div>
        ${es ? `<p style="font-size:15px;color:#3f3c4d;line-height:1.5;">
          Tienes <strong>${rows.length} ${rows.length === 1 ? 'postulación' : 'postulaciones'}</strong> esperando tu respuesta.
          La más antigua espera hace <strong>${dayWord(oldest)}</strong>.
          Abre una para responder: marcarla como &ldquo;No encaja&rdquo; lleva un solo toque, y Hockia AI redacta una nota amable que puedes editar.
        </p>` : `<p style="font-size:15px;color:#3f3c4d;line-height:1.5;">
          You have <strong>${rows.length} application${rows.length === 1 ? '' : 's'}</strong> waiting for your response.
          The oldest has been waiting <strong>${oldest} day${oldest === 1 ? '' : 's'}</strong>.
          Open one to answer: marking it &ldquo;Not a fit&rdquo; takes one tap, and Hockia AI drafts a kind note you can edit.
        </p>`}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rowsHtml}</table>
        ${overflow > 0 ? `<p style="font-size:13px;color:#6b6878;">${es ? `+ ${overflow} más esperando en Hockia.` : `+ ${overflow} more waiting in Hockia.`}</p>` : ''}
        <div style="margin-top:20px;">
          <a href="${dashboardUrl}" style="display:inline-block;background:#7c3aed;color:#ffffff;padding:10px 18px;border-radius:999px;font-size:14px;font-weight:600;text-decoration:none;">${es ? 'Revisar en Hockia' : 'Review in Hockia'}</a>
        </div>
        ${es ? `<p style="font-size:12px;color:#73707c;margin-top:24px;">
          Quienes se postularon reciben un aviso cuando respondes. Una respuesta rápida, aunque sea un no, es mejor que el silencio.
          Recibes este resumen semanal solo mientras haya postulaciones esperando.
          <a href="${HOCKIA_BASE_URL}/settings" style="color:#6c2bd9;">Elige qué emails recibes en Ajustes &rarr; Notificaciones.</a>
        </p>` : `<p style="font-size:12px;color:#73707c;margin-top:24px;">
          Applicants are notified when you respond. A quick answer, even a no, beats silence.
          You receive this weekly summary only while applications are waiting.
          <a href="${HOCKIA_BASE_URL}/settings" style="color:#6c2bd9;">Change emails in Settings &rarr; Notifications.</a>
        </p>`}
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`

    const fallbackText = es
      ? [
        greetingEs,
        '',
        `Tienes ${rows.length} ${rows.length === 1 ? 'postulación' : 'postulaciones'} esperando tu respuesta (la más antigua: ${dayWord(oldest)}).`,
        '',
        ...shown.map((r) =>
          `- ${r.applicant_name}${r.position ? ` (${r.position})` : ''}, ${r.opportunity_title}, esperando hace ${dayWord(r.days_waiting)}`
        ),
        overflow > 0 ? `+ ${overflow} más esperando en Hockia.` : '',
        '',
        'Abre una para responder: marcarla como "No encaja" lleva un solo toque, y Hockia AI redacta una nota amable que puedes editar.',
        `Revisar en Hockia: ${dashboardUrl}`,
        '---',
        'Quienes se postularon reciben un aviso cuando respondes. Una respuesta rápida, aunque sea un no, es mejor que el silencio. Recibes este resumen semanal solo mientras haya postulaciones esperando.',
        `Ajustes de notificaciones: ${HOCKIA_BASE_URL}/settings`,
      ].filter((l) => l !== '').join('\n')
      : [
      `Hi ${firstName},`,
      '',
      `You have ${rows.length} application${rows.length === 1 ? '' : 's'} waiting for your response (oldest: ${oldest} day${oldest === 1 ? '' : 's'}).`,
      '',
      ...shown.map((r) =>
        `- ${r.applicant_name}${r.position ? ` (${r.position})` : ''}, ${r.opportunity_title}, waiting ${r.days_waiting} day${r.days_waiting === 1 ? '' : 's'}`
      ),
      overflow > 0 ? `+ ${overflow} more waiting in Hockia.` : '',
      '',
      'Open one to answer: marking it "Not a fit" takes one tap, and Hockia AI drafts a kind note you can edit.',
      `Review in Hockia: ${dashboardUrl}`,
      '---',
      'Applicants are notified when you respond. A quick answer, even a no, beats silence. You receive this weekly summary only while applications are waiting.',
      `Notification settings: ${HOCKIA_BASE_URL}/settings`,
    ].filter((l) => l !== '').join('\n')

    // DB template can override the layout later without a redeploy; the
    // hardcoded fallback above is what runs until one exists.
    // Used only when it is in the publisher's language.
    const renderedAny = await renderTemplate(supabase, 'application_digest', {
      first_name: firstName,
      application_count: String(rows.length),
      oldest_days: String(oldest),
      rows_html: rowsHtml,
      rows_text: fallbackText,
      cta_url: dashboardUrl,
      settings_url: `${HOCKIA_BASE_URL}/settings`,
    }, language)
    const rendered = renderedAny && renderedAny.language === language ? renderedAny : null

    const result = await sendTrackedEmail({
      supabase,
      resendApiKey,
      to: publisher.email,
      subject: rendered?.subject ?? subject,
      html: rendered?.html ?? fallbackHtml,
      text: rendered?.text ?? fallbackText,
      templateKey: 'application_digest',
      recipientId: publisher.id,
      recipientRole: publisher.role ?? undefined,
      logger,
      metadata: { digest: 'pending_applications', week_start: queueRecord.week_start },
    })

    // Dropped on purpose by the quota guard (_shared/email-quota.ts): not a
    // failure, nothing to retry, and no send is recorded.
    if (result.held) {
      await markProcessed()
      return json(200, { success: true, held: true })
    }

    if (!result.success) {
      await recordFailure(result.error ?? 'send failed')
      return json(500, { error: 'Failed to send digest email', details: result.error })
    }

    await markProcessed()
    logger.info('=== Digest sent ===', {
      publisher: publisher.id,
      pending: rows.length,
      shown: shown.length,
    })
    return json(200, { success: true, pending: rows.length, shown: shown.length })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error'
    createLogger(correlationId).error('Unhandled error', { error: message })
    captureException(error, { functionName: 'notify-application-digest', correlationId })
    return json(500, { error: 'Internal server error', details: message })
  }
})
