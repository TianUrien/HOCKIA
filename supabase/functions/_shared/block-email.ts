// NOTE: This file runs on Supabase Edge Functions (Deno runtime).
declare const Deno: { env: { get(key: string): string | undefined } }

import { emailButton, emailCard, emailHeading, emailSection, emailShell } from './email-shell.ts'

/**
 * The two emails about an admin block: the account was closed, and it is open
 * again. Design and texts approved by the founder, 2026-12-23.
 *
 * What the person reads never says how something was found or who reported it.
 * For danger and for a risk to a minor the sentence is fixed here, whatever
 * was stored, so an edited text can never go out with more than that.
 */

export type BlockEmailLanguage = 'en' | 'es'
export interface BuiltEmail { subject: string; html: string; text: string }

const SITE_URL = Deno.env.get('PUBLIC_SITE_URL') ?? 'https://inhockia.com'
const TEAM = 'team@inhockia.com'

const FIXED_REASONS = new Set(['fraud_danger', 'minor_risk'])
const DANGER: Record<BlockEmailLanguage, string> = {
  en: 'We found activity that puts other people at risk.',
  es: 'Detectamos actividad que pone en riesgo a otras personas.',
}

const COPY = {
  en: {
    closedSubject: "We've closed your Hockia account",
    closedPreview: "Here's why",
    closedTitle: "We've closed your account",
    closedBody: "Your profile is no longer visible and you can't sign in.",
    why: 'Why',
    rule: (section: number) => `Our Terms don't allow this (section\u00A0${section}).`,
    mistake: 'If you think this is a mistake',
    mistakeBody: "Write to us and we'll look at it again.",
    write: 'Write to Hockia',
    mailSubject: 'My Hockia account was closed',
    openSubject: 'Your account is open again',
    openPreview: 'You can sign in as usual',
    openTitle: 'Your account is open again',
    openBody: 'You can sign in as usual.',
    open: 'Open Hockia',
  },
  es: {
    closedSubject: 'Cerramos tu cuenta de Hockia',
    closedPreview: 'Te explicamos por qué',
    closedTitle: 'Cerramos tu cuenta',
    closedBody: 'Tu perfil ya no se ve y no puedes iniciar sesión.',
    why: 'Por qué',
    rule: (section: number) => `Eso no está permitido en nuestros Términos, sección\u00A0${section}.`,
    mistake: 'Si crees que es un error',
    mistakeBody: 'Escríbenos y volvemos a revisarlo.',
    write: 'Escribir a Hockia',
    mailSubject: 'Cerraron mi cuenta de Hockia',
    openSubject: 'Tu cuenta está activa otra vez',
    openPreview: 'Ya puedes iniciar sesión como siempre',
    openTitle: 'Tu cuenta está activa otra vez',
    openBody: 'Ya puedes iniciar sesión como siempre.',
    open: 'Abrir Hockia',
  },
} as const

/** The sentence a person reads as the reason, before the Terms line. */
export function blockReasonSentence(reasonKey: string, memberText: string, lang: BlockEmailLanguage): string {
  if (FIXED_REASONS.has(reasonKey)) return DANGER[lang]
  const text = memberText.replace(/\s+/g, ' ').trim()
  return /[.!?]$/.test(text) ? text : `${text}.`
}

export function buildAccountClosedEmail(input: { language: BlockEmailLanguage; reasonKey: string; section: number; memberText: string }): BuiltEmail {
  const c = COPY[input.language]
  const why = `${blockReasonSentence(input.reasonKey, input.memberText, input.language)} ${c.rule(input.section)}`
  const mailto = `mailto:${TEAM}?subject=${encodeURIComponent(c.mailSubject)}`
  const inner = emailHeading(c.closedTitle, c.closedBody)
    + emailCard([emailSection(c.why, why), emailSection(c.mistake, c.mistakeBody)])
    + emailButton(mailto, c.write)
  return {
    subject: c.closedSubject,
    html: emailShell({ language: input.language, preview: c.closedPreview, inner, footer: TEAM }),
    text: `${c.closedTitle}\n\n${c.closedBody}\n\n${c.why}: ${why}\n\n${c.mistake}: ${c.mistakeBody}\n${TEAM}\n`,
  }
}

