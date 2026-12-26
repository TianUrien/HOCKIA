/**
 * Gastos (admin-costs-spec.md, founder approved 2026-12-24): the rules and
 * sentences. This repository is public: no real amounts here or in the tests.
 */
import { dayAndMonth, monthName, n, percent, type AttentionRow, type Verdict } from './portal'
import { join } from './usageDetails'

export type Period = 'month' | 'year' | 'once' | 'free'
export type Source = 'invoice' | 'estimate' | 'public_price' | 'founder'
export interface Cost { id: string; provider: string; purpose: string; amount: number; period: Period; next_on: string | null; source: Source; note: string; /** The amount before the last change of amount, and the day it changed. */ before: { amount: number; period: Period; on: string } | null }
export type Passed = 'stops' | 'billed' | 'other'
export interface CostLimit { id: string; name: string; kind: 'usage' | 'balance'; used: number; allowance: number; passed: Passed; cycle_start: string | null; renews_on: string | null; detail: string; todo: string; reviewed_on: string }
export interface CostsData {
  today: string
  costs: Cost[]
  limits: CostLimit[]
  /** What moved since the month began. Null: no earlier month to compare with. */
  moves: { provider: string; was: number; is: number }[] | null
  emails: { limit: number; used: number; hold_pct: number; cycle_start: string; cycle_end: string } | null
  active: number | null
  confirmed_on: string | null
}

export const PERIODS: { key: Period; label: string }[] = [{ key: 'month', label: 'Por mes' }, { key: 'year', label: 'Por año' }, { key: 'once', label: 'Una vez' }, { key: 'free', label: 'Gratis' }]
export const SOURCES: { key: Source; label: string }[] = [{ key: 'invoice', label: 'Factura' }, { key: 'estimate', label: 'Estimado' }, { key: 'public_price', label: 'Precio publicado' }, { key: 'founder', label: 'Dato tuyo' }]
export const PASSED: { key: Passed; label: string }[] = [{ key: 'stops', label: 'Se frena' }, { key: 'billed', label: 'Se cobra aparte' }, { key: 'other', label: 'Otra cosa' }]
export const sourceLabel = (s: Source) => SOURCES.find((x) => x.key === s)?.label ?? ''

const cents = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
/** "12,30 USD", "90 USD". */
export const usd = (value: number) => `${Number.isInteger(value) ? n(value) : cents.format(value)} USD`
/** Rounded, for bars and totals. */
export const aboutUsd = (value: number) => (value > 0 && value < 0.5 ? 'Menos de 1 USD' : `${n(Math.round(value))} USD`)

/** "Último cambio: el 3 de enero. Antes eran 30 USD por mes." */
export function changeNote(c: Cost): string | undefined {
  if (!c.before) return undefined
  const every = c.before.period === 'month' ? ' por mes' : c.before.period === 'year' ? ' por año' : ', una sola vez'
  return `Último cambio: el ${dayAndMonth(c.before.on)}. ${c.before.period === 'free' ? 'Antes era gratis' : `Antes eran ${usd(c.before.amount)}${every}`}.`
}

export const monthly = (c: Pick<Cost, 'amount' | 'period'>) => (c.period === 'month' ? c.amount : c.period === 'year' ? c.amount / 12 : 0)

// ── Dates ────────────────────────────────────────────────────────────────────

const DAY = 86_400_000
const at = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).getTime()
const daysBetween = (from: string, to: string) => Math.round((at(to) - at(from)) / DAY)
const plus = (iso: string, days: number) => new Date(at(iso) + days * DAY).toISOString().slice(0, 10)

/** The next payment from today on: a date that passed moves on by whole months or years. */
export function nextCharge(c: Pick<Cost, 'next_on' | 'period'>, today: string): string | null {
  if (!c.next_on || (c.period !== 'month' && c.period !== 'year')) return null
  const [y, m, d] = c.next_on.split('-').map(Number)
  const step = c.period === 'month' ? 1 : 12
  for (let i = 0; ; i += step) {
    // The 31st falls on the last day of a shorter month.
    const last = new Date(Date.UTC(y, m + i, 0)).getUTCDate()
    const date = new Date(Date.UTC(y, m - 1 + i, Math.min(d, last))).toISOString().slice(0, 10)
    if (date >= today) return date
  }
}
export function nextText(c: Pick<Cost, 'next_on' | 'period'>, today: string): string {
  const next = nextCharge(c, today)
  return next == null ? (c.period === 'month' ? 'Cada mes' : 'Sin fecha') : next === today ? 'Hoy' : dayAndMonth(next)
}

