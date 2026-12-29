/**
 * New admin portal (founder approved 2026-12-24): the rules every page shares.
 * Spanish only. Pure functions, so the colour rule and each sentence have tests.
 */

export type Verdict = 'green' | 'yellow' | 'red'
/** The solid colour of a bar. */
export const TONE_FILL: Record<Verdict, string> = { green: '#15803D', yellow: '#F2B705', red: '#DC2626' }

/** Fewer cases than this: no rate and no verdict. */
export const MIN_CASES = 30

/**
 * One colour rule everywhere. Green reaches the reference, yellow is short by
 * up to a quarter, red by more. Exactly 75% is yellow, exactly 100% is green.
 * No reference (missing or zero): no verdict.
 */
export function verdict(value: number | null | undefined, reference: number | null | undefined, lowerIsBetter = false): Verdict | null {
  if (value == null || reference == null || !(reference > 0)) return null
  if (lowerIsBetter) return value <= reference ? 'green' : value <= reference * 1.25 ? 'yellow' : 'red'
  return value >= reference ? 'green' : value >= reference * 0.75 ? 'yellow' : 'red'
}

/** The colour against the weeks before. Under 30 then: none, a few cases move it too much. */
export const versusBefore = (now: number, before: number | null | undefined): Verdict | null => (before == null || before < MIN_CASES ? null : verdict(now, before))
/** Why there is no colour. */
export const noColour = (before: number | null | undefined) => (before == null ? 'Sin comparación' : 'Pocos casos')

/** "12% más que antes", "Más de 4 veces lo de antes". Null without a base of 30: the numbers alone say it. */
export function changeWords(now: number, before: number | null | undefined): string | null {
  if (before == null || before < MIN_CASES) return null
  if (now >= before * 3) return `${now % before === 0 ? '' : 'Más de '}${Math.floor(now / before)} veces lo de antes`
  const change = Math.round(((now - before) / before) * 100)
  return change === 0 ? 'Casi igual que antes' : `${Math.abs(change)}% ${change > 0 ? 'más' : 'menos'} que antes`
}

/** What the chip says: against a goal, or against our own average before. */
export function verdictWords(v: Verdict, against: 'goal' | 'before'): { long: string; short: string } {
  if (against === 'goal') {
    return v === 'green' ? { long: 'Meta alcanzada', short: 'Meta' } : v === 'yellow' ? { long: 'Cerca de la meta', short: 'Cerca' } : { long: 'Lejos de la meta', short: 'Lejos' }
  }
  return v === 'green' ? { long: 'Mejor que antes', short: 'Mejor' } : v === 'yellow' ? { long: 'Un poco peor', short: 'Un poco peor' } : { long: 'Mucho peor', short: 'Mucho peor' }
}

/** "41" for 79 of 191. Null under 30 cases: say "x de y" instead. */
export function per100(part: number, whole: number): number | null {
  if (whole < MIN_CASES) return null
  return Math.round((part / whole) * 100)
}

/** "77%" of a whole. Something that rounds to nothing is "<1%". Null without a whole. */
export function percent(part: number, whole: number): string | null {
  if (!(whole > 0)) return null
  const value = Math.round((part / whole) * 100)
  return value === 0 && part > 0 ? '<1%' : value === 100 && part < whole ? '>99%' : `${value}%`
}

/** A share, how it reads, and the same one a month earlier. */
export interface Compared { text: string; tone: Verdict | null; before: string | null }

/**
 * A share of a base and the same share before. Both are compared as printed,
 * so two equal numbers never differ in colour. Under 30 cases on either side:
 * "x de y" there, and no colour. `judged` false: shown, never coloured.
 */
export function compare(part: number, whole: number, before: { part: number; whole: number } | null, judged = true): Compared {
  const say = (p: number, w: number) => (w < MIN_CASES ? `${n(p)} de ${n(w)}` : percent(p, w) ?? '')
  const now = per100(part, whole)
  const then = before && per100(before.part, before.whole)
  return { text: say(part, whole), tone: judged && now != null && then != null ? verdict(now, then) : null, before: before && before.whole > 0 ? say(before.part, before.whole) : null }
}

