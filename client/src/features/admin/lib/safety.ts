/**
 * Seguridad (new admin portal, slice A part 2): the page's data and its words.
 *
 * Rules (admin-portal spec, founder approved 2026-12-24):
 *  - a serious report (harassment, hate speech, violence, impersonation, asked
 *    for money, someone under 18) has a 24 hour target, the rest 3 days; internal targets only;
 *  - a block that could not be read is null and the page says so, never 0;
 *  - no names, no message text and no birth dates on the main page;
 *  - the portal says "reporte", like the members' app.
 */
import type { WaitingEmail } from './blockReasons'
import { n } from './portal'

export type ReportPlace = 'profile' | 'post' | 'chat' | 'opportunity' | 'offer'

export interface SafetyData {
  read_at: string
  today: string
  reports: { pending: number; rows: { id: string; category: string; place: ReportPlace; serious: boolean; created_at: string }[] } | null
  watch: {
    red: number; yellow: number; yellow_repeated: number; yellow_blocked: number; yellow_limit: number; yellow_harsh: number
    grey: number; grey_publishers: number; missing_birth_date: number; harsh_blocks_30d: number
  } | null
  spam: {
    blocks: { starts: string; n: number }[]; writers_7d: number; accounts_30d: number
    daily_limit_30d: number; repeated_30d: number; first_week_only_30d: number
  } | null
  places: Record<ReportPlace, number> | null
  blocks: {
    by_admin: number; by_admin_with_reason: number; member_blocked_accounts: number
    member_blocked_accounts_30d: number; member_blocks: number; reasons: Record<string, number>
  } | null
  totals: { takedowns_90d: number; frozen_minors: number; waitlist: number; terms_version: string | null; terms_not_accepted: number } | null
  controls: { publishers_open: number; publishers_unverified: number; left_bad_experience_90d: number } | null
  legal: { reviewed: number; reviewed_in_time: number; median_review_hours: number | null; violence_reports: number; minor_reports?: number; reports_total: number } | null
}

/** Read on its own: it scans the events table and must not lose the page. */
export interface SharedDevices { same_device: number; network_only: number }

/** A reported post or comment: an excerpt and where it sits. Never the photo or video. */
export interface ReportedContent { found: boolean; excerpt?: string | null; post_id?: string | null; profile_id?: string | null; profile_role?: string | null; hidden?: boolean; has_photos?: boolean }

export interface ReportDetail {
  id: string; category: string; place: ReportPlace; status: string; serious: boolean
  created_at: string; reviewed_at: string | null; admin_note: string | null
  words: string; content_type: string; content_id: string | null
  content: ReportedContent | null
  target: { id: string; name: string | null; role: string | null; blocked: boolean; frozen?: boolean } | null
  target_deleted: boolean; reporter_deleted: boolean; can_block: boolean; can_takedown: boolean
  /** Since when files of this report are held (docs/engineering/operations.md, "Hold one file"). */
  held_since?: string | null
  /** false: every held file already has a deletion date. */
  held_open?: boolean
  /** The day those files are deleted, YYYY-MM-DD. */
  files_deleted_on?: string | null
  /** Where the photo they reported is, when the profile shows another one now. */
  reported_photo?: string | null
}

export type ReportAction = 'block' | 'takedown' | 'close'

export interface WatchAccount {
  profile_id: string; name: string | null; role: string | null; tier: 'red' | 'yellow' | 'grey'; joined_at: string
  wrote_to: number; answered: number; same_message_to: number
  limit_refusals: number; limit_first_week: boolean; limit_later: boolean
  blocked_by: number; harsh_blocks: number; block_reasons: Record<string, number>; open_opportunities: number
}

export const UNREAD = 'No se pudo leer'

const CATEGORY: Record<string, string> = {
  harassment: 'Acoso',
  spam: 'Spam',
  money_request: 'Pidió dinero',
  inappropriate_content: 'Contenido inapropiado',
  impersonation: 'Se hace pasar por otra persona',
  hate_speech: 'Discurso de odio',
  violence: 'Amenaza o violencia',
  minor_involved: 'Involucra a alguien menor de 18',
  misinformation: 'Información falsa',
  other: 'Otro motivo',
}
export const categoryLabel = (category: string) => CATEGORY[category] ?? CATEGORY.other

const PLACE_SENTENCE: Record<ReportPlace, string> = {
  profile: 'Reportaron un perfil.',
  post: 'Reportaron una publicación.',
  chat: 'Reportaron un chat.',
  opportunity: 'Reportaron una oportunidad.',
  offer: 'Reportaron una oferta de marca.',
}
export const placeSentence = (place: ReportPlace) => PLACE_SENTENCE[place] ?? PLACE_SENTENCE.profile

