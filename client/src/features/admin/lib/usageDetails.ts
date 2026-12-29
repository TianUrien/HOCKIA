/**
 * The three pages behind Uso: Retención, Los que más entran and Quién le
 * escribe a quién (new admin portal, slice C; founder approved the pages
 * 2026-12-24 and percentages 2026-12-26). Pure functions. A title is chosen by
 * rule and shows only while it is true.
 */
import type { Explanation } from '../components/portal/PortalParts'
import { countryName, positionName } from './people'
import { MIN_CASES, compare, monthName, n, per100, percent, verdict, type Compared, type TodayData, type Verdict } from './portal'
import type { UsageData } from './usagePage'

/** "a, b y c". A last name with its own "y" takes a comma. */
export function join(words: string[]): string {
  const last = words[words.length - 1]
  return words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')}${last.includes(' y ') ? ',' : ' y'} ${last}`
}
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

// ── Retención ───────────────────────────────────────────────────────────────

export const DAYS = [7, 15, 30, 45, 60, 90] as const
export type RetentionRole = 'player' | 'coach' | 'club' | 'other'
interface RoleDay { role: RetentionRole; day: number; base: number; back: number; base_before: number; back_before: number }
export interface RetentionData {
  today: string
  roles: RoleDay[] | null
  quarters: { starts: string; day: number; base: number; back: number }[] | null
  countries: { base: number; back: number; rows: { country: string; base: number; back: number }[] } | null
}

/** One line of a table by day. A null cell: nobody has reached that day. `few`: under 10 on every day. */
export interface DayRow { key: string; label: string; cells: (Compared | null)[]; few: boolean }

const ROLE_ROWS: { key: RetentionRole; label: string; many: string }[] = [
  { key: 'player', label: 'Jugadores', many: 'jugadores' }, { key: 'coach', label: 'Entrenadores', many: 'entrenadores' },
  { key: 'club', label: 'Clubes', many: 'clubes' }, { key: 'other', label: 'Marcas y árbitros', many: '' },
]

/** Everyone, for the card at the top: the sum of the roles, so both always agree. */
export function everyone(roles: NonNullable<RetentionData['roles']>): NonNullable<UsageData['return']> {
  const sum = (day: number, key: 'base' | 'back' | 'base_before' | 'back_before') => roles.filter((r) => r.day === day).reduce((total, r) => total + r[key], 0)
  return DAYS.map((day) => ({ day, base: sum(day, 'base'), back: sum(day, 'back'), base_before: sum(day, 'base_before'), back_before: sum(day, 'back_before') }))
}

export function rolesSection(roles: NonNullable<RetentionData['roles']>): { title: string; rows: DayRow[] } {
  const row = (key: string, label: string, days: { day: number; base: number; back: number; base_before: number; back_before: number }[]): DayRow => ({
    key, label,
    cells: DAYS.map((day) => { const d = days.find((x) => x.day === day); return d && d.base > 0 ? compare(d.back, d.base, { part: d.back_before, whole: d.base_before }) : null }),
    few: DAYS.every((day) => (days.find((x) => x.day === day)?.base ?? 0) < 10),
  })
  const of = (role: RetentionRole) => roles.filter((r) => r.role === role)
  const month = ROLE_ROWS.map((role) => {
    const d = of(role.key).find((r) => r.day === 30)
    const now = d ? per100(d.back, d.base) : null; const before = d ? per100(d.back_before, d.base_before) : null
    return { many: role.many, now, before, tone: verdict(now, before), ratio: now != null && before ? now / before : 1 }
  }).filter((m): m is typeof m & { now: number; before: number; tone: Verdict } => m.tone != null && m.many !== '')
  const worst = [...month].sort((a, b) => a.ratio - b.ratio)[0]
  const best = [...month].sort((a, b) => b.ratio - a.ratio)[0]
  const said = (m: (typeof month)[number], how: string) => `Los ${m.many} vuelven ${how}: el ${m.now}% al mes. Antes, el ${m.before}%`
  return {
    title: !best ? 'Todavía son muy pocos para comparar por rol'
      : worst.tone !== 'green' ? said(worst, worst.tone === 'red' ? 'mucho menos' : 'menos')
        : said(best, best.ratio >= 1.5 ? 'mucho más' : best.now === best.before ? 'igual' : 'más'),
    rows: [row('all', 'Todos', everyone(roles)), ...ROLE_ROWS.map((r) => row(r.key, r.label, of(r.key)))],
  }
}