// ── Por mes ──────────────────────────────────────────────────────────────────

export interface MonthCard { total: number; year: string; title: string | null; moved: string | null; bars: { label: string; n: number; text: string }[]; perMember: string | null }

export function monthCard(d: CostsData): MonthCard {
  const paid = d.costs.map((c) => ({ label: c.provider, n: monthly(c) })).filter((c) => c.n > 0).sort((a, b) => b.n - a.n)
  const total = paid.reduce((sum, c) => sum + c.n, 0)
  const year = total * 12
  return {
    total,
    year: `Unos ${n(year >= 1000 ? Math.round(year / 100) * 100 : Math.round(year))} USD por año`,
    title: conclusion(paid, total),
    moved: movedLine(d.moves, total),
    bars: paid.map((c) => ({ ...c, text: aboutUsd(c.n) })),
    perMember: d.active && total > 0 ? `Son ${perMember(total / d.active)} por mes por cada miembro que entró en los últimos 30 días (${n(d.active)}).` : null,
  }
}

const perMember = (value: number) => {
  const c = Math.round(value * 100)
  return value >= 1 ? usd(c / 100) : c < 1 ? 'menos de 1 centavo de dólar' : c === 1 ? '1 centavo de dólar' : `${c} centavos de dólar`
}

/** Names the providers that add up to half or more. */
function conclusion(paid: { label: string; n: number }[], total: number): string | null {
  if (paid.length === 0) return null
  if (paid.length === 1) return `Todo lo que pagas es ${paid[0].label}`
  let sum = 0
  const top: string[] = []
  for (const c of paid) { top.push(c.label); sum += c.n; if (sum * 2 >= total) break }
  if (top.length === paid.length) return `Son ${paid.length} pagos parecidos`
  const share = percent(sum, total)
  return top.length === 1 ? `${top[0]} es el ${share} de lo que pagas` : top.length <= 3 ? `${join(top)} son el ${share} de lo que pagas` : `Los ${top.length} pagos más grandes son el ${share} del total`
}

/** Only when the month moved 5 USD or more. */
function movedLine(moves: CostsData['moves'], total: number): string | null {
  const delta = (moves ?? []).reduce((sum, m) => sum + m.is - m.was, 0)
  if (Math.abs(delta) < 5) return null
  const why = (moves ?? []).filter((m) => (m.is - m.was) * delta > 0).sort((a, b) => Math.abs(b.is - b.was) - Math.abs(a.is - a.was)).map((m) => m.provider)
  const names = why.length > 3 ? [...why.slice(0, 2), `${why.length - 2} más`] : why
  // The difference between the two totals as printed.
  return `El mes pasado eran ${aboutUsd(total - delta)}. ${delta > 0 ? 'Suben' : 'Bajan'} ${n(Math.abs(Math.round(total) - Math.round(total - delta)))}: ${join(names)}.`
}

// ── Límites de cada plan ─────────────────────────────────────────────────────

/** Typed numbers older than this are never green. */
export const STALE_DAYS = 7
/** After this, any typed limit has to be read again. */
const REVIEW_DAYS = 30
export interface LimitRow { key: string; /** Null: read by Hockia itself, nothing to type. */ limit: CostLimit | null; name: string; /** Null: not looked at lately. */ tone: Verdict | null; chip: string; /** 0 to 1. */ fill: number; detail: string; todo: string }

const RANK = { red: 0, yellow: 1, none: 2, green: 3 }

export function limitRows(d: CostsData): LimitRow[] {
  const rows = d.limits.map((l) => (l.kind === 'balance' ? balanceRow(l, d.today) : usageRow(l, d.today)))
  if (d.emails) rows.push(emailRow(d.emails, d.today))
  return rows.sort((a, b) => RANK[a.tone ?? 'none'] - RANK[b.tone ?? 'none'] || b.fill - a.fill || a.name.localeCompare(b.name))
}