export const PLACE_LABEL: [ReportPlace, string][] = [
  ['profile', 'Perfiles'],
  ['post', 'Publicaciones y comentarios'],
  ['chat', 'Chats'],
  ['opportunity', 'Oportunidades'],
  ['offer', 'Ofertas de marcas'],
]

const HOUR = 3_600_000
const plural = (count: number, one: string, many: string) => `${n(count)} ${count === 1 ? one : many}`

/** How long something has waited, in the words the page uses. */
function waited(ms: number): string {
  if (ms < HOUR) return 'menos de una hora'
  if (ms < 24 * HOUR) return plural(Math.floor(ms / HOUR), 'hora', 'horas')
  return plural(Math.floor(ms / (24 * HOUR)), 'día', 'días')
}

export interface ReportRowText { title: string; detail: string; late: boolean }

/** One waiting report: what, where, how long, and whether its target passed. */
export function reportRow(row: { category: string; place: ReportPlace; serious: boolean; created_at: string }, readAt: string): ReportRowText {
  const age = Math.max(0, new Date(readAt).getTime() - new Date(row.created_at).getTime())
  const limitMs = row.serious ? 24 * HOUR : 72 * HOUR
  const limit = row.serious ? '24 horas' : '3 días'
  const late = age > limitMs
  const when = late
    ? `Espera hace ${waited(age)} y el límite era ${limit}.`
    : `Llegó hace ${age < 24 * HOUR && !row.serious ? 'menos de un día' : waited(age)}. Límite: ${limit}.`
  return { title: categoryLabel(row.category), detail: `${placeSentence(row.place)} ${when}`, late }
}

export const reportsTitle = (pending: number) =>
  pending === 0 ? 'No hay reportes sin revisar' : `${plural(pending, 'reporte', 'reportes')} sin revisar`

export interface WatchRow { key: string; tone: 'red' | 'yellow'; title: string; detail: string; to?: string }

/** "Conviene mirar": a row is hidden at zero. */
export function watchRows(w: NonNullable<SafetyData['watch']>): WatchRow[] {
  const rows: WatchRow[] = []
  if (w.red > 0) {
    rows.push({
      key: 'red', tone: 'red', to: '/admin/reports?ver=cuentas',
      title: w.red === 1 ? '1 cuenta puede estar molestando' : `${n(w.red)} cuentas pueden estar molestando`,
      detail: w.red === 1 ? 'Escribe a muchas personas y casi nadie le responde.' : 'Escriben a muchas personas y casi nadie les responde.',
    })
  }
  if (w.yellow > 0) {
    const parts: string[] = []
    if (w.yellow_repeated > 0) parts.push(w.yellow_repeated === 1 ? '1 repitió el mismo mensaje.' : `${n(w.yellow_repeated)} repitieron el mismo mensaje.`)
    if (w.yellow_blocked > 0) parts.push(w.yellow_blocked === 1 ? '1 fue bloqueada por 2 miembros o más.' : `${n(w.yellow_blocked)} fueron bloqueadas por 2 miembros o más.`)
    if (w.yellow_harsh > 0) parts.push(w.yellow_harsh === 1 ? '1 fue bloqueada por acoso, spam o perfil falso.' : `${n(w.yellow_harsh)} fueron bloqueadas por acoso, spam o perfil falso.`)
    if (w.yellow_limit > 0) parts.push(w.yellow_limit === 1 ? '1 llegó al límite diario después de su primera semana.' : `${n(w.yellow_limit)} llegaron al límite diario después de su primera semana.`)
    rows.push({
      key: 'yellow', tone: 'yellow', to: '/admin/reports?ver=cuentas',
      title: `${plural(w.yellow, 'cuenta', 'cuentas')} para tener en cuenta`,
      detail: parts.join(' '),
    })
  }
  if (w.missing_birth_date > 0) {
    // No button: no page lists these people, and there is nothing to do by hand.
    rows.push({
      key: 'dob', tone: 'yellow',
      title: `${plural(w.missing_birth_date, 'miembro', 'miembros')} sin fecha de nacimiento`,
      detail: 'Ya pasó el plazo para completarla. Su perfil está oculto hasta que la den. Hockia se la pide al entrar.',
    })
  }
  return rows
}

const dayMonth = (iso: string) => new Intl.DateTimeFormat('es', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(iso))

const fullDay = (iso: string) => new Intl.DateTimeFormat('es', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso))

/** Cases with files held (docs/engineering/operations.md, "Hold one file"); `report_id` is the oldest one's. */
export interface FileHolds { cases: number; oldest_at: string | null; report_id: string | null }

export const filesDeletedOn = (day: string) => `Los archivos de este reporte se eliminarán el ${dayMonth(day)}.`
export const heldInReport = (since: string) => `Hay archivos retenidos en este reporte desde el ${fullDay(since)}.`