// es-AR writes 1.560; plain "es" leaves four digits without the point.
const nf = new Intl.NumberFormat('es-AR')
export const n = (value: number) => nf.format(value)

/** "Jueves 24 de diciembre" from a date-only string, read as that calendar day. */
export function longDay(isoDate: string): string {
  const text = new Intl.DateTimeFormat('es', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${isoDate}T00:00:00Z`))
  return text.charAt(0).toUpperCase() + text.slice(1).replace(',', '')
}

export function monthName(isoDate: string): string {
  return new Intl.DateTimeFormat('es', { month: 'long', timeZone: 'UTC' }).format(new Date(`${isoDate}T00:00:00Z`))
}

/** "Dic" */
export function shortMonth(isoDate: string): string {
  const m = new Intl.DateTimeFormat('es', { month: 'short', timeZone: 'UTC' }).format(new Date(`${isoDate}T00:00:00Z`)).replace('.', '').slice(0, 3)
  return m[0].toUpperCase() + m.slice(1)
}

export function dayAndMonth(isoDate: string): string {
  return new Intl.DateTimeFormat('es', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${isoDate}T00:00:00Z`))
}

/** "5 nov" under the first bar and at each month change, the day alone after. */
export function blockLabels(starts: string[]): string[] {
  let month = ''
  return starts.map((iso) => {
    const date = new Date(`${iso}T00:00:00Z`)
    const m = new Intl.DateTimeFormat('es', { month: 'short', timeZone: 'UTC' }).format(date).replace('.', '')
    const day = String(date.getUTCDate())
    if (m === month) return day
    month = m
    return `${day} ${m}`
  })
}

// ── Hoy: what the page reads ────────────────────────────────────────────────

export interface TodayData {
  read_at: string
  today: string
  attention: { reports_pending: number; reports_oldest_at: string | null; expiring: number; expiring_publishers: number } | null
  answers: { goal: number; sent: number; answered: number; applicants_30d: number; applicants_30d_unanswered: number; applicants_30d_unanswered_recent?: number; waiting: number; top_publishers: { publishers: number; waiting: number } | null } | null
  signings: { goal: number; confirmed: number; accepted_unconfirmed: number } | null
  return: { goal: number; month: string | null; measurable: number | null; returned: number | null; month_complete: boolean | null; pending_month: string | null; pending_joined: number | null; pending_from: string | null; members: number } | null
  growth: { blocks: { starts: string; n: number }[]; latest: number; before: number | null; unknown_origin: number; unknown_origin_ios: number } | null
  numbers: { members: number; members_new_7d: number; opened: number; opened_before: number | null; open_opportunities: number; open_opportunities_before: number | null; applications: number; applications_before: number | null } | null
}

export interface AttentionRow {
  key: string
  tone: 'yellow' | 'red'
  title: string
  detail: string
  action: string
  to: string
}

const DAY = 86_400_000

/** Rows that need the founder, most urgent first. Empty when there is nothing. */
export function attentionRows(a: NonNullable<TodayData['attention']>, readAt: string): AttentionRow[] {
  const rows: AttentionRow[] = []
  if (a.reports_pending > 0) {
    const waited = a.reports_oldest_at ? new Date(readAt).getTime() - new Date(a.reports_oldest_at).getTime() : 0
    const days = Math.floor(waited / DAY)
    rows.push({
      key: 'reports',
      // Reports: yellow under 24 hours, red from 24 hours.
      tone: waited >= DAY ? 'red' : 'yellow',
      title: a.reports_pending === 1 ? '1 reporte sin revisar' : `${n(a.reports_pending)} reportes sin revisar`,
      detail: days < 1
        ? (a.reports_pending === 1 ? 'Llegó hace menos de un día.' : 'El más antiguo llegó hace menos de un día.')
        : (a.reports_pending === 1 ? `Espera hace ${days === 1 ? '1 día' : `${n(days)} días`}.` : `El más antiguo espera hace ${days === 1 ? '1 día' : `${n(days)} días`}.`),
      action: 'Revisar',
      to: '/admin/reports',
    })
  }
  if (a.expiring > 0) {
    rows.push({
      key: 'expiring',
      tone: 'yellow',
      title: a.expiring === 1 ? '1 postulación vence en los próximos 3 días' : `${n(a.expiring)} postulaciones vencen en los próximos 3 días`,
      detail: a.expiring_publishers === 1
        ? 'Es de 1 club o entrenador que todavía no respondió.'
        : `Son de ${n(a.expiring_publishers)} clubes y entrenadores que todavía no respondieron.`,
      action: 'Ver oportunidades',
      to: '/admin/opportunities',
    })
  }
  return rows
}

