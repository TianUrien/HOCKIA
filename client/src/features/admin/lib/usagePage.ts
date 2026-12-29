/**
 * Uso (new admin portal, slice C; percentages approved by the founder
 * 2026-12-26): the rules behind its cards. Pure functions. A title is chosen
 * by rule and shows only while it is true.
 */
import type { Explanation } from '../components/portal/PortalParts'
import { MIN_CASES, compare, dayAndMonth, monthName, n, per100, percent, verdict, type Compared, type TodayData, type Verdict } from './portal'

export type Doing = 'opportunities' | 'profiles' | 'ai' | 'applied' | 'messages' | 'friends' | 'posts'
/** `ai` is null while it was not recorded for the whole month. */
export type DoingCounts = { opened: number } & Record<Exclude<Doing, 'ai'>, number> & { ai: number | null }
export interface PushPlatform { members: number; on: number }

export interface UsageData {
  read_at: string
  today: string
  return: { day: number; base: number; back: number; base_before: number; back_before: number }[] | null
  weeks: { starts: string; members: number; opened: number }[] | null
  chats: { started: number; answered: number; started_before: number; answered_before: number } | null
  doing: DoingCounts | null
  doing_before: DoingCounts | null
  push: { ios: PushPlatform; android: PushPlatform; before: null } | null
  ai: { since: string; searches: number; nothing: number; people: number; before: { searches: number; nothing: number; people: number } | null } | null
  deleted: { since: string; total: number; same_day: number; reasons: { reason: string; n: number }[]; before: { total: number; same_day: number } | null } | null
}

const said = (part: number, whole: number) => `${n(part)} de ${n(whole)}`
export const openedLine = (d: DoingCounts | null) => d ? `Últimos 30 días. ${d.opened === 1 ? '1 miembro entró' : `${n(d.opened)} miembros entraron`} al menos una vez.` : 'Últimos 30 días.'

// ── Return ──────────────────────────────────────────────────────────────────

export interface ReturnGroup { label: string; share: Compared; before: number | null; now: number | null; tone: Verdict | null; saidBefore: string; saidNow: string }

/** People who joined in the last six months against the six before. The verdict is day 30. */
export function returnSection(rows: NonNullable<UsageData['return']>, pending: TodayData['return']): { title: string; verdict: Verdict | null; few: boolean; groups: ReturnGroup[]; good: string | null; caution: string | null } {
  const groups = rows.map((r): ReturnGroup => {
    const now = per100(r.back, r.base); const before = per100(r.back_before, r.base_before)
    return {
      label: `${r.day} días`, share: compare(r.back, r.base, { part: r.back_before, whole: r.base_before }), now, before, tone: verdict(now, before),
      saidNow: `últimos 6 meses, ${now == null ? said(r.back, r.base) : `${now}%`}`, saidBefore: `6 meses anteriores, ${before == null ? said(r.back_before, r.base_before) : `${before}%`}`,
    }
  })
  const at = (day: number) => groups[rows.findIndex((r) => r.day === day)]
  const month = at(30); const last = at(90)
  // Most members joined in a month that has not had time to come back.
  const matters = pending?.pending_month != null && pending.pending_joined != null && pending.pending_joined * 2 > pending.members
  const complete = matters ? new Date(`${pending.pending_month}T00:00:00Z`) : null
  // Its last day of joining, plus the week that starts 30 days later, plus one.
  complete?.setUTCMonth(complete.getUTCMonth() + 1, 37)
  return {
    title: month?.now == null
      ? 'Todavía son muy pocos para medir cuántos vuelven'
      : `Al mes vuelve el ${month.now}% de las personas nuevas${month.before == null ? '' : `. Antes, el ${month.before}%`}`,
    verdict: month?.tone ?? null, few: month?.now == null,
    groups,
    good: month?.now != null && last?.now != null && month.now > 0 && last.now >= month.now * 0.85 ? `después del primer mes casi no baja. A los 90 días todavía vuelve el ${last.now}%.` : null,
    caution: complete ? `los que entraron en ${monthName(pending?.pending_month as string)} todavía casi no cuentan aquí. Su primer mes se verá completo desde el ${dayAndMonth(complete.toISOString().slice(0, 10))}.` : null,
  }
}