/** The day the limit is reached at this pace, if that is before it renews. Needs three days of use. */
export function reachedOn(used: number, allowance: number, start: string | null, renews: string | null, readOn: string): string | null {
  if (!start || !renews || used <= 0 || used >= allowance) return null
  const days = daysBetween(start, readOn)
  if (days < 3) return null
  const date = plus(start, Math.floor(allowance / (used / days)))
  return date < renews.slice(0, 10) ? date : null
}

const paceText = (date: string, renews: string) => `A este ritmo se llega cerca del ${dayAndMonth(date)}, antes de que se renueve el ${dayAndMonth(renews.slice(0, 10))}.`
const sentence = (...parts: (string | null)[]) => parts.filter(Boolean).join(' ')

/** It started again since it was read: what is written is from the period before. */
const renewed = (l: CostLimit, today: string) => l.kind === 'usage' && l.renews_on != null && l.renews_on <= today && l.reviewed_on < l.renews_on

/** A typed row: when it was read, and never green when that is old. */
function dated(l: CostLimit, today: string, row: Omit<LimitRow, 'key' | 'limit' | 'name' | 'todo'>): LimitRow {
  if (renewed(l, today)) return { ...row, key: l.id, limit: l, name: l.name, todo: '', tone: null, detail: `Se renovó el ${dayAndMonth(l.renews_on as string)}. Falta revisarlo.` }
  const old = daysBetween(l.reviewed_on, today) > STALE_DAYS
  return {
    ...row, key: l.id, limit: l, name: l.name, todo: l.todo, tone: old && row.tone === 'green' ? null : row.tone,
    detail: sentence(row.detail, old ? `Sin revisar desde el ${dayAndMonth(l.reviewed_on)}.` : `Revisado el ${dayAndMonth(l.reviewed_on)}.`),
  }
}

function usageRow(l: CostLimit, today: string): LimitRow {
  const share = l.used / l.allowance
  const reached = reachedOn(l.used, l.allowance, l.cycle_start, l.renews_on, l.reviewed_on)
  return dated(l, today, {
    tone: share >= 0.9 && l.passed === 'stops' ? 'red' : share >= 0.75 || reached ? 'yellow' : 'green',
    chip: l.used > l.allowance ? `${n(l.used)}, el plan incluye ${n(l.allowance)}` : `${n(l.used)} de ${n(l.allowance)}`,
    fill: Math.min(1, share),
    detail: sentence(l.detail || (l.passed === 'stops' ? 'Si se pasa, el servicio se frena.' : l.passed === 'billed' ? 'Si se pasa, lo que sobra se cobra aparte.' : null), reached && paceText(reached, l.renews_on as string)),
  })
}

/** What is left, against what 30 days cost. Three months fill the bar. */
function balanceRow(l: CostLimit, today: string): LimitRow {
  const days = l.used > 0 ? Math.floor((l.allowance / l.used) * 30) : null
  const urgent = l.allowance === 0 || (days != null && days < 15)
  return dated(l, today, {
    tone: urgent ? (l.passed === 'stops' ? 'red' : 'yellow') : days != null && days < 45 ? 'yellow' : 'green',
    chip: usd(l.allowance),
    fill: l.allowance === 0 ? 0 : days == null ? 1 : Math.min(1, days / 90),
    detail: sentence(
      l.allowance === 0 || days == null ? null : `En 30 días se usaron ${usd(l.used)}: alcanza para ${days >= 60 ? `${days % 30 < 5 ? 'unos' : 'más de'} ${Math.floor(days / 30)} meses` : days === 1 ? '1 día' : `unos ${days} días`}.`,
      l.detail || (l.passed === 'stops' ? 'Sin saldo, el servicio se frena.' : null),
    ),
  })
}