export interface CardText {
  title: string
  /** The number on the meter, when the card has one. */
  value: number | null
  verdict: Verdict | null
  detail: string | null
  /** A fixed sentence, shown only while its condition holds. */
  note: { label: 'Qué hacer' | 'Qué falta saber' | 'Cuidado'; text: string } | null
}

/** "el 69% de las postulaciones en espera: 453 de 654." */
const waitingShare = (part: number, whole: number) => (whole < MIN_CASES ? `${n(part)} de las ${n(whole)} postulaciones en espera.` : `el ${percent(part, whole)} de las postulaciones en espera: ${n(part)} de ${n(whole)}.`)

export function answersCard(a: NonNullable<TodayData['answers']>): CardText {
  const rate = per100(a.answered, a.sent)
  return {
    title: a.sent === 0
      ? 'Todavía no hay postulaciones para medir'
      : rate == null
        ? `Los clubes respondieron ${n(a.answered)} de ${n(a.sent)} postulaciones`
        : `Los clubes responden el ${rate}% de las postulaciones`,
    value: rate,
    verdict: rate == null ? null : verdict(rate, a.goal),
    detail: a.applicants_30d > 0
      ? `De las ${n(a.applicants_30d)} personas que se postularon en 30 días, ${n(a.applicants_30d_unanswered)} siguen sin respuesta${a.applicants_30d >= MIN_CASES && a.applicants_30d_unanswered > 0 ? `: el ${percent(a.applicants_30d_unanswered, a.applicants_30d)}` : ''}.`
        // Many of them only just applied: said so the number does not read worse than it is.
        + ((a.applicants_30d_unanswered_recent ?? 0) > 0 ? ` De esas, ${n(a.applicants_30d_unanswered_recent ?? 0)} se postularon en los últimos 3 días.` : '')
      : null,
    note: a.top_publishers
      ? {
          label: 'Qué hacer',
          text: a.top_publishers.publishers === 1
            ? `escribirle al club o entrenador que junta ${waitingShare(a.top_publishers.waiting, a.waiting)}`
            : `escribirles a los ${n(a.top_publishers.publishers)} clubes y entrenadores que juntan ${waitingShare(a.top_publishers.waiting, a.waiting)}`,
        }
      : null,
  }
}

export function signingsCard(s: NonNullable<TodayData['signings']>): CardText {
  const waiting = s.accepted_unconfirmed
  return {
    title: s.confirmed === 0 ? 'Todavía no hay ningún fichaje confirmado' : s.confirmed === 1 ? '1 fichaje confirmado' : `${n(s.confirmed)} fichajes confirmados`,
    value: s.confirmed,
    verdict: verdict(s.confirmed, s.goal),
    detail: waiting === 0 ? null : waiting === 1 ? '1 jugador aceptó una oferta. Falta saber si fichó.' : `${n(waiting)} jugadores aceptaron una oferta. Falta saber si ficharon.`,
    note: waiting === 0 ? null : { label: 'Qué hacer', text: waiting === 1 ? 'preguntarle a ese jugador y a su club.' : `preguntarles a esos ${n(waiting)} jugadores y a sus clubes.` },
  }
}