// ── Each week ───────────────────────────────────────────────────────────────

export function weeksSection(weeks: NonNullable<UsageData['weeks']>): { title: string; verdict: Verdict | null; few: boolean; average: number | null; rates: (number | null)[] } {
  const rates = weeks.map((w) => per100(w.opened, w.members))
  const last = weeks[weeks.length - 1]
  const now = rates[rates.length - 1] ?? null
  const four = rates.slice(-5, -1)
  const known = four.filter((r): r is number => r != null)
  const average = known.length === 4 ? Math.round(known.reduce((sum, r) => sum + r, 0) / 4) : null
  return {
    title: now == null ? `En 7 días ${last ? `entraron ${said(last.opened, last.members)} miembros que ya estaban` : 'todavía no se puede medir'}` : `En 7 días entró el ${now}% de los miembros que ya estaban`,
    verdict: verdict(now, average), few: now == null, average, rates,
  }
}

// ── Messages ────────────────────────────────────────────────────────────────

export function chatsSection(c: NonNullable<UsageData['chats']>): { title: string; verdict: Verdict | null; few: boolean; rows: { label: string; part: number; whole: number; rate: number | null; tone: Verdict | null }[]; caution: string | null } {
  const now = per100(c.answered, c.started); const before = per100(c.answered_before, c.started_before)
  const tone = verdict(now, before)
  return {
    title: c.started === 0 ? 'No hubo chats nuevos para medir' : now == null ? `${said(c.answered, c.started)} chats nuevos recibieron respuesta en 3 días` : `El ${percent(c.answered, c.started)} de los chats nuevos recibe respuesta en 3 días`,
    verdict: tone, few: now == null,
    rows: [
      { label: 'Mes anterior', part: c.answered_before, whole: c.started_before, rate: before, tone: null },
      { label: 'Últimos 30 días', part: c.answered, whole: c.started, rate: now, tone },
    ],
    caution: now != null && now < 100 ? `el ${100 - now}% no la recibió en ese tiempo.` : null,
  }
}

// ── What they do ────────────────────────────────────────────────────────────

const DOING: { key: Doing; label: string; did: string; less: string }[] = [
  { key: 'opportunities', label: 'Miraron una oportunidad', did: 'miró una oportunidad', less: 'Miran menos oportunidades' },
  { key: 'profiles', label: 'Miraron perfiles', did: 'miró un perfil', less: 'Miran menos perfiles' },
  { key: 'ai', label: 'Abrieron Hockia AI', did: 'abrió Hockia AI', less: 'Abren menos Hockia AI' },
  { key: 'applied', label: 'Se postularon', did: 'se postuló', less: 'Se postulan menos' },
  { key: 'messages', label: 'Mandaron un mensaje', did: 'mandó un mensaje', less: 'Escriben menos' },
  { key: 'friends', label: 'Pidieron una amistad', did: 'pidió una amistad', less: 'Piden menos amistades' },
  { key: 'posts', label: 'Publicaron en Inicio', did: 'publicó en Inicio', less: 'Publican menos' },
]

export interface DoingRow { label: string; n: number; share: Compared; noBefore?: string }

/** One base for every row: members who opened Hockia. Colour against the month before; what is new has none. */
export function doingSection(d: DoingCounts, before: DoingCounts | null): { title: string; rows: DoingRow[] } {
  const rows = DOING.map((what) => {
    const count = d[what.key] ?? 0
    const then = before?.[what.key]
    const share = compare(count, d.opened, before && then != null ? { part: then, whole: before.opened } : null)
    return { ...what, count, share, ratio: then && before ? (count / d.opened) / (then / before.opened) : 1, isNew: before != null && then == null }
  })
  const worst = rows.filter((r) => r.share.tone === 'red' || r.share.tone === 'yellow').sort((a, b) => a.ratio - b.ratio)[0]
  const share = (key: Doing) => rows.find((r) => r.key === key)?.share.text
  return {
    title: d.opened < MIN_CASES
      ? 'Todavía son muy pocos para medir'
      : worst ? `${worst.less}: el ${worst.share.text} ${worst.did}. El mes anterior, el ${worst.share.before}`
        : `El ${share('opportunities')} mira oportunidades y el ${share('messages')} manda un mensaje`,
    rows: rows.sort((a, b) => b.count - a.count).map((r) => ({ label: r.label, n: r.count, share: r.share, noBefore: r.isNew ? 'Es nueva' : undefined })),
  }
}

