/**
 * Reasons for blocking an account (admin). Founder with Legal and design,
 * 2026-12-23 and 2026-12-24.
 *
 * The Terms section each reason breaks lives here and nowhere else: Terms 1.2
 * will renumber them. The person reads `message` in their own language, and
 * after it one line that names the section (see `rule`). It never says how
 * something was found or who reported it.
 */

import { formatAdminDate } from '../utils/formatDate'

export type BlockReasonKey =
  | 'impersonation' | 'spam' | 'harassment' | 'false_identity'
  | 'fraud_danger' | 'minor_risk' | 'block_evasion' | 'other'

export type MemberLanguage = 'en' | 'es'

export interface BlockReason {
  key: BlockReasonKey
  label: string
  /** null: the admin picks it ("other"). */
  section: number | null
  message: Record<MemberLanguage, string> | null
  /** The sentence cannot be edited. The server function enforces it too. */
  fixed?: boolean
  hint?: string
  /** The email starts switched off. */
  emailOffByDefault?: boolean
}

const DANGER: Record<MemberLanguage, string> = {
  en: 'We found activity that puts other people at risk.',
  es: 'Detectamos actividad que pone en riesgo a otras personas.',
}

export const BLOCK_REASONS: readonly BlockReason[] = [
  { key: 'impersonation', label: 'Se hace pasar por otra persona', section: 5,
    message: { en: 'The profile pretends to be someone else.', es: 'El perfil se hace pasar por otra persona.' } },
  { key: 'spam', label: 'Spam o publicidad', section: 5,
    message: { en: 'The account sends spam or advertising.', es: 'La cuenta envía spam o publicidad.' } },
  { key: 'harassment', label: 'Acoso o contenido sexual, violento o de odio', section: 5,
    message: { en: 'The account harassed other members, or shared sexual, violent or hateful content.', es: 'La cuenta acosó a otros miembros o compartió contenido sexual, violento o de odio.' } },
  { key: 'false_identity', label: 'Identidad u oportunidad falsa', section: 5,
    hint: 'Un dato equivocado en el perfil se corrige, no se bloquea.',
    message: { en: 'The profile or the opportunity has false or misleading information.', es: 'El perfil o la oportunidad tiene información falsa o engañosa.' } },
  { key: 'fraud_danger', label: 'Fraude o peligro', section: 5, message: DANGER, fixed: true },
  { key: 'minor_risk', label: 'Riesgo para un menor', section: 9, message: DANGER, fixed: true, emailOffByDefault: true },
  { key: 'block_evasion', label: 'Volvió después de un bloqueo', section: 8,
    hint: 'Solo si sabes que es la misma persona. Compartir teléfono o red no alcanza.',
    message: { en: 'You opened a new account after we closed another one.', es: 'Abriste otra cuenta después de que cerramos la anterior.' } },
  { key: 'other', label: 'Otro', section: null, message: null },
]

export const blockReason = (key: string | null | undefined) => BLOCK_REASONS.find((r) => r.key === key)

/** Sections "other" may name. Never 9: that one only goes with a risk to a minor. The database checks both. */
export const OTHER_SECTIONS: readonly [number, string][] = [
  [2, 'Requisitos'], [4, 'Contenido'], [5, 'Uso de Hockia'],
]

/** The line after the reason, the same words the email uses. */
export const rule = (section: number, language: MemberLanguage) =>
  language === 'es'
    ? `Eso no está permitido en nuestros Términos, sección\u00A0${section}.`
    : `Our Terms don't allow this (section\u00A0${section}).`

type EmailState = 'none' | 'pending' | 'sending' | 'sent' | 'failed'

export interface BlockState {
  id: string; name: string | null; role: string | null; language: MemberLanguage
  blocked: boolean; frozen: boolean; is_self: boolean
  notice: {
    reason_key: BlockReasonKey | null; terms_section: number | null; member_text: string | null; internal_note: string | null
    language: MemberLanguage; blocked_at: string
    email_state: EmailState; email_error: string | null; email_error_at: string | null; email_sent_at: string | null; email_attempted_at: string | null
    lifted_at: string | null; reopen_state: EmailState; reopen_error: string | null; reopen_error_at: string | null; reopen_sent_at: string | null; reopen_attempted_at: string | null
  } | null
}

/** `at`: when it was sent. `tried`: when the last send started. `errorAt`: when the address stopped taking email. */
export interface EmailOutcome { state: EmailState; error?: string | null; at?: string | null; tried?: string | null; errorAt?: string | null }

export interface EmailFailure {
  title: string; detail: string
  /** undeliverable: nothing can be done. unknown: send the same text again. refused: check it and send. */
  kind: 'undeliverable' | 'unknown' | 'refused'
}

/** The mail service keeps one email per notice and text for 24 hours. */
const ONE_SEND_MS = 23 * 3_600_000

export function emailFailure(outcome: EmailOutcome, now = Date.now()): EmailFailure {
  const on = outcome.errorAt ? ` el ${formatAdminDate(outcome.errorAt)}` : ''
  const cause = outcome.error === 'no_address' ? 'La cuenta no tiene un correo.'
    : outcome.error === 'bounced' ? `Ese correo no existe o ya no recibe mensajes. Rechazó un email nuestro${on}.`
    : outcome.error === 'complained' ? `La persona marcó un email nuestro como spam${on}.` : null
  if (cause) return { kind: 'undeliverable', title: 'No se le puede avisar por email', detail: cause }
  if (outcome.error === 'temporary') return { kind: 'refused', title: 'El email no llegó', detail: `Su correo lo rechazó${on}, pero puede ser algo pasajero. Vuelve a intentar más tarde.` }
  if (outcome.error === 'test_list') return { kind: 'refused', title: 'El email no se envió', detail: 'Esta es la versión de prueba: solo salen emails a las direcciones autorizadas.' }
  if (outcome.error === 'not_sent') return { kind: 'refused', title: 'El email no se envió', detail: 'No pudimos pedir el envío. Vuelve a intentar en un momento.' }
  if (outcome.error === 'provider') return { kind: 'refused', title: 'El email no se envió', detail: 'El servicio de correo lo rechazó. Vuelve a intentar en un momento.' }
  const old = outcome.tried ? now - new Date(outcome.tried).getTime() > ONE_SEND_MS : false
  return { kind: 'unknown', title: 'No sabemos si el email salió', detail: old ? 'Puede que le haya llegado. Si lo envías otra vez, podría recibirlo dos veces.' : 'Puede que le haya llegado. Si lo envías otra vez, no lo recibe dos veces.' }
}

export interface WaitingEmail { profile_id: string; role: string | null; kind: 'closed' | 'reopened'; state: 'pending' | 'failed'; unknown: boolean; since: string }

export interface BlockForm { key: BlockReasonKey | null; text: string; section: string }
export const EMPTY_FORM: BlockForm = { key: null, text: '', section: '' }

/** What the form means once a reason is chosen. */
export function readForm(form: BlockForm, language: MemberLanguage): { text: string; section: number | null; ready: boolean } {
  const reason = blockReason(form.key)
  if (!reason) return { text: '', section: null, ready: false }
  const text = reason.fixed ? reason.message![language] : form.text.trim()
  const section = reason.section ?? (OTHER_SECTIONS.find(([n]) => String(n) === form.section)?.[0] ?? null)
  return { text, section, ready: text.length >= 3 && section !== null }
}