/** The end of "Conviene mirar". null = could not be read, which is never "none". `alone`: nothing else to look at. */
export function heldFilesLine(h: FileHolds | null, alone = false): string | null {
  if (h === null) return 'No se pudo leer si hay archivos retenidos.'
  if (h.cases === 0 || !h.oldest_at) return null
  const day = fullDay(h.oldest_at)
  const start = alone ? 'Hay' : 'Además, hay'
  return h.cases === 1 ? `${start} 1 caso con archivos retenidos desde el ${day}.` : `${start} ${n(h.cases)} casos con archivos retenidos. El más antiguo, desde el ${day}.`
}

/** People who were not told that their account was closed, or is open again. No names here. */
export function waitingEmailRows(rows: WaitingEmail[]): WatchRow[] {
  return rows.map((w) => {
    const day = dayMonth(w.since)
    const what = w.kind === 'closed' ? 'cuenta bloqueada' : 'cuenta activa otra vez'
    return {
      key: `email-${w.kind}-${w.profile_id}`, tone: w.state === 'failed' ? 'red' : 'yellow', to: `/admin/directory?profile=${w.profile_id}`,
      title: w.unknown ? `Revisa el email a una ${what}` : w.state === 'failed' ? `No se pudo avisar a una ${what}` : `Falta avisar a una ${what}`,
      detail: `${roleLabel(w.role)}, desde el ${day}. ${w.unknown ? 'No sabemos si salió.' : w.state === 'failed' ? 'El email no salió.' : 'Todavía no recibió el email.'}`,
    }
  })
}

/** New accounts with spam signals in the last 7 days. */
export const spamTitle = (count: number) =>
  count === 0 ? 'Ninguna cuenta nueva con señales de spam en 7 días'
    : count === 1 ? '1 cuenta nueva con señales de spam en 7 días'
      : `${n(count)} cuentas nuevas con señales de spam en 7 días`

/** What hiding this content means, before it is done. */
export function takedownDetail(category: string, content: ReportedContent | null, contentType: string): string {
  const grave = category === 'inappropriate_content' || category === 'minor_involved'
  const photos = contentType === 'post' && content?.has_photos === true
  if (grave) return `Deja de verse en Hockia${photos ? ' y sus fotos se borran a los 30 días' : ''}. Si puede ser un delito, no lo bajes: bloquea la cuenta y sigue la guía.`
  return `Deja de verse en Hockia. Se puede deshacer durante 30 días${photos ? '; después se borran sus fotos' : ''}.`
}

const BLOCK_REASON: Record<string, string> = {
  no_contact: 'No quería contacto',
  spam: 'Spam',
  harassment: 'Acoso',
  inappropriate: 'Contenido inapropiado',
  fake_profile: 'Perfil falso',
  other: 'Otro motivo',
  none: 'No dio un motivo',
}

/** Reasons members gave when blocking, biggest first; "no reason" always last. */
export function blockReasons(reasons: Record<string, number>): { key: string; label: string; n: number; grey: boolean }[] {
  return Object.entries(reasons)
    .filter(([, count]) => count > 0)
    .map(([key, count]) => ({ key, label: BLOCK_REASON[key] ?? BLOCK_REASON.other, n: count, grey: key === 'none' }))
    .sort((a, b) => Number(a.grey) - Number(b.grey) || b.n - a.n)
}

/** What one account on the list did, in one or two sentences. Numbers only. */
export function watchSentence(a: WatchAccount): string {
  const parts: string[] = []
  if (a.wrote_to >= 10 && a.answered * 5 < a.wrote_to) {
    parts.push(`Le escribió a ${plural(a.wrote_to, 'persona', 'personas')} y ${a.answered === 1 ? 'le respondió 1' : `le respondieron ${n(a.answered)}`}.`)
  }
  if (a.same_message_to >= 5) parts.push(`Mandó el mismo mensaje a ${n(a.same_message_to)} personas.`)
  if (a.blocked_by >= 2) {
    const reasons = blockReasons(a.block_reasons).map((r) => `${r.label.toLowerCase()} (${n(r.n)})`).join(', ')
    parts.push(`${n(a.blocked_by)} miembros bloquearon esta cuenta${reasons ? `: ${reasons}` : ''}.`)
  }
  if (a.harsh_blocks > 0) {
    parts.push(a.harsh_blocks === 1 ? 'Un miembro la bloqueó por acoso, spam o perfil falso.' : `${n(a.harsh_blocks)} bloqueos por acoso, spam o perfil falso.`)
  }
  if (a.limit_later) {
    parts.push(a.limit_refusals > 0
      ? `Llegó al límite diario y quiso seguir ${a.limit_refusals === 1 ? '1 vez' : `${n(a.limit_refusals)} veces`}.`
      : 'Llegó al límite diario después de su primera semana.')
  } else if (a.limit_first_week) {
    parts.push('Llegó al límite de su primera semana.')
  }
  if (a.open_opportunities > 0) parts.push(`Tiene ${plural(a.open_opportunities, 'oportunidad abierta', 'oportunidades abiertas')}.`)
  return parts.join(' ')
}