/** Calendar quarters, each against the one before. `unfinished`: not everyone of the last one has reached day 90. */
export function quartersSection(quarters: NonNullable<RetentionData['quarters']>, today: string): { title: string; rows: DayRow[]; unfinished: boolean } {
  const starts = [...new Set(quarters.map((q) => q.starts))].sort()
  const years = new Set(starts.map((s) => s.slice(0, 4))).size > 1
  const at = (start: string | undefined, day: number) => quarters.find((q) => q.starts === start && q.day === day)
  const monthOf = (start: string, add: number) => { const d = new Date(`${start}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + add); return d.toISOString().slice(0, 10) }
  const span = (start: string) => `${monthName(start)} a ${monthName(monthOf(start, 2))}${years ? ` de ${start.slice(0, 4)}` : ''}`
  const whole = (start: string) => { const d = new Date(`${monthOf(start, 3)}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 96); return d.toISOString().slice(0, 10) <= today }
  const rows = starts.map((start, i): DayRow => ({
    key: start, label: `${capital(span(start))}${whole(start) ? '' : '*'}`, few: false,
    cells: DAYS.map((day) => { const now = at(start, day); const before = at(starts[i - 1], day); return now && now.base > 0 ? compare(now.back, now.base, before ? { part: before.back, whole: before.base } : null) : null }),
  }))
  const month = starts.map((s) => { const q = at(s, 30); return q ? per100(q.back, q.base) : null })
  // From the newest quarter that can be read, how many in a row beat the one before.
  let last = month.length - 1
  while (last >= 0 && month[last] == null) last--
  let run = 0
  while (last - run > 0 && month[last - run - 1] != null && (month[last - run] as number) > (month[last - run - 1] as number)) run++
  const now = month[last]; const before = month[last - 1]
  return {
    title: now == null || before == null ? 'Todavía no hay dos grupos para comparar'
      : run >= 2 ? `Desde ${monthName(starts[last - run + 1])}, cada grupo nuevo vuelve más que el anterior`
        : `Los de ${span(starts[last])} vuelven ${now > before ? 'más' : now === before ? 'igual' : 'menos'} que el grupo anterior: el ${now}% al mes. Antes, el ${before}%`,
    rows, unfinished: starts.some((s) => !whole(s)),
  }
}

export interface CountryLine { label: string; part: number; whole: number; rate: number | null; tone: Verdict | null; plain: boolean }

export function returnCountries(c: NonNullable<RetentionData['countries']>): { title: string; detail: string | null; rows: CountryLine[]; look: string | null } {
  const all = per100(c.back, c.base)
  const top = c.rows.filter((r) => r.base >= 10).slice(0, 7)
  // Countries with less than half of the average: said only when together they are enough people.
  const low = all == null ? [] : top.filter((r) => (r.back / r.base) * 100 < all / 2)
  const people = low.reduce((sum, r) => sum + r.base, 0); const back = low.reduce((sum, r) => sum + r.back, 0)
  const spoken = people >= MIN_CASES
  const names = join(low.map((r) => countryName(r.country)))
  return {
    title: top.length === 0 ? 'Todavía son muy pocos por país'
      : spoken ? `De ${names} ${back === 0 ? 'no volvió nadie' : `${back / people <= 0.1 ? 'casi nadie vuelve: volvió' : 'vuelven pocos:'} el ${percent(back, people)}`}`
        : all == null ? 'Todavía son muy pocos para comparar' : 'Ningún país está muy por debajo del promedio',
    detail: all == null ? null : `En todo Hockia vuelve el ${all}%.`,
    rows: top.map((r) => {
      const rate = per100(r.back, r.base)
      const tone = spoken && low.includes(r) ? 'red' as const : verdict(rate, all)
      // Under 30 people: "x de y" in words, and the bar without a colour.
      return { label: countryName(r.country), part: r.back, whole: r.base, rate: rate ?? Math.round((r.back / r.base) * 100), tone, plain: tone == null }
    }),
    look: spoken ? 'en Países, cuántos miembros y clubes hay ahí.' : null,
  }
}

