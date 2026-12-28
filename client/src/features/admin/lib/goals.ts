/**
 * Objetivos (new admin portal, slice B): the rules behind its cards. Pure
 * functions. The headline of three goals is read from Hoy's answer
 * (TodayData), so both pages show the same number.
 */
import { MIN_CASES, dayAndMonth, monthName, n, per100, verdict, type TodayData, type Verdict } from './portal'
import type { MonthBar } from '../components/portal/PortalParts'

export interface MonthRate { month: string; cases: number; hits: number; complete: boolean }

export interface GoalsData {
  today: string
  path: { applications: number; shortlisted: number; offers_accepted: number; signed: number; countries: number } | null
  answers: MonthRate[] | null
  return: MonthRate[] | null
  publishers: { goal: number; twice: number; once: number; months: { month: string; n: number }[] } | null
}

/** Signings also need this many countries. */
export const GOAL_COUNTRIES = 3

export interface Goal {
  /** "41", or null when it cannot be said as a rate. */
  value: number | null
  /** What goes after the number: "confirmados". */
  unit: string
  /** The number and its goal are percentages. */
  percent?: boolean
  verdict: Verdict | null
  /** "Faltan 19", "Meta alcanzada", "Falta 1 país". */
  left: string | null
  goal: number
}

function left(value: number, goal: number, points = false): string {
  const missing = goal - value
  if (missing <= 0) return 'Meta alcanzada'
  return missing === 1 ? `Falta 1${points ? ' punto' : ''}` : `Faltan ${n(missing)}${points ? ' puntos' : ''}`
}

export function signingsGoal(s: NonNullable<TodayData['signings']>, countries: number | null): Goal {
  const enough = s.confirmed >= s.goal
  const wide = countries != null && countries >= GOAL_COUNTRIES
  const more = GOAL_COUNTRIES - (countries ?? 0)
  return {
    value: s.confirmed,
    unit: s.confirmed === 1 ? 'confirmado' : 'confirmados',
    goal: s.goal,
    // Ten in fewer than three countries is close, not reached. Countries not read: no verdict.
    verdict: enough && !wide ? (countries == null ? null : 'yellow') : verdict(s.confirmed, s.goal),
    left: enough && !wide ? (countries == null ? null : more === 1 ? 'Falta 1 país' : `Faltan ${more} países`) : left(s.confirmed, s.goal),
  }
}

function rateGoal(hits: number, cases: number, goal: number): Goal {
  const rate = per100(hits, cases)
  return {
    value: rate,
    unit: `${n(hits)} de ${n(cases)}`,
    percent: true,
    goal,
    verdict: rate == null ? null : verdict(rate, goal),
    left: rate == null ? null : left(rate, goal, true),
  }
}

export const answersGoal = (a: NonNullable<TodayData['answers']>): Goal => rateGoal(a.answered, a.sent, a.goal)

export function returnGoal(r: NonNullable<TodayData['return']>): Goal {
  return r.month == null || r.measurable == null || r.returned == null
    ? { value: null, unit: 'Todavía no se puede medir', goal: r.goal, percent: true, verdict: null, left: null }
    : rateGoal(r.returned, r.measurable, r.goal)
}

export function publishersGoal(p: NonNullable<GoalsData['publishers']>): Goal {
  return { value: p.twice, unit: 'en dos meses o más', goal: p.goal, verdict: verdict(p.twice, p.goal), left: left(p.twice, p.goal) }
}

function monthBefore(month: string): string {
  const d = new Date(`${month}T00:00:00Z`)
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)).toISOString().slice(0, 10)
}

/**
 * The months a rate chart draws: from the latest with 30 cases or more, back
 * to back, four at most. It stops at the first month with fewer, so the
 * chart never skips a month without saying so.
 */
export function rateBars(rows: MonthRate[], goal: number): MonthBar[] {
  const byMonth = new Map(rows.map((row) => [row.month, row]))
  let month = rows.filter((row) => row.cases >= MIN_CASES).map((row) => row.month).sort().at(-1)
  const bars: MonthBar[] = []
  while (month && bars.length < 4) {
    const row = byMonth.get(month)
    const rate = row ? per100(row.hits, row.cases) : null
    if (!row || rate == null) break
    bars.unshift({ month, value: rate, tone: verdict(rate, goal), complete: row.complete, detail: `${n(row.hits)} de ${n(row.cases)}` })
    month = monthBefore(month)
  }
  return bars
}

const capital = (text: string) => text[0].toUpperCase() + text.slice(1)

function openMonths(bars: MonthBar[]): string[] {
  const names = bars.filter((b) => !b.complete).map((b) => capital(monthName(b.month)))
  return names.length ? [`* ${names.join(' y ')} no ${names.length === 1 ? 'está completo' : 'están completos'}.`] : []
}

export const answersNote = (bars: MonthBar[]): string | null => openMonths(bars).join(' ') || null

export function returnNote(bars: MonthBar[], r: TodayData['return']): string | null {
  const parts = openMonths(bars)
  if (r?.pending_month && r.pending_from && !bars.some((b) => b.month === r.pending_month)) {
    parts.push(`${capital(monthName(r.pending_month))} se podrá medir desde el ${dayAndMonth(r.pending_from)}.`)
  }
  return parts.join(' ') || null
}

export function publishersBars(p: NonNullable<GoalsData['publishers']>, today: string): MonthBar[] {
  return p.months.map((m) => ({ month: m.month, value: m.n, tone: null, complete: m.month.slice(0, 7) !== today.slice(0, 7) }))
}

export function publishersNote(p: NonNullable<GoalsData['publishers']>): string {
  const missing = p.goal - p.twice
  // True only while enough of them have published in a single month.
  if (missing <= 0 || p.once < missing) return '* Hasta hoy.'
  return `* Hasta hoy. Hay ${n(p.once)} que publicaron en un solo mes: si ${missing === 1 ? '1 vuelve' : `${n(missing)} vuelven`}, llegamos a la meta.`
}

export function signingsNote(waiting: number): string | null {
  return waiting === 0 ? null : waiting === 1
    ? 'Hay 1 oferta aceptada que puede convertirse en fichaje.'
    : `Hay ${n(waiting)} ofertas aceptadas que pueden convertirse en fichajes.`
}

/** "Antes del 31 de marzo. 1 está cerca, 3 están lejos y 2 no empezaron." */
export function goalsSummary(verdicts: (Verdict | null)[], notStarted: number): string {
  const count = (v: Verdict | null) => verdicts.filter((x) => x === v).length
  const say = (k: number, one: string, many: string) => (k === 0 ? null : `${n(k)} ${k === 1 ? one : many}`)
  const parts = [
    say(count('green'), 'está cumplido', 'están cumplidos'),
    say(count('yellow'), 'está cerca', 'están cerca'),
    say(count('red'), 'está lejos', 'están lejos'),
    say(count(null), 'no se puede medir', 'no se pueden medir'),
    say(notStarted, 'no empezó', 'no empezaron'),
  ].filter((x): x is string => x != null)
  const last = parts.pop()
  return `Antes del 31 de marzo. ${parts.length ? `${parts.join(', ')} y ` : ''}${last}.`
}