export function buildAccountReopenedEmail(language: BlockEmailLanguage): BuiltEmail {
  const c = COPY[language]
  return {
    subject: c.openSubject,
    html: emailShell({ language, preview: c.openPreview, inner: emailHeading(c.openTitle, c.openBody) + emailButton(SITE_URL, c.open), footer: TEAM }),
    text: `${c.openTitle}\n\n${c.openBody}\n\n${c.open}: ${SITE_URL}\n${TEAM}\n`,
  }
}

// ── Sending ────────────────────────────────────────────────────────────────

export type BlockEmailKind = 'closed' | 'reopened'
export type BlockEmailOutcome = { state: 'sent' | 'failed' | 'nothing_to_send'; error?: string; error_at?: string | null }

interface SendDeps {
  // deno-lint-ignore no-explicit-any
  client: any
  profileId: string
  kind: BlockEmailKind
  /** sendTrackedEmail, already bound to the client, the key and the logger. */
  send: (mail: BuiltEmail & { to: string; templateKey: string; recipientId: string; recipientRole?: string; idempotencyKey: string }) =>
    Promise<{ success: boolean; resendEmailId?: string; held?: boolean; skipped?: 'whitelist' | 'suppressed'; refusal?: { cause: 'bounced' | 'complained'; at: string | null }; uncertain?: boolean }>
}

/** The same notice and the same text: the mail service sends it once, however many times it is retried.
 *  `sentAt` is set when an earlier one left and bounced: that retry is a new email. */
async function emailKey(noticeId: string, kind: BlockEmailKind, sentAt: string | null, content: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${sentAt ?? ''}\n${content}`)))
  return `account-${kind}-${noticeId}-${Array.from(digest.slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('')}`
}

/**
 * Take the row, send, and write down what really happened. The block itself is
 * already done: nothing here can undo it or make it fail.
 */
export async function sendBlockEmail({ client, profileId, kind, send }: SendDeps): Promise<BlockEmailOutcome> {
  const { data: row, error } = await client.rpc('claim_block_email', { p_profile_id: profileId, p_kind: kind })
  if (error) throw new Error(`claim_block_email failed: ${error.message}`)
  if (!row) return { state: 'nothing_to_send' }

  let failure: string | null = null
  let failedAt: string | null = null
  try {
    const { data: auth, error: userError } = await client.auth.admin.getUserById(profileId)
    const to = auth?.user?.email
    if (userError) {
      failure = 'not_sent' // We could not read the address: try again later.
    } else if (!to) {
      failure = 'no_address'
    } else {
      const language: BlockEmailLanguage = row.language === 'es' ? 'es' : 'en'
      const mail = kind === 'closed'
        ? buildAccountClosedEmail({ language, reasonKey: row.reason_key, section: row.terms_section, memberText: row.member_text })
        : buildAccountReopenedEmail(language)
      const result = await send({
        ...mail, to, recipientId: profileId, recipientRole: row.role ?? undefined,
        templateKey: kind === 'closed' ? 'account_closed' : 'account_reopened',
        idempotencyKey: await emailKey(row.notice_id, kind, row.sent_at ?? null, `${to}\n${mail.subject}\n${mail.text}`),
      })
      if (result.skipped === 'whitelist') failure = 'test_list'
      else if (result.skipped === 'suppressed') {
        failure = result.refusal?.cause ?? 'bounced'
        failedAt = result.refusal?.at ?? null
      }
      else if (!result.success) failure = result.uncertain ? 'unknown' : 'provider'
    }
  } catch {
    failure = 'unknown'
  }

  const { error: finishError } = await client.rpc('finish_block_email', {
    p_notice_id: row.notice_id, p_kind: kind, p_sent: failure === null, p_error: failure, p_error_at: failedAt,
  })
  // Sent but not written down: say so, or a retry would send it twice.
  if (finishError) throw new Error(`finish_block_email failed: ${finishError.message}`)
  return failure === null ? { state: 'sent' } : { state: 'failed', error: failure, error_at: failedAt }
}