/** Why this page and the March goal do not say the same number. */
/** On Uso, under the title: why Hoy and Objetivos show another percentage. */
export function otherRateNote(r: TodayData['return']): string | null {
  const rate = r?.month && r.returned != null && r.measurable != null ? per100(r.returned, r.measurable) : null
  return rate == null ? null : `Hoy y Objetivos miran solo el último mes completo. El de ${monthName(r!.month!)}: ${rate}%.`
}

export function goalNote(r: TodayData['return']): string | null {
  const rate = r?.returned != null && r.measurable != null ? per100(r.returned, r.measurable) : null
  return `La meta del 31 de marzo se mide distinto: mira solo a quienes se sumaron en un mes, entre los días 21 y 27.${rate == null || !r?.month ? '' : ` Los de ${monthName(r.month)}: ${rate}%.`}`
}

// ── Los que más entran ──────────────────────────────────────────────────────

export type ActiveRole = 'player' | 'coach' | 'club'
export interface ActivePerson { id: string; name: string; role: string; days: number; place: number; applied: number; wrote_to: number }
export interface ActiveData {
  today: string
  days: { opened: number; joined_recently: number; d1: number; d2: number; d5: number; d10: number; d20: number } | null
  people: ActivePerson[] | null
}

export function daysSection(d: NonNullable<ActiveData['days']>): { title: string; detail: string; rows: { label: string; n: number }[] } {
  const share = d.opened >= MIN_CASES ? `: el ${percent(d.d20, d.opened)}` : ''
  return {
    title: d.d20 === 0 ? 'Nadie entró 20 días o más' : `${d.d20 === 1 ? '1 miembro entra' : `${n(d.d20)} miembros entran`} casi todos los días${share}`,
    detail: `${d.opened === 1 ? 'Del miembro que abrió' : `De los ${n(d.opened)} que abrieron`} Hockia en 30 días.${d.joined_recently * 2 > d.opened ? ' Más de la mitad se sumó en esos 30 días.' : ''}`,
    rows: [{ label: '1 día', n: d.d1 }, { label: '2 a 4 días', n: d.d2 }, { label: '5 a 9 días', n: d.d5 }, { label: '10 a 19 días', n: d.d10 }, { label: '20 días o más', n: d.d20 }],
  }
}

const ROLE_MANY: Record<string, string> = { player: 'jugadores', coach: 'entrenadores', club: 'clubes', brand: 'marcas', umpire: 'árbitros' }
export const ACTIVE_FILTERS: { key: ActiveRole | null; label: string }[] = [{ key: null, label: 'Todos' }, { key: 'player', label: 'Jugadores' }, { key: 'coach', label: 'Entrenadores' }, { key: 'club', label: 'Clubes' }]

