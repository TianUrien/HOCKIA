// NOTE: This file runs on Supabase Edge Functions (Deno runtime).
declare const Deno: { env: { get(key: string): string | undefined } }

import { escapeHtml } from './html-escape.ts'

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

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"

/** Light by default; clients that support it switch with the reader's dark mode. */
function page(lang: BlockEmailLanguage, preview: string, inner: string): string {
  const logo = (file: string) => `src="${SITE_URL}/brand/email/${file}" alt="HOCKIA" width="136" height="28"`
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<style>
  :root { color-scheme: light dark; supported-color-schemes: light dark; }
  .logo-dark { display: none; }
  @media (prefers-color-scheme: dark) {
    .bg { background: #121118 !important; }
    .card { background: #1E1C27 !important; }
    .ink { color: #F5F4F8 !important; }
    .soft { color: #B9B6C6 !important; }
    .line { border-color: #35323F !important; }
    .logo-light { display: none !important; }
    .logo-dark { display: block !important; }
  }
</style>
</head>
<body class="bg" style="margin:0;padding:0;background:#F3F2F9;font-family:${FONT};">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preview)}</div>
  <table role="presentation" class="bg" width="100%" cellpadding="0" cellspacing="0" style="background:#F3F2F9;"><tr><td align="center" style="padding:28px 20px 32px;">
    <table role="presentation" width="480" cellpadding="0" cellspacing="0" style="max-width:480px;width:100%;"><tr><td align="left">
      <img class="logo-light" ${logo('hockia-lockup-ink-clear-84h.png')} style="display:block;height:28px;width:136px;border:0;">
      <!--[if !mso]><!--><img class="logo-dark" ${logo('hockia-lockup-white-84h.png')} style="display:none;height:28px;width:136px;border:0;"><!--<![endif]-->
      ${inner}
      <p class="soft" style="margin:22px 0 0;text-align:center;font-size:14px;color:#5B5B66;">${TEAM}</p>
    </td></tr></table>
  </td></tr></table>
</body></html>`
}

const heading = (title: string, body: string) =>
  `<h1 class="ink" style="margin:30px 0 0;font-size:28px;line-height:1.2;font-weight:700;letter-spacing:-0.01em;color:#17171C;">${escapeHtml(title)}</h1>
      <p class="soft" style="margin:8px 0 0;font-size:16px;line-height:1.45;color:#4A4A55;">${escapeHtml(body)}</p>`

const button = (href: string, label: string) =>
  `<a href="${escapeHtml(href)}" style="display:block;margin-top:20px;background:#6C2BD9;color:#FFFFFF;padding:16px 24px;border-radius:999px;font-size:16px;line-height:20px;font-weight:600;text-align:center;text-decoration:none;">${escapeHtml(label)}</a>`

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
  const inner = `${heading(c.closedTitle, c.closedBody)}
      <table role="presentation" class="card" width="100%" cellpadding="0" cellspacing="0" style="margin-top:20px;background:#FFFFFF;border-radius:20px;"><tr><td style="padding:18px 20px;">
        <p class="ink" style="margin:0;font-size:16px;font-weight:700;color:#17171C;">${escapeHtml(c.why)}</p>
        <p class="soft" style="margin:4px 0 0;font-size:16px;line-height:1.45;color:#4A4A55;">${escapeHtml(why)}</p>
        <div class="line" style="margin:14px 0;border-top:1px solid #E6E6EB;font-size:0;line-height:0;">&nbsp;</div>
        <p class="ink" style="margin:0;font-size:16px;font-weight:700;color:#17171C;">${escapeHtml(c.mistake)}</p>
        <p class="soft" style="margin:4px 0 0;font-size:16px;line-height:1.45;color:#4A4A55;">${escapeHtml(c.mistakeBody)}</p>
      </td></tr></table>
      ${button(mailto, c.write)}`
  return {
    subject: c.closedSubject,
    html: page(input.language, c.closedPreview, inner),
    text: `${c.closedTitle}\n\n${c.closedBody}\n\n${c.why}: ${why}\n\n${c.mistake}: ${c.mistakeBody}\n${TEAM}\n`,
  }
}

export function buildAccountReopenedEmail(language: BlockEmailLanguage): BuiltEmail {
  const c = COPY[language]
  return {
    subject: c.openSubject,
    html: page(language, c.openPreview, `${heading(c.openTitle, c.openBody)}
      ${button(SITE_URL, c.open)}`),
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
