import { emailButton, emailCard, emailHeading, emailSection, emailShell } from './email-shell.ts'
import type { BuiltEmail } from './block-email.ts'

/**
 * The email to the author when content comes down as "not illegal, but it
 * breaks our rules" (docs/engineering/operations.md, "Hold one file"). Design,
 * texts and rules approved by the founder, 2026-12-26.
 *
 * It never says who reported it, that an authority was asked, or how it was
 * found. It gives the exact day the files are deleted.
 */

export type RemovedContent = 'post' | 'photo' | 'video' | 'cover'
export type RemovalReason = 'sexual' | 'violence' | 'hate' | 'harassment' | 'offensive' | 'other'
export interface RemovalNotice {
  content: RemovedContent
  reason_key: RemovalReason
  terms_section: number
  /** Only for "other", in the person's language. */
  member_text: string | null
  language: 'en' | 'es'
  /** YYYY-MM-DD */
  delete_on: string
}

const TEAM = 'team@inhockia.com'

// Each reason is a predicate: "It has..." alone, "The post has..." when the email is about the account.
const REASONS = {
  en: {
    sexual: 'has sexually explicit content.', violence: 'has violent content.', hate: 'promotes hatred.',
    harassment: 'harasses or threatens someone.', offensive: 'has offensive content.',
  },
  es: {
    sexual: 'tiene contenido sexual explícito.', violence: 'tiene contenido violento.', hate: 'tiene contenido que promueve el odio.',
    harassment: 'acosa o amenaza a otra persona.', offensive: 'tiene contenido ofensivo.',
  },
} as const
const NAMES = {
  en: { post: 'post', photo: 'photo', video: 'video', cover: 'cover photo' },
  es: { post: 'publicación', photo: 'foto', video: 'video', cover: 'foto de portada' },
} as const

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const sentence = (s: string) => {
  const t = s.replace(/\s+/g, ' ').trim()
  return /[.!?]$/.test(t) ? t : `${t}.`
}
const longDate = (day: string, lang: 'en' | 'es') =>
  new Intl.DateTimeFormat(lang === 'es' ? 'es' : 'en-US', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`))

function words(n: RemovalNotice, withAccount: boolean) {
  const es = n.language === 'es'
  const name = NAMES[n.language][n.content]
  const theName = es ? `${n.content === 'video' ? 'el' : 'la'} ${name}` : `the ${name}`
  const ofTheName = es ? (n.content === 'video' ? `del ${name}` : `de ${theName}`) : `of ${theName}`
  const date = longDate(n.delete_on, n.language)
  const reason = n.reason_key === 'other' ? sentence(n.member_text ?? '')
    : withAccount ? capital(`${theName} ${REASONS[n.language][n.reason_key]}`)
    : es ? capital(REASONS.es[n.reason_key]) : `It ${REASONS.en[n.reason_key]}`
  const rule = es ? `Eso no está permitido en nuestros Términos, sección\u00A0${n.terms_section}.` : `Our Terms don't allow this (section\u00A0${n.terms_section}).`
  if (withAccount) {
    return {
      subject: es ? 'Cerramos tu cuenta de Hockia' : "We've closed your Hockia account",
      title: es ? 'Cerramos tu cuenta' : "We've closed your account",
      lead: es ? `También quitamos tu ${name}. Tu perfil ya no se ve y no puedes iniciar sesión.` : `We also removed your ${name}. Your profile is no longer visible and you can't sign in.`,
      why: `${reason} ${rule}`,
      mistake: es ? `Escríbenos y volvemos a revisarlo. Los archivos ${ofTheName} se borran el ${date}.` : `Write to us and we'll look at it again. The files ${ofTheName} are deleted on ${date}.`,
      mailSubject: es ? 'Cerraron mi cuenta de Hockia' : 'My Hockia account was closed',
    }
  }
  return {
    subject: es ? `Quitamos tu ${name}` : `We removed your ${name}`,
    title: es ? `Quitamos tu ${name}` : `We removed your ${name}`,
    lead: es ? 'Ya no se ve en Hockia.' : "It's no longer visible on Hockia.",
    why: `${reason} ${rule}`,
    mistake: es ? `Escríbenos antes del ${date}. Ese día borramos sus archivos y ya no se podrá recuperar.` : `Write to us before ${date}. That day we delete its files and it can't be recovered.`,
    mailSubject: es ? `Quitaron mi ${name}` : `My ${name} was removed`,
  }
}

export function buildContentRemovedEmail(n: RemovalNotice, withAccount: boolean): BuiltEmail {
  const es = n.language === 'es'
  const w = words(n, withAccount)
  const [preview, why, mistake, write] = es
    ? ['Te explicamos por qué', 'Por qué', 'Si crees que es un error', 'Escribir a Hockia']
    : ["Here's why", 'Why', 'If you think this is a mistake', 'Write to Hockia']
  const inner = emailHeading(w.title, w.lead)
    + emailCard([emailSection(why, w.why), emailSection(mistake, w.mistake)])
    + emailButton(`mailto:${TEAM}?subject=${encodeURIComponent(w.mailSubject)}`, write)
  return {
    subject: w.subject,
    html: emailShell({ language: n.language, preview, inner, footer: TEAM }),
    text: `${w.title}\n\n${w.lead}\n\n${why}: ${w.why}\n\n${mistake}: ${w.mistake}\n${TEAM}\n`,
  }
}