/**
 * Two choices per account. A writing signal (many people, a repeated message,
 * the daily limit) can be judged "not spam". When the only signal is blocks by
 * members there is nothing to call spam: the admin marks it as looked at.
 */
export function watchVerdict(a: WatchAccount): 'not_spam' | 'looked' {
  const writes = (a.wrote_to >= 10 && a.answered * 5 < a.wrote_to) || a.same_message_to >= 5 || a.limit_later || a.limit_first_week
  return writes ? 'not_spam' : 'looked'
}

const ROLE: Record<string, string> = { player: 'Jugador', coach: 'Entrenador', club: 'Club', brand: 'Marca', umpire: 'Árbitro' }
export const roleLabel = (role: string | null | undefined) => (role && ROLE[role]) || 'Miembro'

const value = (v: number | null | undefined) => (v === null || v === undefined ? UNREAD : n(v))

/** Text for Legal: every total on the page, with when it was read. No names. */
export function legalTotals(d: SafetyData, shared: SharedDevices | null): string {
  const read = new Intl.DateTimeFormat('es', { dateStyle: 'long', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(d.read_at))
  const lines = [`Totales de Seguridad de Hockia. Leídos el ${read} (UTC).`, '']
  lines.push(`Reportes sin revisar: ${value(d.reports?.pending)}`)
  lines.push(`Reportes desde el inicio: ${value(d.legal?.reports_total)}`)
  if (d.legal) {
    lines.push(`Reportes revisados: ${n(d.legal.reviewed)}`)
    lines.push(`Revisados a tiempo: ${d.legal.reviewed === 0 ? 'Ninguno revisado' : `${n(d.legal.reviewed_in_time)} de ${n(d.legal.reviewed)}`}`)
    lines.push(`Tiempo típico para revisar un reporte: ${d.legal.median_review_hours === null ? 'Ninguno revisado' : `${n(d.legal.median_review_hours)} horas`}`)
    lines.push(`Reportes por amenaza o violencia: ${n(d.legal.violence_reports)}`)
    lines.push(`Reportes que dicen que hay un menor: ${value(d.legal.minor_reports)}`)
  } else {
    lines.push(`Reportes revisados: ${UNREAD}`)
  }
  for (const [place, label] of PLACE_LABEL) lines.push(`Reportes de ${label.toLowerCase()}: ${value(d.places?.[place])}`)
  lines.push(`Cuentas que pueden estar molestando: ${value(d.watch?.red)}`)
  lines.push(`Cuentas para tener en cuenta: ${value(d.watch?.yellow)}`)
  lines.push(`Cuentas nuevas en el límite de su primera semana: ${value(d.watch?.grey)}`)
  lines.push(`Miembros sin fecha de nacimiento con el plazo vencido: ${value(d.watch?.missing_birth_date)}`)
  lines.push(`Bloqueos por acoso, spam o perfil falso en 30 días: ${value(d.watch?.harsh_blocks_30d)}`)
  lines.push(`Cuentas con señales de spam en 30 días: ${value(d.spam?.accounts_30d)}`)
  lines.push(`Cuentas bloqueadas por el equipo: ${value(d.blocks?.by_admin)}`)
  lines.push(`Miembros bloqueados por otros miembros: ${value(d.blocks?.member_blocked_accounts)}`)
  lines.push(`Contenido bajado en 90 días: ${value(d.totals?.takedowns_90d)}`)
  lines.push(`Menores de 18 frenados: ${value(d.totals?.frozen_minors)}`)
  lines.push(`Menores en lista de espera: ${value(d.totals?.waitlist)}`)
  lines.push(`No aceptaron los Términos actuales: ${value(d.totals?.terms_not_accepted)}`)
  lines.push(`Clubes y entrenadores sin verificar con una oportunidad abierta: ${d.controls ? `${n(d.controls.publishers_unverified)} de ${n(d.controls.publishers_open)}` : UNREAD}`)
  lines.push(`Comparten dispositivo con una cuenta bloqueada: ${value(shared?.same_device)}`)
  lines.push(`Comparten solo la red con una cuenta bloqueada: ${value(shared?.network_only)}`)
  lines.push(`Se fueron por una mala experiencia con otro miembro en 90 días: ${value(d.controls?.left_bad_experience_90d)}`)
  return lines.join('\n')
}