export function returnCard(r: NonNullable<TodayData['return']>): CardText {
  const measured = r.month != null && r.measurable != null && r.returned != null
  const rate = measured ? per100(r.returned as number, r.measurable as number) : null
  // The newest month that cannot be measured yet matters when it holds more
  // than half of all members: the headline says little about them.
  const pendingMatters = r.pending_month != null && r.pending_joined != null && r.pending_from != null && r.pending_joined * 2 > r.members
  return {
    title: rate == null ? 'Todavía no se puede medir cuántos vuelven' : `Vuelve el ${rate}% de las personas nuevas`,
    value: rate,
    verdict: rate == null ? null : verdict(rate, r.goal),
    detail: measured ? `Volvieron ${n(r.returned as number)} de las ${n(r.measurable as number)} que se registraron en ${monthName(r.month as string)}.` : null,
    note: pendingMatters
      ? { label: 'Qué falta saber', text: `si vuelven los que entraron en ${monthName(r.pending_month as string)}, que son el ${percent(r.pending_joined as number, r.members)} de los miembros. Se podrá medir desde el ${dayAndMonth(r.pending_from as string)}.` }
      : null,
  }
}

export function growthCard(g: NonNullable<TodayData['growth']>): CardText {
  // Origin is worth a line when a third or more of the new members have none.
  const originUnknown = g.latest > 0 && g.unknown_origin * 3 >= g.latest
  const change = changeWords(g.latest, g.before)
  return {
    title: g.latest === 1 ? 'Se sumó 1 miembro en 7 días' : `Se sumaron ${n(g.latest)} miembros en 7 días`,
    value: g.latest,
    verdict: versusBefore(g.latest, g.before),
    detail: g.before == null ? null : `${change ? `${change}. ` : ''}Se sumaban ${n(g.before)} por semana.`,
    note: originUnknown
      ? { label: 'Qué falta saber', text: `cómo ${g.latest < MIN_CASES ? `llegaron ${n(g.unknown_origin)} de ${n(g.latest)}` : `llegó el ${percent(g.unknown_origin, g.latest)}`}.${g.unknown_origin_ios * 2 > g.unknown_origin ? ' La mayoría se registró en un iPhone.' : ''}` }
      : null,
  }
}

// ── The sections of the menu, and where each page of the old portal lives ─────────

export interface OldPage { path: string; label: string; detail: string }
export interface PortalSection {
  key: 'hoy' | 'objetivos' | 'usuarios' | 'clubes' | 'oportunidades' | 'uso' | 'seguridad' | 'gastos' | 'herramientas'
  label: string
  detail: string
  /** Where the menu entry goes today. */
  to: string
  /** Pages of the old portal that belong here until the new page ships. */
  old: OldPage[]
}