export function activeList(people: ActivePerson[], role: ActiveRole | null): { title: string; rows: ActivePerson[] } {
  const rows = [...people].sort((a, b) => a.place - b.place).filter((p) => role == null || p.role === role).slice(0, 10)
  if (rows.length === 0) return { title: 'Nadie entró en estos 30 días', rows }
  if (rows.length === 1) return { title: 'Solo 1 entró en estos 30 días', rows }
  const kinds = Object.keys(ROLE_MANY).filter((k) => rows.some((r) => r.role === k)).map((k) => ROLE_MANY[k])
  return { title: role ? `Los ${rows.length} ${ROLE_MANY[role]} que más entran` : `Los ${rows.length} que más entran son ${kinds.length === 1 ? 'todos ' : ''}${join(kinds)}`, rows }
}
/** What the people shown do. Clubs do not apply. */
export function activeDid(rows: ActivePerson[], role: ActiveRole | null): string | null {
  if (rows.length < 2) return null
  const say = (count: number, one: string, many: string) => (count === 0 ? `ninguno ${one}` : count === 1 ? `1 ${one}` : `${count} ${many}`)
  const applied = say(rows.filter((p) => p.applied > 0).length, 'se postuló', 'se postularon')
  const wrote = say(rows.filter((p) => p.wrote_to > 0).length, 'le escribió a alguien', 'le escribieron a alguien')
  return `de estos ${rows.length}, ${role === 'club' ? '' : `${applied} y `}${wrote}.`
}
export const times = (count: number) => (count === 0 ? '0 veces' : count === 1 ? '1 vez' : `${n(count)} veces`)
export const persons = (count: number) => (count === 0 ? 'Nadie' : count === 1 ? '1 persona' : `${n(count)} personas`)
/** The same two numbers in one line, for a phone. */
export const didLine = (p: ActivePerson) => `${p.role === 'club' ? '' : `${p.applied === 0 ? 'Sin postulaciones' : p.applied === 1 ? '1 postulación' : `${n(p.applied)} postulaciones`}. `}${p.wrote_to === 0 ? 'No le escribió a nadie' : `Le escribió a ${persons(p.wrote_to)}`}`

// ── Quién le escribe a quién ────────────────────────────────────────────────

export interface ChatPerson { id: string; name: string; role: string; wrote: number; answered: number }
export interface MessagesData {
  today: string
  pairs: { from: string; to: string; chats: number; answered: number }[] | null
  wanted: ChatPerson[] | null
  /** Different people who wrote to someone in `wanted` that answered nobody. */
  silent_people: number | null
  players: { women: number; men: number; women_written: number; men_written: number; rows: { id: string; name: string; position: string | null; wrote: number }[] } | null
  senders: ChatPerson[] | null
}

const PAIRS: [string, string, string][] = [
  ['club', 'player', 'Un club a un jugador'], ['coach', 'player', 'Un entrenador a un jugador'], ['player', 'club', 'Un jugador a un club'],
  ['player', 'coach', 'Un jugador a un entrenador'], ['player', 'player', 'Un jugador a otro jugador'], ['brand', 'player', 'Una marca a un jugador'],
]

export function pairsSection(pairs: NonNullable<MessagesData['pairs']>): { title: string; rows: { label: string; chats: number; share: Compared }[]; reference: string | null } {
  const sum = (list: typeof pairs) => list.reduce((t, p) => ({ chats: t.chats + p.chats, answered: t.answered + p.answered }), { chats: 0, answered: 0 })
  const all = sum(pairs); const rate = per100(all.answered, all.chats)
  const known = (p: (typeof pairs)[number]) => PAIRS.some(([from, to]) => p.from === from && p.to === to)
  const line = (label: string, list: typeof pairs) => { const s = sum(list); return { label, chats: s.chats, share: compare(s.answered, s.chats, { part: all.answered, whole: all.chats }) } }
  const to = (roles: string[]) => { const s = sum(pairs.filter((p) => roles.includes(p.to))); return per100(s.answered, s.chats) }
  const hirers = to(['club', 'coach']); const players = to(['player'])
  return {
    title: all.chats === 0 ? 'No hubo chats nuevos para medir'
      : hirers == null || players == null ? 'Todavía son muy pocos para comparar por rol'
        : hirers === players ? `Los clubes, los entrenadores y los jugadores responden igual: el ${hirers}%`
          : `Los clubes y entrenadores responden ${hirers < players ? 'menos' : 'más'} que los jugadores: el ${hirers}% contra el ${players}%`,
    rows: [...PAIRS.map(([from, dest, label]) => line(label, pairs.filter((p) => p.from === from && p.to === dest))), line('Otros', pairs.filter((p) => !known(p)))].filter((r) => r.chats > 0),
    reference: rate == null ? null : `En todo Hockia recibe respuesta el ${rate}% de los chats nuevos.`,
  }
}

