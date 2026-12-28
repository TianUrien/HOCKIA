/**
 * Oportunidades, "Resumen" (new admin portal, slice C): the rules behind its
 * cards. Pure functions; every sentence shows only while it is true.
 */
import type { Explanation } from '../components/portal/PortalParts'
import { MIN_CASES, compare, dayAndMonth, n, per100, percent, verdict, type Compared, type TodayData, type Verdict } from './portal'

export interface WaitingRow { id: string; name: string; waiting: number; oldest_at: string; expires_at: string | null; last_visit: string | null; push: boolean }
export type SupplyGroup = 'men' | 'women' | 'mixed' | 'goalkeepers'
export interface PathCounts { opened: number; viewed: number; applied: number; answered: number; shortlisted: number; accepted: number }
export interface PushSide { publishers: number; sent: number; answered: number }

export interface OpportunitiesData {
  read_at: string
  today: string
  open: { roles: number; publishers: number } | null
  path: PathCounts | null
  path_before: PathCounts | null
  /** The headline of "Respuestas en 14 días", 30 days earlier. */
  answers_before: { sent: number; answered: number } | null
  waiting: { total: number; rows: WaitingRow[] } | null
  supply: { roles: number; applications: number; groups: { group: SupplyGroup; roles: number; applications: number }[] } | null
  push: { goal: number; on: PushSide; off: PushSide } | null
}

const DAY = 86_400_000
const some = (count: number, one: string, many: string) => (count === 1 ? `1 ${one}` : `${n(count)} ${many}`)

export function openLine(open: OpportunitiesData['open']): string {
  if (!open) return 'Últimos 30 días.'
  if (open.roles === 0) return 'Últimos 30 días. Hoy no hay ninguna abierta.'
  return `Últimos 30 días. Hoy hay ${some(open.roles, 'abierta', 'abiertas')}, de ${some(open.publishers, 'club o entrenador', 'clubes y entrenadores')}.`
}

// ── The path of a person ────────────────────────────────────────────────────

export interface PathRow { label: string; n: number; share: Compared }

/**
 * Each step against the one before it, and against the same step a month
 * earlier. The club's steps have no colour: whoever applied days ago has not
 * had time to be answered, and the month before has.
 */
export function pathCard(p: PathCounts, before: PathCounts | null): { title: string; few: boolean; unknown: string | null; rows: PathRow[] } {
  const step = (label: string, key: keyof PathCounts, from: keyof PathCounts, title: (share: string) => string, judged = false) => ({
    row: { label, n: p[key], share: compare(p[key], p[from], before && { part: before[key], whole: before[from] }, judged) },
    from: p[from], ratio: p[from] > 0 ? p[key] / p[from] : 1, title: title(percent(p[key], p[from]) ?? ''),
  })
  const steps = [
    step('Miraron una oportunidad', 'viewed', 'opened', (v) => `El ${v} de los que entran mira una oportunidad`, true),
    step('Se postularon', 'applied', 'viewed', (v) => `El ${v} de los que miran una oportunidad se postula`, true),
    step('Tuvieron respuesta', 'answered', 'applied', (v) => `El ${v} de los que se postulan recibe una respuesta`),
    step('Quedaron preseleccionadas', 'shortlisted', 'answered', (v) => `El ${v} de los que reciben respuesta queda preseleccionado`),
    step('Aceptaron una oferta', 'accepted', 'shortlisted', () => `De ${n(p.shortlisted)} personas preseleccionadas, ${p.accepted === 0 ? 'ninguna aceptó' : p.accepted === 1 ? '1 aceptó' : `${n(p.accepted)} aceptaron`} una oferta en Hockia`),
  ]
  // The title is the step where most people stay behind, among those with enough people to say it.
  const worst = steps.filter((x) => x.from >= MIN_CASES).sort((x, y) => x.ratio - y.ratio)[0]
  return {
    title: worst?.title ?? 'Todavía son muy pocas personas para medir',
    few: !worst,
    unknown: p.shortlisted >= 10 && p.accepted * 10 < p.shortlisted ? 'si los clubes arreglan con las personas preseleccionadas por fuera de Hockia.' : null,
    rows: steps.map((x) => x.row),
  }
}

// ── Who has people waiting ──────────────────────────────────────────────────

/** Red: the oldest expires in 3 days or less. Yellow: it has waited 4 days or more. */
export function waitingTone(row: Pick<WaitingRow, 'oldest_at' | 'expires_at'>, readAt: string): Verdict {
  const now = Date.parse(readAt)
  if (row.expires_at && Date.parse(row.expires_at) - now <= 3 * DAY) return 'red'
  return waitedDays(row, readAt) >= 4 ? 'yellow' : 'green'
}

export const waitedDays = (row: Pick<WaitingRow, 'oldest_at'>, readAt: string) => Math.max(0, Math.floor((Date.parse(readAt) - Date.parse(row.oldest_at)) / DAY))
export const daysText = (days: number) => (days === 0 ? 'Hoy' : days === 1 ? '1 día' : `${n(days)} días`)

