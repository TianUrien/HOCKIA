// deno-lint-ignore-file no-explicit-any
import { getServiceClient } from '../_shared/supabase-client.ts'
import { captureException } from '../_shared/sentry.ts'
import { corsHeaders } from '../_shared/cors.ts'
import { assertServiceRole } from '../_shared/webhook-auth.ts'
import { renderTemplate } from '../_shared/email-renderer.ts'
import { sendTrackedEmail } from '../_shared/email-sender.ts'
import { fetchSuggestions, suggestionsHtml, suggestionsText } from '../_shared/opportunity-suggestions.ts'
import { offerDateLabel } from '../_shared/offer-email.ts'
import { ensureNoteTranslation } from '../_shared/club-note-translation.ts'
import { EMAIL_LOGO_HTML } from '../_shared/email-brand.ts'
import { FOOTER_ES, readMemberLanguage } from '../_shared/member-language.ts'

/**
 * ============================================================================
 * Application status-change email (Task 3a) — shortlisted / rejected only
 * ============================================================================
 *
 * Triggered by database webhook on INSERT to application_status_email_queue.
 * enqueue_application_status_emails() (pg_cron, every 30 min) scans
 * profile_notifications kind='vacancy_application_status' with emailed_at
 * IS NULL — the same emailed_at pattern as the message digest — and batches
 * per player. 'maybe' never reaches here (the trigger no longer notifies it),
 * and a metadata->>'status' filter excludes any legacy rows.
 *
 * Copy contract: shortlisted → congratulate; rejected → honest + kind +
 * 2-3 similar open opportunities. Never "still waiting" reminders.
 * ============================================================================
 */

interface QueueRecord {
  id: string
  recipient_id: string
  batch_ts: string
  notification_ids: string[]
  attempts: number
}

interface StatusEntry {
  /**
   * 'offered' is a club's offer and 'offer_withdrawn' its withdrawal
   * (recruiting_update / offer_received, offer_withdrawn), not application status changes.
   */
  status: 'shortlisted' | 'rejected' | 'offered' | 'offer_withdrawn'
  vacancy_title: string
  club_name: string
  opportunity_id: string | null
  application_id: string | null
  /** The club's note on a decline (Figma 04 Club · Decline), when it wrote one. */
  note: string | null
  /** The club's own words, when `note` is a translation of them into the reader's language. */
  note_original?: string | null
  /** Offers only: the conversation that holds the offer card, and the last day to answer. */
  conversation_id?: string | null
  open_until?: string | null
  /** Withdrawn offers only: the application is back on the club's shortlist. */
  still_shortlisted?: boolean
}