/** Red only when nobody got an answer; green from 4 of every 5. */
export const answeredTone = (p: ChatPerson): Verdict | null => (p.answered === 0 ? 'red' : p.answered * 5 >= p.wrote * 4 ? 'green' : null)

/** Those who answered nobody go first, and `first` always holds all of them. */
export function wantedSection(wanted: ChatPerson[], people: number | null): { title: string; todo: string | null; rows: ChatPerson[]; first: number } {
  const silent = wanted.filter((p) => p.answered === 0)
  const k = silent.length; const total = wanted.length
  return {
    rows: [...silent, ...wanted.filter((p) => p.answered > 0)], first: Math.max(8, k),
    title: total === 0 ? 'Ningún club ni entrenador recibió 5 chats nuevos o más'
      : total === 1 ? (k === 1 ? 'El más buscado no le respondió a nadie' : 'El más buscado le respondió a alguien')
        : k === 0 ? `Los ${total} más buscados le respondieron a alguien` : `${k} de los ${total} más buscados no le ${k === 1 ? 'respondió' : 'respondieron'} a nadie`,
    todo: k === 0 ? null : `${k === 1 ? 'escribirle a ese' : `escribirles a esos ${k}`}.${people ? ` Hay ${people === 1 ? '1 persona' : `${n(people)} personas`} sin respuesta.` : ''}`,
  }
}

export function playersWritten(p: NonNullable<MessagesData['players']>): { title: string; rows: { label: string; part: number; whole: number; rate: number | null; tone: null; plain: true }[]; list: { id: string; name: string; under?: string; wrote: number }[] } {
  const women = per100(p.women_written, p.women); const men = per100(p.men_written, p.men)
  return {
    title: women == null || men == null ? 'Todavía son muy pocos para comparar'
      : women === men ? `A las jugadoras y a los jugadores les escribieron igual: al ${women}%`
        : women > men ? `A las jugadoras les escribieron más: al ${women}%, contra el ${men}% de los jugadores` : `A los jugadores les escribieron más: al ${men}%, contra el ${women}% de las jugadoras`,
    rows: [{ label: 'Mujeres', part: p.women_written, whole: p.women, rate: women, tone: null, plain: true }, { label: 'Hombres', part: p.men_written, whole: p.men, rate: men, tone: null, plain: true }],
    list: p.rows.map((r) => ({ id: r.id, name: r.name, under: r.position ? positionName(r.position) : undefined, wrote: r.wrote })),
  }
}

/** Wrote to 10 people or more and fewer than 1 in 5 answered. */
export const senderTone = (p: ChatPerson): Verdict | null => (p.wrote >= 10 && p.answered * 5 < p.wrote ? 'red' : null)
export function sendersTitle(senders: ChatPerson[]): string {
  const red = senders.filter((p) => senderTone(p)).length
  return senders.length === 0 ? 'Nadie le escribió a 5 personas o más' : red === 0 ? (senders.length === 1 ? '1 miembro le escribió a 5 personas o más' : `Los ${senders.length} que más escriben`) : red === 1 ? 'A 1 de los que más escriben casi no le responden' : `A ${red} de los que más escriben casi no les responden`
}

// ── The "i" of each card ────────────────────────────────────────────────────

const CHATS = 'Chats que empezaron hace 3 a 33 días. Respondido: la otra persona escribió en los 3 días siguientes. No se lee ningún mensaje.'
const BEHIND = 'Verde: igual o más. Amarillo: hasta un cuarto menos. Rojo: menos todavía. Con menos de 30 no hay color.'

