/**
 * Oportunidades, "Resumen" (new admin portal, slice C): the rules behind its
 * cards. Pure functions; every sentence shows only while it is true.
 */
import type { Explanation } from '../components/portal/PortalParts'
import { MIN_CASES, dayAndMonth, n, per100, verdict, type TodayData, type Verdict } from './portal'

export interface WaitingRow { id: string; name: string; waiting: number; oldest_at: string; expires_at: string | null; last_visit: string | null; push: boolean }
export type SupplyGroup = 'men' | 'women' | 'mixed' | 'goalkeepers'
export interface PushSide { publishers: number; sent: number; answered: number }

export interface OpportunitiesData {
  read_at: string
  today: string
  open: { roles: number; publishers: number } | null
  path: { viewed: number; applied: number; answered: number; shortlisted: number; accepted: number } | null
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

export function pathCard(p: NonNullable<OpportunitiesData['path']>): { title: string; detail: string | null; unknown: string | null; rows: { label: string; n: number }[] } {
  const silent = p.applied - p.answered
  // The club's turn is where it stops while a third or more of the people got no answer.
  const stops = p.applied >= MIN_CASES && silent * 3 >= p.applied
  // "Solo": fewer than 1 in 10 of the shortlisted.
  const few = p.accepted * 10 < p.shortlisted
  const parts = [
    silent > 0 ? `${some(silent, 'persona sigue', 'personas siguen')} sin respuesta.` : null,
    p.shortlisted > 0 ? `De ${p.shortlisted === 1 ? 'la persona preseleccionada' : `las ${n(p.shortlisted)} preseleccionadas`}, ${p.accepted === 0 ? 'ninguna aceptó' : `${few ? 'solo ' : ''}${p.accepted === 1 ? '1 aceptó' : `${n(p.accepted)} aceptaron`}`} una oferta en Hockia.` : null,
  ]
  return {
    title: p.applied === 0 ? 'Nadie se postuló en 30 días' : stops ? 'Interés hay. Todo se frena cuando le toca al club.' : `${some(p.applied, 'persona se postuló', 'personas se postularon')} en 30 días`,
    detail: parts.filter(Boolean).join(' ') || null,
    unknown: p.shortlisted >= 10 && few ? 'si los clubes arreglan con las personas preseleccionadas por fuera de Hockia.' : null,
    rows: [
      { label: 'Miraron una oportunidad', n: p.viewed },
      { label: 'Se postularon', n: p.applied },
      { label: 'Tuvieron respuesta', n: p.answered },
      { label: 'Quedaron preseleccionadas', n: p.shortlisted },
      { label: 'Aceptaron una oferta', n: p.accepted },
    ],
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
export function waitingCard(w: NonNullable<OpportunitiesData['waiting']>, top: NonNullable<TodayData['answers']>['top_publishers'] | undefined, readAt: string): { title: string; first: WaitingRow[]; rest: number; todo: string | null } {
  const first = w.rows.slice(0, top?.publishers ?? 8)
  const red = first.filter((row) => waitingTone(row, readAt) === 'red').length
  const silent = first.every((row) => !row.push)
  const sentences = [
    red > 0 ? `escribirles primero ${red === first.length && red > 1 ? 'a todos: están en rojo' : red === 1 ? 'al que está en rojo' : `a los ${n(red)} en rojo`}.` : null,
    silent && first.length > 0 ? (first.length === 1 ? 'No tiene activadas las notificaciones.' : `Ninguno de los ${n(first.length)} tiene activadas las notificaciones.`) : null,
  ].filter((s): s is string => s != null)
  // The sentence follows "Qué hacer:": without anyone in red there is nothing to do first.
  const todo = red > 0 ? sentences.join(' ').replace(/^escribirles primero al/, 'escribirle primero al') : null
  return {
    title: w.total === 0
      ? 'Nadie espera una respuesta'
      : top
        ? top.publishers === 1
          ? `1 club o entrenador junta ${n(top.waiting)} de las ${n(w.total)} postulaciones en espera`
          : `${n(top.publishers)} clubes y entrenadores juntan ${n(top.waiting)} de las ${n(w.total)} postulaciones en espera`
        : `${some(w.total, 'postulación en espera', 'postulaciones en espera')}, de ${some(w.rows.length, 'club o entrenador', 'clubes y entrenadores')}`,
    first,
    rest: w.rows.length - first.length,
    todo,
  }
}

// ── What is missing ─────────────────────────────────────────────────────────

const GROUPS: Record<SupplyGroup, { row: string; missing: string; roles: string }> = {
  men: { row: 'Jugadores de campo', missing: 'jugadores', roles: 'para jugadores de campo' },
  women: { row: 'Jugadoras de campo', missing: 'jugadoras', roles: 'para jugadoras de campo' },
  mixed: { row: 'Campo, equipos mixtos', missing: 'personas para equipos mixtos', roles: 'para equipos mixtos' },
  goalkeepers: { row: 'Arqueros y arqueras', missing: 'arqueros y arqueras', roles: 'para el arco' },
}

export interface SupplyRow { label: string; n: number; tone: Verdict | 'muted' }

/** Applications per open opportunity, each group against the average of all. Fewer than 2 open: no verdict. */
export function supplyCard(s: NonNullable<OpportunitiesData['supply']>): { title: string; average: number | null; rows: SupplyRow[]; todo: string | null } {
  const average = s.roles > 0 ? Math.round(s.applications / s.roles) : null
  const groups = s.groups.filter((g) => g.roles > 0).map((g) => {
    const each = Math.round(g.applications / g.roles)
    return { ...g, each, tone: g.roles < 2 ? null : verdict(each, average) }
  })
  // Mixed teams are not a kind of player to look for: they show, but are never what is missing.
  const short = groups.filter((g) => g.tone === 'red' && g.group !== 'mixed').sort((a, b) => a.each - b.each)
  const names = short.map((g) => GROUPS[g.group].missing)
  // "Sobre todo": the lowest gets 60% or less of what the next one gets.
  const worst = short.length > 1 && short[0].each <= short[1].each * 0.6
  return {
    title: average == null
      ? 'No hay oportunidades abiertas para jugadores'
      : names.length === 0 ? 'Todos los grupos reciben postulaciones'
        : names.length === 1 ? `Faltan ${names[0]}`
          : worst ? `Faltan ${names.slice(1).join(' y ')} y, sobre todo, ${names[0]}` : `Faltan ${[...names].reverse().join(' y ')}`,
    average,
    rows: groups.map((g) => ({ label: GROUPS[g.group].row, n: g.each, tone: g.tone ?? 'muted' })),
    todo: short.length === 0 ? null : `buscar ${[...names].reverse().join(' y ')}. Hay ${[...short].reverse().map((g, i) => `${i === 0 ? some(g.roles, 'oportunidad', 'oportunidades') : n(g.roles)} ${GROUPS[g.group].roles}`).join(' y ')}.`,
  }
}

// ── Notifications and answers ───────────────────────────────────────────────

export interface PushRow { label: string; text: string; rate: number | null; tone: Verdict | null }

export function pushCard(p: NonNullable<OpportunitiesData['push']>): { title: string; rows: PushRow[]; caution: string | null } {
  const row = (label: string, side: PushSide): PushRow => {
    const rate = per100(side.answered, side.sent)
    return { label, rate, text: rate == null ? `${n(side.answered)} de ${n(side.sent)}` : `${rate}%`, tone: rate == null ? null : verdict(rate, p.goal) }
  }
  const on = row('Con notificaciones', p.on)
  const off = row('Sin notificaciones', p.off)
  const gap = on.rate == null || off.rate == null ? null : on.rate - off.rate
  return {
    title: gap == null
      ? 'Todavía son muy pocos casos para comparar'
      : Math.abs(gap) < 5 ? 'Con o sin notificaciones, responden casi lo mismo'
        : gap > 0 ? `Los que activaron las notificaciones responden ${gap >= 25 ? 'mucho más' : 'más'}` : 'Los que activaron las notificaciones responden menos',
    rows: [on, off],
    caution: p.on.publishers < MIN_CASES || p.off.publishers < MIN_CASES
      ? `${p.on.publishers === 1 && p.off.publishers === 1 ? 'es' : 'son'} ${n(p.on.publishers)} contra ${n(p.off.publishers)} clubes y entrenadores. Es una pista, no una prueba.` : null,
  }
}

// ── The "i" of each card ────────────────────────────────────────────────────

export const OPPORTUNITY_EXPLAIN = {
  path: {
    title: 'El camino de una persona',
    parts: [
      ['Qué mide', 'Cuántas personas miraron una oportunidad en los últimos 30 días y hasta dónde llegaron.'],
      ['Cómo se calcula', 'Cada persona cuenta una sola vez. Desde “Se postularon”, sigue a quienes se postularon en esos 30 días. Los porcentajes son sobre quienes miraron una oportunidad. Los fichajes son el total desde el inicio, igual que en Objetivos.'],
      ['Cuándo cambia de color', 'Solo los fichajes tienen meta. Verde: llega a 10, en 3 países o más. Amarillo: 8 o 9, o 10 en menos países. Rojo: menos de 8.'],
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
  push: {
    title: 'Notificaciones y respuestas',
    parts: [
      ['Qué mide', 'Cuántas postulaciones responden en 14 días los clubes y entrenadores que hoy tienen las notificaciones activadas, y los que no.'],
      ['Cómo se calcula', 'Postulaciones enviadas hace 14 a 44 días, las mismas de la meta de respuestas.'],
      ['Qué no demuestra', 'Que las notificaciones sean la causa. Quien usa más Hockia también las activa más.'],
      ['Cuándo cambia de color', 'Verde: llega a 60%. Amarillo: desde 45%. Rojo: menos de 45%.'],
    ],
  },
} satisfies Record<string, Explanation>