// ── Phone notifications ─────────────────────────────────────────────────────

export interface PushLine { name: 'iPhone' | 'Android'; part: number; whole: number; rate: number | null; tone: Verdict | null }

/** Each platform against all of Hockia: a device that turns them off is deleted, so there is no month before. */
export function pushSection(p: NonNullable<UsageData['push']>): { title: string; all: number | null; chip: { tone: Verdict; say: string; brief: string } | null; rows: PushLine[]; todo: string | null } {
  const all = per100(p.ios.on + p.android.on, p.ios.members + p.android.members)
  const line = (name: PushLine['name'], x: PushPlatform): PushLine => {
    const rate = per100(x.on, x.members)
    return { name, part: x.on, whole: x.members, rate, tone: verdict(rate, all) }
  }
  const rows = [line('iPhone', p.ios), line('Android', p.android)]
  const measured = rows.filter((r) => r.rate != null).sort((a, b) => (a.rate as number) - (b.rate as number))
  const low = measured[0]
  return {
    title: measured.length === 2
      ? `En ${low.name} las tiene activadas el ${low.rate}%. En ${measured[1].name}, el ${measured[1].rate}%`
      : all == null ? 'Todavía son muy pocos para medir' : `El ${all}% tiene activadas las notificaciones`,
    // With one phone measured the title already says it.
    all: measured.length === 2 ? all : null,
    chip: low?.tone === 'red' ? { tone: 'red', say: `Pocas en ${low.name}`, brief: 'Pocas' } : low?.tone === 'yellow' ? { tone: 'yellow', say: `Menos en ${low.name}`, brief: 'Menos' } : null,
    rows,
    todo: low?.tone !== 'red' ? null : low.name === 'Android' ? 'mirar si sube. Desde la versión 1.32, la app de Android pide permiso para enviar notificaciones.' : 'revisar cómo pide permiso la app en iPhone.',
  }
}

// ── Hockia AI ───────────────────────────────────────────────────────────────

export function aiSection(a: NonNullable<UsageData['ai']>, opened: number | null): { title: string; verdict: Verdict | null; few: boolean; detail: string | null; news: string | null } {
  const now = per100(a.nothing, a.searches)
  const before = a.before && per100(a.before.nothing, a.before.searches)
  const share = opened != null && opened >= MIN_CASES && a.people <= opened ? percent(a.people, opened) : null
  const wrote = a.people === 0 ? 'Nadie le escribió.' : `${a.people === 1 ? 'Le escribió 1 persona' : `Le escribieron ${n(a.people)} personas`}${share ? `: el ${share} de las que la abrieron` : ''}.`
  return {
    title: a.searches === 0 ? 'No hubo búsquedas en 30 días' : now == null ? `${said(a.nothing, a.searches)} búsquedas no encontraron nada` : `El ${percent(a.nothing, a.searches)} de las búsquedas no encontró nada`,
    verdict: verdict(now, before, true), few: now == null,
    detail: [now == null ? null : `${said(a.nothing, a.searches)}.`, before == null ? null : `El mes anterior: ${before}%.`, wrote].filter(Boolean).join(' '),
    news: a.before ? null : `Es nueva: abrirla se mide desde el ${dayAndMonth(a.since)}.`,
  }
}

// ── Deleted accounts ────────────────────────────────────────────────────────

const REASONS: Record<string, string> = {
  none: 'No dio un motivo', other: 'Otro', not_found: 'No encontró lo que buscaba', privacy: 'Privacidad', mistake_or_duplicate: 'Cuenta por error',
  too_many_notifications: 'Demasiados avisos', not_enough_activity: 'Poca actividad cerca', bad_experience: 'Mala experiencia',
}