export const DETAIL_EXPLAIN = {
  roles: { title: 'Por rol', parts: [
    ['Qué mide', 'De los que se sumaron en los últimos 6 meses, cuántos abrieron Hockia en la semana que empieza cada uno de esos días.'],
    ['Cómo se calcula', 'Solo cuenta a quienes ya pasaron esa semana. Por eso los días más lejanos tienen menos personas.'],
    ['Cuándo cambia de color', `Se compara con el mismo rol en los 6 meses anteriores. ${BEHIND}`],
  ] },
  quarters: { title: 'Por fecha de registro', parts: [
    ['Qué mide', 'Si los grupos nuevos vuelven más que los de antes.'],
    ['Cómo se calcula', 'Cada fila junta a los que se registraron en esos 3 meses. “Aún no”: nadie llegó a ese día.'],
    ['Cuándo cambia de color', `Se compara con el grupo de la fila de arriba. ${BEHIND}`],
  ] },
  countries: { title: 'Por país, a los 30 días', parts: [
    ['Qué mide', 'De las personas de cada país, cuántas volvieron al mes de registrarse.'],
    ['Cómo se calcula', 'Desde el 6 de enero de 2026, el primer día con datos. Hasta 7 países con 10 personas o más. El país es donde viven; si no lo dijeron, su nacionalidad.'],
    ['Cuándo cambia de color', 'Se compara con todo Hockia desde 30 personas. Los países con menos de la mitad del promedio se marcan en rojo cuando juntos suman 30 personas o más.'],
  ] },
  devices: { title: 'Por dispositivo', parts: [
    ['Qué va a medir', 'Si vuelven más los que usan iPhone, Android o computadora.'],
    ['Por qué todavía no', 'De muchas personas que entraron un solo día no quedó guardado el dispositivo. Sin ellas, la retención parecería mejor de lo que es.'],
  ] },
  days: { title: 'Cuánto entran', parts: [
    ['Qué mide', 'Cuántos días abrió Hockia cada miembro, de los últimos 30 días completos. Hoy no cuenta.'],
    ['Qué no demuestra', 'Quien se registró hace poco tuvo menos días para entrar.'],
  ] },
  active: { title: 'Quiénes son', parts: [
    ['Qué muestra', 'Los 10 miembros que abrieron Hockia más días. Las cuentas de Hockia no aparecen.'],
    ['Cómo se calcula', '“Se postuló” cuenta postulaciones enviadas. “Le escribió a” cuenta personas distintas en chats nuevos. Todo en los mismos 30 días.'],
  ] },
  pairs: { title: 'Por rol', parts: [
    ['Qué mide', 'Quién empezó cada chat y si recibió respuesta.'],
    ['Cómo se calcula', CHATS],
    ['Cuándo cambia de color', `Se compara con todo Hockia. ${BEHIND}`],
  ] },
  wanted: { title: 'Los clubes y entrenadores más buscados', parts: [
    ['Qué muestra', 'Los que recibieron chats nuevos de 5 personas o más. Primero, los que no le respondieron a nadie.'],
    ['Cómo se calcula', CHATS],
    ['Cuándo cambia de color', 'Rojo: no le respondió a nadie. Verde: respondió 4 de cada 5 o más.'],
  ] },
  players: { title: 'Los jugadores más buscados', parts: [
    ['Qué mide', 'A cuántos jugadores y jugadoras les escribió primero un club o un entrenador.'],
    ['Cómo se calcula', 'El porcentaje es sobre todos los que dijeron su género. La lista cuenta clubes y entrenadores distintos, desde 2.'],
  ] },
  senders: { title: 'Los que más escriben', parts: [
    ['Qué muestra', 'Los que empezaron chats con 5 personas o más. Las cuentas de Hockia no aparecen.'],
    ['Cómo se calcula', CHATS],
    ['Cuándo cambia de color', 'Rojo: le escribió a 10 personas o más y le respondió menos de 1 de cada 5. No prueba que moleste: en Seguridad se revisa cada cuenta.'],
  ] },
} satisfies Record<string, Explanation>