function createLogger(correlationId: string) {
  const prefix = `[NOTIFY_APPLICATION_STATUS][${correlationId}]`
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
    if (payload.table !== 'application_status_email_queue' || payload.type !== 'INSERT') {
      return json(200, { message: 'Ignored - not a status email queue INSERT' })
    }

    const queueRecord = payload.record as QueueRecord
    const supabase = getServiceClient()
    const IS_STAGING = (Deno.env.get('SUPABASE_URL') ?? '').includes('ivjkdaylalhsteyyclvl')

    const markProcessed = async () => {
      const { error } = await supabase
        .from('application_status_email_queue')
        .update({ processed_at: new Date().toISOString() })
        .eq('id', queueRecord.id)
      if (error) logger.error('Failed to mark queue row processed', { error: error.message })
    }
    const recordFailure = async (message: string) => {
      const { error } = await supabase
        .from('application_status_email_queue')
        .update({ attempts: (queueRecord.attempts ?? 0) + 1, last_error: message.slice(0, 500) })
        .eq('id', queueRecord.id)
      if (error) logger.error('Failed to record queue failure', { error: error.message })
    }

    // ── Recipient eligibility (re-checked at send time) ──
    const { data: player, error: playerError } = await supabase
      .from('profiles')
      .select('id, email, full_name, role, is_test_account, onboarding_completed, notify_applications')
      .eq('id', queueRecord.recipient_id)
      .single()

    if (playerError || !player) {
      await recordFailure(`player fetch failed: ${playerError?.message}`)
      return json(500, { error: 'Failed to fetch player profile' })
    }

    if (
      (player.is_test_account && !IS_STAGING) ||
      !player.onboarding_completed ||
      !player.email ||
      player.notify_applications === false
    ) {
      logger.info('Player not eligible, skipping', { playerId: player.id })
      await markProcessed()
      return json(200, { message: 'Ignored - player not eligible' })
    }

    // The player's interface language (profiles.ui_language), read on its
    // own and failing to English. Spanish copy: client/src/locales/glossary.md.
    const language = await readMemberLanguage(supabase, player.id)
    const es = language === 'es'

    // ── Idempotency: one email per queue batch ──
    const { count: alreadySent } = await supabase
      .from('email_sends')
      .select('id', { count: 'exact', head: true })
      .eq('template_key', 'application_status')
      .eq('status', 'sent')
      .eq('recipient_id', player.id)
      .eq('metadata->>batch_ts', queueRecord.batch_ts)
    if (alreadySent && alreadySent > 0) {
      logger.info('Status email already sent for this batch, skipping', { playerId: player.id })
      await markProcessed()
      return json(200, { message: 'Ignored - already sent' })
    }

    // ── The status-change notifications in this batch ──
    const { data: notifications, error: notifError } = await supabase
      .from('profile_notifications')
      .select('id, kind, metadata')
      .in('id', queueRecord.notification_ids ?? [])

    if (notifError || !notifications || notifications.length === 0) {
      await recordFailure(`notifications fetch failed: ${notifError?.message ?? 'no rows'}`)
      return json(500, { error: 'Failed to fetch notifications' })
    }

    const rawEntries: StatusEntry[] = notifications
      .filter((n: any) => n.kind !== 'recruiting_update')
      .map((n: any) => ({
        status: n.metadata?.status,
        vacancy_title: n.metadata?.vacancy_title ?? (es ? 'una oportunidad' : 'an opportunity'),
        club_name: n.metadata?.club_name ?? (es ? 'un club' : 'a club'),
        opportunity_id: n.metadata?.opportunity_id ?? null,
        application_id: n.metadata?.application_id ?? null,
        note: null,
      }))
      .filter((e: any): e is StatusEntry => e.status === 'shortlisted' || e.status === 'rejected')

    // Current state of each application: an entry whose status has since
    // changed (the club changed its mind) is dropped, and a decline carries
    // the note the club sent with it.
    const appIds = rawEntries.map((e) => e.application_id).filter((v): v is string => Boolean(v))
    const currentById = new Map<string, { status: string; note: string | null; original: string | null }>()
    if (appIds.length) {
      const { data: apps } = await supabase
        .from('opportunity_applications')
        .select('id, status, ai_feedback')
        .in('id', appIds)
      for (const a of (apps ?? []) as { id: string; status: string; ai_feedback: Record<string, unknown> | null }[]) {
        const fb = a.ai_feedback && typeof a.ai_feedback === 'object' ? a.ai_feedback : null
        const note = fb && fb.status === a.status && (fb.source === 'club' || fb.source === 'ai') && typeof fb.message === 'string' ? fb.message : null
        // A note the club wrote is read in the member's language, with the
        // club's own words below it (translated here if not done at send time).
        const translation = note && fb!.source === 'club' && a.status === 'rejected'
          ? await ensureNoteTranslation(supabase, a.id, fb, language, player.id, 'notify-application-status')
          : null
        currentById.set(a.id, { status: a.status, note: translation ?? note, original: translation ? note : null })
      }
    }
    const statusEntries: StatusEntry[] = rawEntries
      .filter((e) => !e.application_id || !currentById.has(e.application_id) || currentById.get(e.application_id)!.status === e.status)
      .map((e) => {
        const current = e.status === 'rejected' && e.application_id ? currentById.get(e.application_id) : undefined
        return { ...e, note: current?.note ?? null, note_original: current?.original ?? null }
      })

    // ── Offers in this batch (recruiting_update / offer_received, offer_withdrawn) ──
    // An offer is emailed only while it is still live: one withdrawn, answered
    // or replaced since the notification was written is dropped. A withdrawal
    // is emailed only while the offer is still withdrawn (the SQL side queues
    // it only when the offer itself was emailed).
    const offerNotifs = notifications.filter((n: any) =>
      n.kind === 'recruiting_update'
      && (n.metadata?.event === 'offer_received' || n.metadata?.event === 'offer_withdrawn')
      && typeof n.metadata?.offer_id === 'string')
    const offerEntries: StatusEntry[] = []
    if (offerNotifs.length) {
      // opportunity_offers is newer than the generated edge types.
      const db = supabase as any
      const { data: offers } = await db
        .from('opportunity_offers')
        .select('id, status, open_until, application_id, opportunity_id, player_id')
        .in('id', offerNotifs.map((n: any) => n.metadata.offer_id))
      const wantedStatus = new Map<string, string>(offerNotifs.map((n: any) =>
        [n.metadata.offer_id, n.metadata.event === 'offer_withdrawn' ? 'withdrawn' : 'live']))
      const liveById = new Map<string, any>()
      for (const o of (offers ?? []) as any[]) {
        if (o.status === wantedStatus.get(o.id) && o.player_id === player.id) liveById.set(o.id, o)
      }
      const oppIds = [...new Set([...liveById.values()].map((o) => o.opportunity_id).filter(Boolean))]
      // "Still on the shortlist" is said only when it is true right now.
      const withdrawnAppIds = [...liveById.values()].filter((o) => o.status === 'withdrawn').map((o) => o.application_id).filter(Boolean)
      const shortlistedApps = new Set<string>()
      if (withdrawnAppIds.length) {
        const { data: apps } = await supabase
          .from('opportunity_applications')
          .select('id, status')
          .in('id', withdrawnAppIds)
        for (const a of (apps ?? []) as { id: string; status: string }[]) {
          if (a.status === 'shortlisted') shortlistedApps.add(a.id)
        }
      }
      const titleById = new Map<string, string>()
      const orgById = new Map<string, string>()
      if (oppIds.length) {
        // Same foreign-key hint as notify-application-expiry: without it the
        // embed is ambiguous and the titles came back empty.
        const { data: opps, error: oppsError } = await db
          .from('opportunities')
          .select('id, title, club:profiles!opportunities_club_id_fkey (full_name)')
          .in('id', oppIds)
        if (oppsError) logger.warn('Offer titles fetch failed; using the fallback wording', { error: oppsError.message })
        for (const o of (opps ?? []) as any[]) {
          if (o.title) titleById.set(o.id, o.title)
          if (o.club?.full_name) orgById.set(o.id, o.club.full_name)
        }
        // A coach's role names the organisation it recruits for (same as the status entries).
        for (const id of oppIds) {
          const { data: org } = await db.rpc('role_organisation', { p_opportunity_id: id })
          const name = Array.isArray(org) ? org[0]?.name : (org as any)?.name
          if (typeof name === 'string' && name.trim()) orgById.set(id, name.trim())
        }
      }
      for (const n of offerNotifs as any[]) {
        const offer = liveById.get(n.metadata.offer_id)
        if (!offer) continue
        offerEntries.push({
          status: offer.status === 'withdrawn' ? 'offer_withdrawn' : 'offered',
          vacancy_title: titleById.get(offer.opportunity_id) ?? n.metadata?.summary ?? (es ? 'una oportunidad' : 'an opportunity'),
          club_name: orgById.get(offer.opportunity_id) ?? (es ? 'un club' : 'a club'),
          opportunity_id: offer.opportunity_id ?? null,
          application_id: offer.application_id ?? null,
          note: null,
          conversation_id: n.metadata?.conversation_id ?? null,
          open_until: offer.open_until ?? null,
          still_shortlisted: offer.status === 'withdrawn' && shortlistedApps.has(offer.application_id),
        })
      }
    }
    // Offers first, then withdrawals, then status changes (same order in HTML and text).
    offerEntries.sort((x, y) => Number(x.status === 'offer_withdrawn') - Number(y.status === 'offer_withdrawn'))
    const entries: StatusEntry[] = [...offerEntries, ...statusEntries]

    if (entries.length === 0) {
      logger.info('No emailable entries in batch, skipping', { playerId: player.id })
      await markProcessed()
      return json(200, { message: 'Ignored - nothing emailable' })
    }

    const HOCKIA_BASE_URL = Deno.env.get('PUBLIC_SITE_URL') ?? 'https://inhockia.com'
    const firstName = player.full_name?.split(' ')[0]?.trim() || (es ? '' : 'there')
    const rejected = entries.filter((e) => e.status === 'rejected')
    const shortlisted = entries.filter((e) => e.status === 'shortlisted')
    const offered = entries.filter((e) => e.status === 'offered')
    const offerWithdrawn = entries.filter((e) => e.status === 'offer_withdrawn')
    const offerUrl = (e: StatusEntry) => e.conversation_id
      ? `${HOCKIA_BASE_URL}/messages/${e.conversation_id}`
      : `${HOCKIA_BASE_URL}/opportunities/applications`
    // "Open until 25 November." Empty when the offer carries no date.
    const offerUntil = (e: StatusEntry) => {
      const label = offerDateLabel(e.open_until, language)
      return label ? (es ? ` Abierta hasta el ${label}.` : ` Open until ${label}.`) : ''
    }

    const withdrawnTitle = (e: StatusEntry) => es ? `${e.club_name} retiró su oferta` : `${e.club_name} withdrew its offer`
    const withdrawnBody = (e: StatusEntry) => e.still_shortlisted
      ? (es ? ' Tu postulación sigue en su preselección.' : ' Your application is still on their shortlist.')
      : ''

    // Suggestions only when a rejection is in the batch (spec: rejected →
    // honest + 2-3 similar open opportunities; shortlist emails stay focused).
    const suggestions = rejected.length > 0
      ? await fetchSuggestions(
          supabase,
          player.id,
          rejected.map((e) => e.opportunity_id).filter((v): v is string => Boolean(v)),
          3,
        )
      : []

    const single = entries.length === 1
    const subject = es
      ? single
        ? (entries[0].status === 'offered'
            ? `${entries[0].club_name} te envió una oferta`
            : entries[0].status === 'offer_withdrawn'
            ? withdrawnTitle(entries[0])
            : entries[0].status === 'shortlisted'
            ? `Estás en la preselección de ${entries[0].club_name}`
            : `Novedades sobre tu postulación a ${entries[0].vacancy_title}`)
        : 'Novedades sobre tus postulaciones'
      : single
      ? (entries[0].status === 'offered'
          ? `${entries[0].club_name} sent you an offer`
          : entries[0].status === 'offer_withdrawn'
          ? withdrawnTitle(entries[0])
          : entries[0].status === 'shortlisted'
          ? `You're on the shortlist of ${entries[0].club_name}`
          : `An update on your application to ${entries[0].vacancy_title}`)
      : 'Updates on your applications'

    const offerHtml = (e: StatusEntry) => `<tr><td style="padding:12px 0;border-bottom:1px solid #e6e3ee;">
           <div style="font-size:15px;font-weight:600;color:#0e0b1a;">${escapeHtml(es ? `${e.club_name} te envió una oferta` : `${e.club_name} sent you an offer`)}</div>
           <div style="font-size:13px;color:#6b6878;margin-top:2px;">${escapeHtml(`${e.vacancy_title}.${offerUntil(e)} ${es ? 'Abre Hockia para ver los términos y responder.' : 'Open Hockia to see the terms and answer.'}`)}</div>
           <a href="${offerUrl(e)}" style="font-size:13px;color:#6c2bd9;text-decoration:none;font-weight:600;">${es ? 'Ver la oferta' : 'See the offer'} →</a>
         </td></tr>`

    const withdrawnHtml = (e: StatusEntry) => `<tr><td style="padding:12px 0;border-bottom:1px solid #e6e3ee;">
           <div style="font-size:15px;font-weight:600;color:#0e0b1a;">${escapeHtml(withdrawnTitle(e))}</div>
           <div style="font-size:13px;color:#6b6878;margin-top:2px;">${escapeHtml(`${e.vacancy_title}.${withdrawnBody(e)}`)}</div>
           <a href="${offerUrl(e)}" style="font-size:13px;color:#6c2bd9;text-decoration:none;font-weight:600;">${es ? 'Ver la conversación' : 'See the conversation'} →</a>
         </td></tr>`

    // The club's note; when it was translated, its own words follow in small type.
    const originalLabel = es ? 'Traducción automática. Nota original:' : 'Translated automatically. Original note:'
    const noteHtml = (e: StatusEntry) =>
      `<div style="font-size:14px;color:#0e0b1a;margin-top:8px;padding:12px 14px;background:#f1eff6;border-radius:10px;line-height:1.45;">${escapeHtml(e.note ?? '')}${
        e.note_original
          ? `<div style="font-size:12px;color:#6b6878;margin-top:10px;padding-top:10px;border-top:1px solid #e0dcea;">${originalLabel} ${escapeHtml(e.note_original)}</div>`
          : ''}</div>`
    const noteOriginalText = (e: StatusEntry) => e.note_original ? ` ${originalLabel} "${e.note_original}"` : ''

    const entryHtmlEs = (e: StatusEntry) => e.status === 'offered' ? offerHtml(e) : e.status === 'offer_withdrawn' ? withdrawnHtml(e) : e.status === 'shortlisted'
      ? `<tr><td style="padding:12px 0;border-bottom:1px solid #e6e3ee;">
           <div style="font-size:15px;font-weight:600;color:#0e0b1a;">⭐ Estás en la preselección de ${escapeHtml(e.club_name)}</div>
           <div style="font-size:13px;color:#6b6878;margin-top:2px;">${escapeHtml(e.vacancy_title)}. Mantén tu perfil al día mientras revisan.</div>
           ${e.opportunity_id ? `<a href="${HOCKIA_BASE_URL}/opportunities/${e.opportunity_id}" style="font-size:13px;color:#6c2bd9;text-decoration:none;font-weight:600;">Ver oportunidad →</a>` : ''}
         </td></tr>`
      : `<tr><td style="padding:12px 0;border-bottom:1px solid #e6e3ee;">
           <div style="font-size:15px;font-weight:600;color:#0e0b1a;">Esta vez no: ${escapeHtml(e.club_name)} eligió otra opción para ${escapeHtml(e.vacancy_title)}</div>
           ${e.note
             ? noteHtml(e)
             : `<div style="font-size:13px;color:#6b6878;margin-top:2px;">Muchas veces depende del encaje, no del nivel. Una respuesta clara es mejor que el silencio, y hay más oportunidades por delante.</div>`}
           ${e.opportunity_id ? `<a href="${HOCKIA_BASE_URL}/opportunities/${e.opportunity_id}" style="font-size:13px;color:#6c2bd9;text-decoration:none;font-weight:600;">Ver tu postulación →</a>` : ''}
         </td></tr>`

    const entryHtml = (e: StatusEntry) => es ? entryHtmlEs(e) : e.status === 'offered' ? offerHtml(e) : e.status === 'offer_withdrawn' ? withdrawnHtml(e) : e.status === 'shortlisted'
      ? `<tr><td style="padding:12px 0;border-bottom:1px solid #e6e3ee;">
           <div style="font-size:15px;font-weight:600;color:#0e0b1a;">⭐ You're on the shortlist of ${escapeHtml(e.club_name)}</div>
           <div style="font-size:13px;color:#6b6878;margin-top:2px;">${escapeHtml(e.vacancy_title)}. Keep your profile sharp while they review.</div>
           ${e.opportunity_id ? `<a href="${HOCKIA_BASE_URL}/opportunities/${e.opportunity_id}" style="font-size:13px;color:#6c2bd9;text-decoration:none;font-weight:600;">View opportunity →</a>` : ''}
         </td></tr>`
      : `<tr><td style="padding:12px 0;border-bottom:1px solid #e6e3ee;">
           <div style="font-size:15px;font-weight:600;color:#0e0b1a;">Not this time: ${escapeHtml(e.club_name)} went another way for ${escapeHtml(e.vacancy_title)}</div>
           ${e.note
             ? noteHtml(e)
             : `<div style="font-size:13px;color:#6b6878;margin-top:2px;">It often comes down to fit, not ability. A clear answer beats silence, and the right opening is out there.</div>`}
           ${e.opportunity_id ? `<a href="${HOCKIA_BASE_URL}/opportunities/${e.opportunity_id}" style="font-size:13px;color:#6c2bd9;text-decoration:none;font-weight:600;">See your application →</a>` : ''}
         </td></tr>`

    const html = `<!DOCTYPE html>
<html lang="${es ? 'es' : 'en'}"><body style="margin:0;padding:0;background:#f1eff6;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px;">
    <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:12px;padding:28px;">
      <tr><td>
        ${EMAIL_LOGO_HTML}
        <div style="font-size:20px;font-weight:700;color:#0e0b1a;">${es ? (firstName ? `Hola, ${escapeHtml(firstName)}:` : 'Hola:') : `Hi ${escapeHtml(firstName)},`}</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:6px;">
          ${entries.map(entryHtml).join('')}
        </table>
        ${suggestionsHtml(suggestions, HOCKIA_BASE_URL, language)}
        <div style="margin-top:20px;">
          <a href="${HOCKIA_BASE_URL}/opportunities" style="display:inline-block;background:#7c3aed;color:#ffffff;padding:10px 18px;border-radius:999px;font-size:14px;font-weight:600;text-decoration:none;">${es ? 'Abrir Hockia' : 'Open Hockia'}</a>
        </div>
        <p style="font-size:12px;color:#73707c;margin-top:24px;">
          ${es ? FOOTER_ES.reason : "You're receiving this because you have a Hockia account."}<br>
          <a href="${HOCKIA_BASE_URL}/settings" style="color:#6c2bd9;">${es ? FOOTER_ES.settings : 'Notification settings'}</a>
        </p>
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`

    // The text version carries the same sentences, links and footer as the HTML.
    const linkLine = (label: string, e: StatusEntry) =>
      e.opportunity_id ? [`${label}: ${HOCKIA_BASE_URL}/opportunities/${e.opportunity_id}`] : []
    const offerText = offered.flatMap((e) => [
      es
        ? `${e.club_name} te envió una oferta para ${e.vacancy_title}.${offerUntil(e)} Abre Hockia para ver los términos y responder.`
        : `${e.club_name} sent you an offer for ${e.vacancy_title}.${offerUntil(e)} Open Hockia to see the terms and answer.`,
      `${es ? 'Ver la oferta' : 'See the offer'}: ${offerUrl(e)}`,
      '',
    ]).concat(offerWithdrawn.flatMap((e) => [
      es
        ? `${e.club_name} retiró su oferta para ${e.vacancy_title}.${withdrawnBody(e)}`
        : `${e.club_name} withdrew its offer for ${e.vacancy_title}.${withdrawnBody(e)}`,
      `${es ? 'Ver la conversación' : 'See the conversation'}: ${offerUrl(e)}`,
      '',
    ]))
    const textEntries = es
      ? [
        ...offerText,
        ...shortlisted.flatMap((e) => [
          `⭐ Estás en la preselección de ${e.club_name} para ${e.vacancy_title}. Mantén tu perfil al día mientras revisan.`,
          ...linkLine('Ver oportunidad', e),
          '',
        ]),
        ...rejected.flatMap((e) => [
          e.note
            ? `Esta vez no: ${e.club_name} eligió otra opción para ${e.vacancy_title}. Su nota: "${e.note}"${noteOriginalText(e)}`
            : `Esta vez no: ${e.club_name} eligió otra opción para ${e.vacancy_title}. Muchas veces depende del encaje, no del nivel. Una respuesta clara es mejor que el silencio, y hay más oportunidades por delante.`,
          ...linkLine('Ver tu postulación', e),
          '',
        ]),
      ]
      : [
        ...offerText,
        ...shortlisted.flatMap((e) => [
          `⭐ You're on the shortlist of ${e.club_name} for ${e.vacancy_title}. Keep your profile sharp while they review.`,
          ...linkLine('View opportunity', e),
          '',
        ]),
        ...rejected.flatMap((e) => [
          e.note
            ? `Not this time: ${e.club_name} went another way for ${e.vacancy_title}. Their note: "${e.note}"${noteOriginalText(e)}`
            : `Not this time: ${e.club_name} went another way for ${e.vacancy_title}. It often comes down to fit, not ability. A clear answer beats silence, and the right opening is out there.`,
          ...linkLine('See your application', e),
          '',
        ]),
      ]
    const suggestionLines = suggestionsText(suggestions, HOCKIA_BASE_URL, language).trim()
    const text = [
      es ? (firstName ? `Hola, ${firstName}:` : 'Hola:') : `Hi ${firstName},`,
      '',
      ...textEntries,
      ...(suggestionLines ? [suggestionLines, ''] : []),
      `${es ? 'Abrir Hockia' : 'Open Hockia'}: ${HOCKIA_BASE_URL}/opportunities`,
      '',
      '---',
      es ? FOOTER_ES.reason : "You're receiving this because you have a Hockia account.",
      `${es ? FOOTER_ES.manage : 'Notification settings: '}${HOCKIA_BASE_URL}/settings`,
    ].join('\n')

    // A DB template is used only when it is in the member's language (no
    // 'application_status' rows exist today; the code above is the email).
    const renderedAny = await renderTemplate(supabase, 'application_status', {
      first_name: firstName,
      count: String(entries.length),
      suggestions_html: suggestionsHtml(suggestions, HOCKIA_BASE_URL, language),
      cta_url: `${HOCKIA_BASE_URL}/opportunities`,
      settings_url: `${HOCKIA_BASE_URL}/settings`,
    }, language)
    const rendered = renderedAny && renderedAny.language === language ? renderedAny : null

    const result = await sendTrackedEmail({
      supabase,
      resendApiKey,
      to: player.email,
      subject: rendered?.subject ?? subject,
      html: rendered?.html ?? html,
      text: rendered?.text ?? text,
      templateKey: 'application_status',
      recipientId: player.id,
      recipientRole: player.role ?? undefined,
      logger,
      metadata: { batch_ts: queueRecord.batch_ts, notification_count: entries.length },
    })

    if (!result.success) {
      await recordFailure(result.error ?? 'send failed')
      return json(500, { error: 'Failed to send status email', details: result.error })
    }

    await markProcessed()
    logger.info('=== Status email sent ===', {
      player: player.id,
      shortlisted: shortlisted.length,
      rejected: rejected.length,
      suggestions: suggestions.length,
    })
    return json(200, { success: true, entries: entries.length })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error'
    createLogger(correlationId).error('Unhandled error', { error: message })
    captureException(error, { functionName: 'notify-application-status', correlationId })
    return json(500, { error: 'Internal server error', details: message })
  }
})