/** Percentages only from 30 accounts. */
export function deletedSection(d: NonNullable<UsageData['deleted']>): { title: string; detail: string; rows: { label: string; n: number }[] } {
  const total = d.total === 1 ? 'Se eliminó 1 cuenta' : `Se eliminaron ${n(d.total)} cuentas`
  return {
    title: d.total === 0 ? 'Nadie eliminó su cuenta' : `${total}. ${d.total >= MIN_CASES ? `El ${percent(d.same_day, d.total)}` : n(d.same_day)}, el mismo día del registro`,
    detail: d.before ? `El mes anterior: ${n(d.before.total)}.` : `Se mide desde el ${dayAndMonth(d.since)}.`,
    rows: d.reasons.map((r) => ({ label: REASONS[r.reason] ?? r.reason, n: r.n })),
  }
}

// ── The "i" of each card ────────────────────────────────────────────────────

const AGAINST_MONTH = 'Se compara con los 30 días anteriores. Verde: igual o mejor. Amarillo: hasta un cuarto menos. Rojo: menos todavía.'

export const USAGE_EXPLAIN = {
  return: { title: 'Retención', parts: [
    ['Qué mide', 'De las personas que se registraron, cuántas abrieron Hockia en la semana que empieza 7, 15, 30, 45, 60 o 90 días después.'],
    ['Cómo se calcula', 'Solo cuenta a quienes ya pasaron esa semana. No es la meta de marzo: esa mira los días 21 a 27 y un solo mes de registro, por eso el número de Hoy es otro.'],
    ['Cuándo cambia de color', 'Compara a los que se sumaron en los últimos 6 meses con los de los 6 meses anteriores. El color de la tarjeta es el de los 30 días.'],
  ] },
  weeks: { title: 'Cuántos entran cada semana', parts: [
    ['Qué mide', 'De los miembros que ya estaban, cuántos abrieron Hockia en 7 días.'],
    ['Cómo se calcula', 'No cuenta a los que se registraron esa semana.'],
    ['Cuándo cambia de color', 'Se compara con el promedio de las 4 semanas anteriores.'],
  ] },
  chats: { title: 'Mensajes', parts: [
    ['Qué mide', 'Chats nuevos que recibieron respuesta en 3 días.'],
    ['Cómo se calcula', 'Chats que empezaron hace 3 a 33 días. No se lee ningún mensaje: solo se cuenta si hubo respuesta.'],
    ['Cuándo cambia de color', AGAINST_MONTH],
  ] },
  doing: { title: 'Qué hacen cuando entran', parts: [
    ['Qué mide', 'De los miembros que entraron en 30 días, cuántos hicieron cada cosa al menos una vez.'],
    ['Cómo se calcula', 'Cada persona cuenta una sola vez por fila. Publicar cuenta solo lo que escribe cada miembro, no lo que Hockia publica sola.'],
    ['Cuándo cambia de color', AGAINST_MONTH],
  ] },
  push: { title: 'Notificaciones del teléfono', parts: [
    ['Qué mide', 'De los miembros que usaron la app en 30 días, cuántos tienen las notificaciones activadas.'],
    ['Cómo se calcula', 'Entrar desde el navegador del teléfono no cuenta. No hay mes anterior: cuando alguien las desactiva, ese dato se borra.'],
    ['Cuándo cambia de color', 'Se compara cada teléfono con el total de Hockia.'],
  ] },
  ai: { title: 'Hockia AI', parts: [
    ['Qué mide', 'Cuántas búsquedas no encontraron ningún resultado.'],
    ['Cómo se calcula', 'Solo cuentan las búsquedas. Las conversaciones no.'],
    ['Cuándo cambia de color', 'Cuando haya un mes anterior completo para comparar. En esta tarjeta, menos es mejor.'],
  ] },
  deleted: { title: 'Cuentas eliminadas', parts: [
    ['Qué mide', 'Cuántas personas eliminaron su cuenta en 30 días y el motivo que eligieron.'],
    ['Cómo se calcula', 'No se guarda quién fue. El motivo es opcional.'],
    ['Cuándo cambia de color', 'No lleva color. Los porcentajes aparecen desde 30 cuentas.'],
  ] },
} satisfies Record<string, Explanation>