export const SECTIONS: PortalSection[] = [
  { key: 'hoy', label: 'Hoy', detail: 'Lo que tienes que mirar primero', to: '/admin/overview', old: [
    { path: '/admin/monthly-report', label: 'Informe mensual', detail: 'El resumen de cada mes' },
    { path: '/admin/investors', label: 'Vista para inversores', detail: 'Los números que se comparten con un enlace' },
  ] },
  { key: 'objetivos', label: 'Objetivos', detail: 'Las metas al 31 de marzo', to: '/admin/goals', old: [] },
  { key: 'usuarios', label: 'Usuarios', detail: 'Quiénes son, de dónde vienen, dónde se traban', to: '/admin/people', old: [
    { path: '/admin/users', label: 'Análisis de oportunidades', detail: 'Jugadores, clubes y marcas' },
    { path: '/admin/countries', label: 'Nacionalidades', detail: 'Doble nacionalidad y pasaporte europeo' },
    { path: '/admin/attribution', label: 'Origen', detail: 'De dónde llegan' },
    { path: '/admin/devices', label: 'Dispositivos', detail: 'Quién usa cada dispositivo' },
    { path: '/admin/ecosystem', label: 'Alcance', detail: 'Cuánto del hockey del mundo está en Hockia' },
  ] },
  { key: 'clubes', label: 'Clubes', detail: 'Clubes, ligas y regiones del mundo', to: '/admin/world', old: [] },
  { key: 'oportunidades', label: 'Oportunidades', detail: 'Del interés al fichaje', to: '/admin/opportunities', old: [] },
  { key: 'uso', label: 'Uso', detail: 'Qué hacen y si vuelven', to: '/admin/usage', old: [
    { path: '/admin/engagement', label: 'Uso por miembro', detail: 'Tiempo y visitas' },
    { path: '/admin/feature-usage', label: 'Uso por función', detail: 'Qué partes se usan' },
    { path: '/admin/product-health', label: 'Embudos y regreso', detail: 'Pasos y regreso' },
    { path: '/admin/messaging-health', label: 'Mensajes', detail: 'Chats y respuestas' },
    { path: '/admin/feed', label: 'Publicaciones', detail: 'Publicaciones, me gusta y comentarios' },
    { path: '/admin/community', label: 'Preguntas y respuestas', detail: 'Lo que se pregunta en Community' },
    { path: '/admin/discovery', label: 'Búsquedas', detail: 'Búsquedas y Hockia AI' },
    { path: '/admin/ai-opinions', label: 'Opiniones de Hockia AI', detail: 'Cuántas se generan y qué dicen los clubes' },
    { path: '/admin/hockia-ai-feedback', label: 'Respuestas de Hockia AI', detail: 'Lo que dicen de las respuestas' },
    { path: '/admin/feedback', label: 'Comentarios', detail: 'Mensajes de los miembros' },
    { path: '/admin/app-ratings', label: 'Calificaciones', detail: 'Calificaciones de la app' },
    { path: '/admin/account-deletions', label: 'Cuentas eliminadas', detail: 'Por qué se van' },
    { path: '/admin/preferences', label: 'Preferencias', detail: 'Ajustes elegidos' },
  ] },
  { key: 'seguridad', label: 'Seguridad', detail: 'Reportes, spam y bloqueos', to: '/admin/reports', old: [
    { path: '/admin/reports?vista=anterior', label: 'Lista anterior de reportes', detail: 'Todos los reportes, también los ya revisados' },
    { path: '/admin/spam-signals', label: 'Señales de spam', detail: 'Cuentas con señales de spam' },
    { path: '/admin/member-blocks', label: 'Bloqueos entre miembros', detail: 'Cuentas que otros miembros bloquearon' },
    { path: '/admin/sign-in-traffic', label: 'Intentos de ingreso', detail: 'Ingresos y registros por red y dispositivo' },
  ] },
  { key: 'gastos', label: 'Gastos', detail: 'Lo que cuesta mantener Hockia', to: '/admin/costs', old: [] },
  { key: 'herramientas', label: 'Herramientas', detail: 'Buscar, corregir, enviar', to: '/admin/settings', old: [] },
]

/** The tools page: links only, no numbers. */
export const TOOL_GROUPS: { title: string; items: OldPage[] }[] = [
  { title: 'Personas y clubes', items: [
    { path: '/admin/directory', label: 'Buscar y editar un perfil', detail: 'Corregir datos, bloquear o marcar como prueba' },
    { path: '/admin/data-issues', label: 'Cuentas sin perfil y datos por corregir', detail: 'Personas que entraron y no eligieron su rol' },
  ] },
  { title: 'Envíos', items: [
    { path: '/admin/email', label: 'Emails y campañas', detail: 'Plantillas, envíos y resultados' },
    { path: '/admin/outreach', label: 'Contactos externos', detail: 'Clubes y personas fuera de Hockia' },
  ] },
  { title: 'Control', items: [
    { path: '/admin/offers', label: 'Campañas de marcas', detail: 'Revisar y quitar campañas' },
    { path: '/admin/audit-log', label: 'Historial de cambios', detail: 'Todo lo que se hizo desde este portal' },
  ] },
]

/** Which section a page of the portal belongs to, for the menu's highlight. */
export function sectionOf(pathname: string, search: string): PortalSection['key'] {
  if (pathname === '/admin/settings') {
    const asked = new URLSearchParams(search).get('seccion')
    return SECTIONS.find((s) => s.key === asked)?.key ?? 'herramientas'
  }
  if (pathname.startsWith('/admin/opportunities')) return 'oportunidades'
  if (pathname.startsWith('/admin/world')) return 'clubes'
  if (pathname.startsWith('/admin/people')) return 'usuarios'
  if (pathname.startsWith('/admin/usage')) return 'uso'
  for (const section of SECTIONS) {
    if (section.to === pathname || section.old.some((page) => pathname.startsWith(page.path))) return section.key
  }
  return 'herramientas'
}