export function lastVisit(date: string | null, today: string): string {
  if (!date) return 'Sin visitas'
  const days = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / DAY)
  return days <= 0 ? 'Hoy' : days === 1 ? 'Ayer' : days <= 60 ? `Hace ${n(days)} días` : `El ${dayAndMonth(date)}`
}

/** How many rows show before "Ver los n": the group Hoy names, or the first eight. */
export function waitingCard(w: NonNullable<OpportunitiesData['waiting']>, top: NonNullable<TodayData['answers']>['top_publishers'] | undefined, readAt: string): { title: string; first: WaitingRow[]; rest: number; todo: string | null; detail: string | null } {
  const first = w.rows.slice(0, top?.publishers ?? 8)
  const red = first.filter((row) => waitingTone(row, readAt) === 'red').length
  const silent = first.every((row) => !row.push)
  const sentences = [
    red > 0 ? `escribirles primero ${red === first.length && red > 1 ? 'a todos: están en rojo' : red === 1 ? 'al que está en rojo' : `a los ${n(red)} en rojo`}.` : null,
    silent && first.length > 0 ? (first.length === 1 ? 'No tiene activadas las notificaciones.' : `Ninguno de los ${n(first.length)} tiene activadas las notificaciones.`) : null,
  ].filter((s): s is string => s != null)
  // The sentence follows "Qué hacer:": without anyone in red there is nothing to do first.
  const todo = red > 0 ? sentences.join(' ').replace(/^escribirles primero al/, 'escribirle primero al') : null
  const who = top && (top.publishers === 1 ? '1 club o entrenador junta' : `${n(top.publishers)} clubes y entrenadores juntan`)
  const enough = w.total >= MIN_CASES
  return {
    title: w.total === 0
      ? 'Nadie espera una respuesta'
      : top
        ? enough ? `${who} el ${percent(top.waiting, w.total)} de las postulaciones en espera` : `${who} ${n(top.waiting)} de las ${n(w.total)} postulaciones en espera`
        : `Hay ${some(w.total, 'postulación en espera', 'postulaciones en espera')}`,
    detail: top && enough ? `${n(top.waiting)} de ${n(w.total)}.` : null,
    first,
    rest: w.rows.length - first.length,
    todo,
  }
}

// ── What is missing ─────────────────────────────────────────────────────────

const GROUPS: Record<SupplyGroup, { row: string; subject: string; missing: string; roles: string }> = {
  men: { row: 'Jugadores de campo', subject: 'Los jugadores de campo', missing: 'jugadores', roles: 'para jugadores de campo' },
  women: { row: 'Jugadoras de campo', subject: 'Las jugadoras de campo', missing: 'jugadoras', roles: 'para jugadoras de campo' },
  goalkeepers: { row: 'Arqueros y arqueras', subject: 'Los arqueros y arqueras', missing: 'arqueros y arqueras', roles: 'para el arco' },
  mixed: { row: 'Equipos mixtos', subject: 'Los equipos mixtos', missing: 'personas para equipos mixtos', roles: 'para equipos mixtos' },
}

export interface SupplyRow { label: string; roles: number; applications: number; each: number; tone: Verdict | null }

/** Applications per open opportunity, each group against the average of all. Fewer than 2 open: no verdict. */
export function supplyCard(s: NonNullable<OpportunitiesData['supply']>): { title: string; chip: string | null; average: number | null; rows: SupplyRow[]; todo: string | null } {
  const average = s.roles > 0 ? Math.round(s.applications / s.roles) : null
  const groups = (Object.keys(GROUPS) as SupplyGroup[]).flatMap((key) => s.groups.filter((g) => g.group === key && g.roles > 0)).map((g) => {
    const each = Math.round(g.applications / g.roles)
    return { ...g, each, tone: g.roles < 2 ? null : verdict(each, average) }
  })
  // Mixed teams are not a kind of player to look for: they show, but are never what is missing.
  const short = groups.filter((g) => g.tone === 'red' && g.group !== 'mixed').sort((a, b) => b.roles - a.roles)
  const top = short[0]
  return {
    title: average == null
      ? 'No hay oportunidades abiertas para jugadores'
      : !top ? 'Ningún grupo está muy por debajo del promedio'
        : s.roles >= MIN_CASES && s.applications >= MIN_CASES
          ? `${GROUPS[top.group].subject} tienen el ${percent(top.roles, s.roles)} de las oportunidades y reciben el ${percent(top.applications, s.applications)} de las postulaciones`
          : `Faltan ${GROUPS[top.group].missing}`,
    chip: top ? `Faltan ${GROUPS[top.group].missing}` : null,
    average,
    rows: groups.map((g) => ({ label: GROUPS[g.group].row, roles: g.roles, applications: g.applications, each: g.each, tone: g.tone })),
    todo: short.length === 0 ? null : `buscar ${list(short.map((g) => GROUPS[g.group].missing))}. Hay ${list(short.map((g, i) => `${i === 0 ? some(g.roles, 'oportunidad', 'oportunidades') : n(g.roles)} ${GROUPS[g.group].roles}`))}.`,
  }
}

