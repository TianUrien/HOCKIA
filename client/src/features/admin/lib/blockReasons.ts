/**
 * Reasons for blocking an account (admin). Founder with Legal and design,
 * 2026-12-23 and 2026-12-24.
 *
 * The Terms section each reason breaks lives here and nowhere else: Terms 1.2
 * will renumber them. The person reads `message` in their own language, and
 * after it one line that names the section (see `rule`). It never says how
 * something was found or who reported it.
 */

export type BlockReasonKey =
  | 'impersonation' | 'spam' | 'harassment' | 'false_identity'
  | 'fraud_danger' | 'minor_risk' | 'block_evasion' | 'other'

export type MemberLanguage = 'en' | 'es'

export interface BlockReason {
  key: BlockReasonKey
  label: string
  /** null: the admin types it ("other"). */
  section: number | null
  message: Record<MemberLanguage, string> | null
  /** The sentence cannot be edited. The server function enforces it too. */
  fixed?: boolean
  hint?: string
  /** The email starts switched off. */
  emailOffByDefault?: boolean
}

const DANGER: Record<MemberLanguage, string> = {
  en: 'We found activity that puts other members at risk.',
  es: 'Detectamos actividad que pone en riesgo a otros miembros.',
}

export const BLOCK_REASONS: readonly BlockReason[] = [
  { key: 'impersonation', label: 'Se hace pasar por otra persona', section: 5,
    message: { en: 'The profile pretends to be someone else.', es: 'El perfil se hace pasar por otra persona.' } },
  { key: 'spam', label: 'Spam o publicidad', section: 5,
    message: { en: 'The account sends spam or advertising.', es: 'La cuenta envía spam o publicidad.' } },
  { key: 'harassment', label: 'Acoso o contenido ofensivo', section: 5,
    message: { en: 'The account harassed other members or shared offensive content.', es: 'La cuenta acosó a otros miembros o compartió contenido ofensivo.' } },
  { key: 'false_identity', label: 'Identidad u oportunidad falsa', section: 5,
    hint: 'Un dato equivocado en el perfil se corrige, no se bloquea.',
    message: { en: "The profile or the opportunity isn't real.", es: 'El perfil o la oportunidad no son reales.' } },
  { key: 'fraud_danger', label: 'Fraude o peligro', section: 5, message: DANGER, fixed: true },
  { key: 'minor_risk', label: 'Riesgo para un menor', section: 9, message: DANGER, fixed: true, emailOffByDefault: true },
  { key: 'block_evasion', label: 'Volvió después de un bloqueo', section: 8,
    message: { en: 'We had already closed another account of yours.', es: 'Ya habíamos cerrado otra cuenta tuya.' } },
  { key: 'other', label: 'Otro', section: null, message: null },
]

export const blockReason = (key: string | null | undefined) => BLOCK_REASONS.find((r) => r.key === key)

/** The line after the reason, the same words the email uses. */
export const rule = (section: number, language: MemberLanguage) =>
  language === 'es'
    ? `Eso no está permitido en nuestros Términos, sección ${section}.`
    : `Our Terms don't allow this (section ${section}).`

type EmailState = 'none' | 'pending' | 'sending' | 'sent' | 'failed'

export interface BlockState {
  id: string; name: string | null; role: string | null; language: MemberLanguage
  blocked: boolean; frozen: boolean; is_self: boolean
  notice: {
    reason_key: BlockReasonKey | null; terms_section: number | null; member_text: string | null; internal_note: string | null
    language: MemberLanguage; blocked_at: string
    email_state: EmailState; email_error: string | null; email_sent_at: string | null
    lifted_at: string | null; reopen_state: EmailState; reopen_error: string | null; reopen_sent_at: string | null
  } | null
}

export interface EmailOutcome { state: EmailState; error?: string | null; at?: string | null }

const EMAIL_ERROR: Record<string, string> = {
  bad_address: 'Ese correo no recibe mensajes, o marcó un email nuestro como spam.',
  no_address: 'La cuenta no tiene un correo.',
  test_list: 'Esta es la versión de prueba: solo salen emails a las direcciones autorizadas.',
}
export const emailError = (error: string | null | undefined) =>
  EMAIL_ERROR[error ?? ''] ?? 'No pudimos confirmar que salió. Vuelve a intentar en un momento.'

export interface WaitingEmail { profile_id: string; role: string | null; kind: 'closed' | 'reopened'; state: 'pending' | 'failed'; since: string }

export interface BlockForm { key: BlockReasonKey | null; text: string; section: string }
export const EMPTY_FORM: BlockForm = { key: null, text: '', section: '' }

/** What the form means once a reason is chosen. */
export function readForm(form: BlockForm, language: MemberLanguage): { text: string; section: number | null; ready: boolean } {
  const reason = blockReason(form.key)
  if (!reason) return { text: '', section: null, ready: false }
  const text = reason.fixed ? reason.message![language] : form.text.trim()
  const section = reason.section ?? (/^\d{1,2}$/.test(form.section) && Number(form.section) >= 1 && Number(form.section) <= 40 ? Number(form.section) : null)
  return { text, section, ready: text.length >= 3 && section !== null }
}