function emailRow(e: NonNullable<CostsData['emails']>, today: string): LimitRow {
  const share = e.used / e.limit
  const reached = reachedOn(e.used, e.limit, e.cycle_start, e.cycle_end, today)
  return {
    key: 'emails', limit: null, name: 'Emails enviados', todo: '',
    // From the hold level on, part of the emails really stop.
    tone: share * 100 >= Math.min(90, e.hold_pct) ? 'red' : share >= 0.75 || reached ? 'yellow' : 'green',
    chip: `${n(e.used)} de ${n(e.limit)}`,
    fill: Math.min(1, share),
    detail: sentence(`Desde el ${dayAndMonth(e.cycle_start.slice(0, 10))}.`, reached && paceText(reached, e.cycle_end),
      `Al llegar al ${n(e.hold_pct)}% Hockia frena los avisos masivos, para que sigan saliendo los emails de ingreso.`),
  }
}

// ── Hoy ──────────────────────────────────────────────────────────────────────

/** The amounts have to be looked at once a month, from the 2nd. */
export const needsConfirming = (d: CostsData) => d.costs.length > 0 && Number(d.today.slice(8, 10)) >= 2 && (d.confirmed_on ?? '').slice(0, 7) !== d.today.slice(0, 7)

/** Typed limits that have to be read again: one that needed care a week ago, any after a month, and one that renewed. */
export const toReview = (d: CostsData) => d.limits.filter((l) => {
  const days = daysBetween(l.reviewed_on, d.today)
  if (renewed(l, d.today) || days > REVIEW_DAYS) return true
  const { tone } = l.kind === 'balance' ? balanceRow(l, d.today) : usageRow(l, d.today)
  return days > STALE_DAYS && (tone === 'yellow' || tone === 'red')
}).length

/** What Gastos adds to "Necesita tu atención". */
export function costAttention(d: CostsData): AttentionRow[] {
  const to = '/admin/costs'
  const rows: AttentionRow[] = limitRows(d).filter((l) => l.tone === 'red').map((l) => ({ key: `limit-${l.key}`, tone: 'red', title: `${l.name}: ${l.chip}`, detail: l.detail, action: 'Ver gastos', to }))
  for (const c of d.costs) {
    const next = c.period === 'year' ? nextCharge(c, d.today) : null
    if (next && daysBetween(d.today, next) <= 30) rows.push({ key: `year-${c.id}`, tone: 'yellow', title: `${c.provider} se renueva ${next === d.today ? 'hoy' : `el ${dayAndMonth(next)}`}`, detail: `Son ${usd(c.amount)} por un año.`, action: 'Ver gastos', to })
  }
  const review = toReview(d)
  if (review > 0) rows.push({ key: 'review-limits', tone: 'yellow', title: review === 1 ? 'Falta revisar 1 límite' : `Falta revisar ${n(review)} límites`, detail: 'Los números de cada plan se anotan a mano.', action: 'Revisar', to })
  if (needsConfirming(d)) rows.push({ key: 'confirm-costs', tone: 'yellow', title: `Falta confirmar los gastos de ${monthName(d.today)}`, detail: 'Mira si los importes siguen siendo los mismos.', action: 'Revisar', to })
  return rows
}

// ── Editar ───────────────────────────────────────────────────────────────────

/** "12,30", "12.30", "1.200" or "1.200,50". Null when it is not an amount. */
export function readNumber(text: string): number | null {
  const t = text.trim()
  const plain = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t
  return /^\d+(\.\d{1,2})?$/.test(plain) ? Number(plain) : null
}
export const writeNumber = (value: number) => (Number.isInteger(value) ? n(value) : cents.format(value))

export const PRIVATE_NUMBER = 'No guardes números de tarjeta, de factura o de cuenta, ni claves. Si es una cantidad, escríbela con puntos: 1.000.000.'
/** A card, an invoice, an account or a key. The server refuses the same. */
export const hasPrivateNumber = (text: string) => /\d{6,}/.test(text) || /\d{12,}/.test(text.replace(/[ .-]/g, '')) || /(?=\S*\d)[A-Za-z0-9_-]{20,}/.test(text)

export const COSTS_EXPLAIN = {
  month: { title: 'Por mes', parts: [
    ['Qué mide', 'Lo que cuesta tener Hockia funcionando un mes, en dólares.'],
    ['Cómo se calcula', 'Suma los pagos por mes. Los pagos por año se dividen por 12. Los de una sola vez no entran.'],
    ['Con qué se compara', 'Con el total del mes pasado, cuando cambió 5 dólares o más.'],
  ] as [string, string][] },
}