/** The same words for Activity, when the email could not reach an open account. There is no button there, so the address is written. */
export function contentRemovedInApp(n: RemovalNotice): { title: string; summary: string } {
  const w = words(n, false)
  const date = longDate(n.delete_on, n.language)
  const mistake = n.language === 'es'
    ? `Si crees que es un error, escríbenos a ${TEAM} antes del ${date}. Ese día borramos sus archivos y ya no se podrá recuperar.`
    : `If you think this is a mistake, write to ${TEAM} before ${date}. That day we delete its files and it can't be recovered.`
  return { title: w.title, summary: `${w.lead} ${w.why} ${mistake}` }
}

// ── Sending ────────────────────────────────────────────────────────────────

/** sent; failed: tried again every night; refused: it cannot reach them, and the days count. */
export type RemovalNoticeOutcome = 'sent' | 'failed' | 'refused' | 'nothing_to_send'
type Rpc = (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>

export interface RemovalNoticeDeps {
  rpc: Rpc
  /** The address of an account. error: it could not be read, so it is tried again. */
  address: (profileId: string) => Promise<{ email: string | null; error: boolean }>
  /** sendTrackedEmail, already bound to the client, the key and the logger. */
  send: (mail: BuiltEmail & { to: string; templateKey: string; recipientId: string; recipientRole?: string; idempotencyKey: string }) =>
    Promise<{ success: boolean; resendEmailId?: string; skipped?: 'whitelist' | 'suppressed'; refusal?: { cause: 'bounced' | 'complained'; at: string | null }; uncertain?: boolean }>
}

/** Writes the same words in Activity. The database says no for a closed account. */
export async function tellInApp(rpc: Rpc, noticeId: string): Promise<void> {
  const { data, error } = await rpc('file_hold_notice_words', { p_notice_id: noticeId })
  if (error || !data) throw new Error(`file_hold_notice_words: ${error?.message ?? 'empty'}`)
  const { title, summary } = contentRemovedInApp(data as RemovalNotice)
  const done = await rpc('file_hold_notice_in_app', { p_notice_id: noticeId, p_title: title, p_summary: summary })
  if (done.error) throw new Error(`file_hold_notice_in_app: ${done.error.message}`)
}

/** Take the row, send, and write down what really happened. The content is already down: nothing here changes that. */
export async function sendRemovalNotice(holdId: string, deps: RemovalNoticeDeps): Promise<RemovalNoticeOutcome> {
  const { data, error } = await deps.rpc('file_hold_notice_claim', { p_hold_id: holdId })
  if (error) throw new Error(`file_hold_notice_claim: ${error.message}`)
  if (!data) return 'nothing_to_send'
  const n = data as RemovalNotice & { notice_id: string; profile_id: string | null; role: string | null; with_account: boolean; sent_at: string | null }

  let failure: string | null = null
  let failedAt: string | null = null
  let resendId: string | null = null
  try {
    const who = n.profile_id ? await deps.address(n.profile_id) : { email: null, error: false }
    if (who.error) failure = 'not_sent'
    else if (!who.email || !n.profile_id) failure = 'no_address'
    else {
      const mail = buildContentRemovedEmail(n, n.with_account)
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${n.sent_at ?? ''}\n${who.email}\n${mail.subject}\n${mail.text}`)))
      const result = await deps.send({
        ...mail, to: who.email, recipientId: n.profile_id, recipientRole: n.role ?? undefined, templateKey: 'content_removed',
        // The same words are sent once, however many times it is retried.
        idempotencyKey: `content-removed-${n.notice_id}-${Array.from(digest.slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('')}`,
      })
      if (result.skipped === 'whitelist') failure = 'test_list'
      else if (result.skipped === 'suppressed') {
        failure = result.refusal?.cause ?? 'bounced'
        failedAt = result.refusal?.at ?? null
      } else if (!result.success) failure = result.uncertain ? 'unknown' : 'provider'
      else resendId = result.resendEmailId ?? null
    }
  } catch {
    failure = 'unknown'
  }

  const done = await deps.rpc('file_hold_notice_finish', { p_notice_id: n.notice_id, p_sent: failure === null, p_error: failure, p_error_at: failedAt, p_resend_email_id: resendId })
  if (done.error) throw new Error(`file_hold_notice_finish: ${done.error.message}`)
  const state = done.data as RemovalNoticeOutcome
  if (state === 'refused') await tellInApp(deps.rpc, n.notice_id)
  return state
}
