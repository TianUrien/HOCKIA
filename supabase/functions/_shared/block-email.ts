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
  en: 'We found activity that puts other members at risk.',
  es: 'Detectamos actividad que pone en riesgo a otros miembros.',
}

const COPY = {
  en: {
    closedSubject: "We've closed your Hockia account",
    closedPreview: "Here's why",
    closedTitle: "We've closed your account",
    closedBody: "Your profile is no longer visible and you can't sign in.",
    why: 'Why',
    rule: (section: number) => `Our Terms don't allow this (section ${section}).`,
    mistake: 'If you think this is a mistake',
    mistakeBody: "Write to us and we'll look at it again.",
    write: 'Write to Hockia',
    mailSubject: 'My Hockia account was closed',
    openSubject: 'Your account is open again',
    openPreview: 'You can sign in again',
    openTitle: 'Your account is open again',
    openBody: 'You can sign in again, and your profile is back on Hockia.',
    open: 'Open Hockia',
  },
  es: {
    closedSubject: 'Cerramos tu cuenta de Hockia',
    closedPreview: 'Te explicamos por qué',
    closedTitle: 'Cerramos tu cuenta',
    closedBody: 'Tu perfil ya no se ve y no puedes iniciar sesión.',
    why: 'Por qué',
    rule: (section: number) => `Eso no está permitido en nuestros Términos, sección ${section}.`,
    mistake: 'Si crees que es un error',
    mistakeBody: 'Escríbenos y volvemos a revisarlo.',
    write: 'Escribir a Hockia',
    mailSubject: 'Cerraron mi cuenta de Hockia',
    openSubject: 'Tu cuenta está activa otra vez',
    openPreview: 'Ya puedes iniciar sesión',
    openTitle: 'Tu cuenta está activa otra vez',
    openBody: 'Ya puedes iniciar sesión, y tu perfil volvió a Hockia.',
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
export type BlockEmailOutcome = { state: 'sent' | 'failed' | 'nothing_to_send'; error?: string }

interface SendDeps {
  // deno-lint-ignore no-explicit-any
  client: any
  profileId: string
  kind: BlockEmailKind
  /** sendTrackedEmail, already bound to the client, the key and the logger. */
  send: (mail: BuiltEmail & { to: string; templateKey: string; recipientId: string; recipientRole?: string }) =>
    Promise<{ success: boolean; resendEmailId?: string; held?: boolean; skipped?: 'whitelist' | 'suppressed' }>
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
  try {
    const { data: auth, error: userError } = await client.auth.admin.getUserById(profileId)
    const to = auth?.user?.email
    if (userError || !to) {
      failure = 'no_address'
    } else {
      const language: BlockEmailLanguage = row.language === 'es' ? 'es' : 'en'
      const mail = kind === 'closed'
        ? buildAccountClosedEmail({ language, reasonKey: row.reason_key, section: row.terms_section, memberText: row.member_text })
        : buildAccountReopenedEmail(language)
      const result = await send({
        ...mail, to, recipientId: profileId, recipientRole: row.role ?? undefined,
        templateKey: kind === 'closed' ? 'account_closed' : 'account_reopened',
      })
      if (result.skipped === 'whitelist') failure = 'test_list'
      else if (result.skipped === 'suppressed') failure = 'bad_address'
      else if (!result.success) failure = 'provider'
    }
  } catch {
    failure = 'provider'
  }

  const { error: finishError } = await client.rpc('finish_block_email', {
    p_notice_id: row.notice_id, p_kind: kind, p_sent: failure === null, p_error: failure,
  })
  // Sent but not written down: say so, or a retry would send it twice.
  if (finishError) throw new Error(`finish_block_email failed: ${finishError.message}`)
  return failure === null ? { state: 'sent' } : { state: 'failed', error: failure }
}