/** "a, b y c". A last name that already has its "y" takes a comma: "jugadoras, arqueros y arqueras". */
function list(words: string[]): string {
  const last = words[words.length - 1]
  return words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')}${last.includes(' y ') ? ',' : ' y'} ${last}`
}

// ── Answers in 14 days ──────────────────────────────────────────────────────

/** Hoy's number, with the month before and the two groups behind it. No colour on the groups: they explain, they have no goal. */
export function answersSection(a: NonNullable<TodayData['answers']>, before: OpportunitiesData['answers_before'], p: OpportunitiesData['push']): { title: string; detail: string | null; rows: { label: string; text: string }[]; caution: string | null } {
  const rate = per100(a.answered, a.sent)
  const said = (part: number, whole: number) => (whole < MIN_CASES ? `${n(part)} de ${n(whole)}` : percent(part, whole) ?? '')
  return {
    title: a.sent === 0
      ? 'Todavía no hay postulaciones para medir'
      : rate == null ? `Los clubes respondieron ${n(a.answered)} de ${n(a.sent)} postulaciones` : `Los clubes responden el ${percent(a.answered, a.sent)} de las postulaciones`,
    detail: a.sent === 0 ? null : [rate == null ? null : `${n(a.answered)} de ${n(a.sent)}.`, before && before.sent > 0 ? `El mes anterior: ${said(before.answered, before.sent)}.` : null].filter(Boolean).join(' ') || null,
    rows: p ? [
      { label: 'Con notificaciones activadas', text: said(p.on.answered, p.on.sent) },
      { label: 'Sin notificaciones', text: said(p.off.answered, p.off.sent) },
    ] : [],
    caution: p && p.on.publishers > 0 && p.off.publishers > 0 && (p.on.publishers < MIN_CASES || p.off.publishers < MIN_CASES)
      ? `${p.on.publishers === 1 ? 'es 1 club o entrenador' : `son ${n(p.on.publishers)} clubes y entrenadores`} contra ${n(p.off.publishers)}. Es una pista, no una prueba.` : null,
  }
}

// ── The "i" of each card ────────────────────────────────────────────────────

export const OPPORTUNITY_EXPLAIN = {
  path: {
    title: 'El camino de una persona',
    parts: [
      ['Qué mide', 'Cuántas personas miraron una oportunidad en los últimos 30 días y hasta dónde llegaron.'],
      ['Cómo se calcula', 'Cada persona cuenta una sola vez. Cada porcentaje es sobre el paso anterior; el primero, sobre los jugadores y entrenadores que entraron. Desde “Se postularon”, sigue a quienes se postularon en esos 30 días. Los fichajes son el total desde el inicio, igual que en Objetivos.'],
      ['Cuándo cambia de color', '“Miraron” y “Se postularon” se comparan con los 30 días anteriores. Verde: igual o más. Amarillo: hasta un cuarto menos. Rojo: menos todavía. Los fichajes tienen su meta: 10, en 3 países o más.'],
    ],
  },
  waiting: {
    title: 'Quién tiene gente esperando',
    parts: [
      ['Qué mide', 'Postulaciones sin respuesta en oportunidades abiertas.'],
      ['Cómo se calcula', 'Una respuesta es una decisión o un mensaje del club. Las cuentas bloqueadas no aparecen en la lista, pero sus postulaciones siguen en el total.'],
      ['Cuándo cambia de color', 'Rojo: vence en 3 días o menos. Amarillo: espera hace 4 días o más.'],
    ],
  },
  supply: {
    title: 'Qué falta en Hockia',
    parts: [
      ['Qué mide', 'Cuántas postulaciones recibe cada oportunidad abierta para jugadores.'],
      ['Cómo se calcula', 'Se compara cada grupo con el promedio de todas.'],
      ['Cuándo cambia de color', 'Verde: igual o más que el promedio. Amarillo: hasta un cuarto menos. Rojo: menos todavía. Gris: hay menos de 2 oportunidades abiertas.'],
    ],
  },
  answers: {
    title: 'Respuestas en 14 días',
    parts: [
      ['Qué mide', 'De las postulaciones enviadas hace 14 a 44 días, cuántas tuvieron respuesta antes de los 14 días. Es el mismo número de Hoy y de Objetivos.'],
      ['Cómo se calcula', 'Una respuesta es una decisión o un mensaje del club. Las notificaciones son las que tiene activadas hoy cada club o entrenador.'],
      ['Qué no demuestra', 'Que las notificaciones sean la causa. Quien usa más Hockia también las activa más.'],
      ['Cuándo cambia de color', 'Verde: llega a 60%. Amarillo: desde 45%. Rojo: menos de 45%.'],
    ],
  },
} satisfies Record<string, Explanation>
