/**
 * Usuarios, Países, and Género y posición (new admin portal, slice B): the
 * sentences and rules behind their cards. Pure functions. Every sentence is
 * built from the live numbers, and is left out when they make it false.
 */
import { MIN_CASES, monthName, n, per100, percent, verdict, versusBefore, type Verdict } from './portal'
import type { MonthBar } from '../components/portal/PortalParts'

export interface UsersData {
  today: string
  groups: { registered: number; members: number; unfinished: number; under18: number; blocked: number } | null
  countries: { players: number; clubs: number; rows: { country: string; players: number; clubs: number }[] } | null
  signup: { now: Signup; before: Signup } | null
  origins: Partial<Record<Origin, number>> | null
  /** Members of the last 30 days and of the 30 before. `told`: those not on an iPhone, and of how many we know the origin. */
  joined: { now: number; before: number; told: number; known: number; told_before: number; known_before: number } | null
  roles: Partial<Record<string, number>> | null
  months: { month: string; n: number }[] | null
  unfinished: { total: number; by_reminders: number[] } | null
  age: { people: number; confirmed: number; missing: { player: number; coach: number; umpire: number }; hidden: number } | null
  devices: { active: number; ios: number; android: number; desktop: number; unknown: number; app: number; browser: number } | null
  players: { men: number; women: number; no_gender: number; positions: Record<string, number>; open_roles: number; open_men: number; open_women: number; open_positions: Record<string, number> } | null
}
export interface Signup { started: number; chose: number; finished: number }
type Origin = 'unknown_ios' | 'unknown_android' | 'unknown_web' | 'google_play' | 'social' | 'search' | 'other'

export interface CountryRow { country: string; members: number; players: number; coaches: number; clubs: number; clubs_open: number; month_cases: number; month_hits: number }
export interface CountriesData { no_country: number; players: number; clubs: number; clubs_open: number; month_hits: number; month_cases: number; rows: CountryRow[] }

export interface Side { members: number; joined: number; opened: number; month_cases: number; month_hits: number; applied: number; written: number; roles: number; applications: number }
interface PositionSide { players: number; roles: number; applications: number }
export interface GenderData {
  today: string
  men: Side; women: Side
  /** Everyone, also those who did not say. */
  all: Side
  no_gender: number; coaches: number; coaches_no_gender: number
  roles: number; applications: number
  positions: { position: string; men: PositionSide; women: PositionSide }[]
  months: { month: string; all: number; men: number; women: number }[]
}

export interface Row { label: string; n: number; tone?: 'muted' | Verdict }

/** Fixed goals, in percent (founder, 2026-12-26). Everything else compares with the 30 days before. */
export const SIGNUP_GOAL = 90
export const AGE_GOAL = 100

const list = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`)
const clubs = (k: number) => (k === 1 ? '1 club' : `${n(k)} clubes`)

let regions: Intl.DisplayNames | null = null
/** "Reino Unido" for GB. A code nobody knows is shown as it is. */
// The browser only names whole countries; the directory also has these four.
const NATIONS: Record<string, string> = { 'GB-ENG': 'Inglaterra', 'GB-SCT': 'Escocia', 'GB-WLS': 'Gales', 'GB-NIR': 'Irlanda del Norte' }

export function countryName(code: string): string {
  if (NATIONS[code]) return NATIONS[code]
  try {
    regions ??= new Intl.DisplayNames(['es'], { type: 'region' })
    return regions.of(code) ?? code
  } catch { return code }
}

// ── Players per club ────────────────────────────────────────────────────────

/** Compared as shown: both sides rounded. No clubs is red. No colour in a country with few players. */
export function playersPerClub(players: number, clubCount: number, all: { players: number; clubs: number }): { value: number | null; verdict: Verdict | null } {
  const enough = players >= MIN_CASES
  if (clubCount === 0) return { value: null, verdict: enough ? 'red' : null }
  const value = Math.round(players / clubCount)
  return { value, verdict: enough && all.clubs > 0 ? verdict(value, Math.round(all.players / all.clubs), true) : null }
}

/** The countries with many players and hardly a club: four times the average or no club at all. Two at most. */
export function countriesCard(c: NonNullable<UsersData['countries']>): { title: string; average: number | null; todo: string | null } {
  const average = c.clubs > 0 ? Math.round(c.players / c.clubs) : null
  const short = average == null ? [] : c.rows.filter((r) => r.players >= Math.max(MIN_CASES, average * 4) && (r.clubs === 0 || r.players / r.clubs >= average * 4)).slice(0, 2)
  if (short.length === 0) return { title: 'Los países con más jugadores', average, todo: null }
  const names = list(short.map((r) => countryName(r.country)))
  const players = short.reduce((sum, r) => sum + r.players, 0)
  const have = short.reduce((sum, r) => sum + r.clubs, 0)
  return {
    title: `En ${names} hay muchos jugadores y ${have === 0 ? 'ningún' : 'casi ningún'} club`,
    average,
    todo: `buscar clubes en ${names}. Hay ${n(players)} jugadores y ${have === 0 ? 'ningún club' : `solo ${clubs(have)}`}.`,
  }
}

// ── Sign-up and origin ──────────────────────────────────────────────────────

export function signupCard(s: NonNullable<UsersData['signup']>): { title: string; value: number | null; before: string | null; verdict: Verdict | null; rows: Row[]; todo: string | null } {
  const now = per100(s.now.finished, s.now.started)
  const before = per100(s.before.finished, s.before.started)
  const judged = now == null ? null : verdict(now, SIGNUP_GOAL)
  const stuck = s.now.chose - s.now.finished
  return {
    title: now == null ? `Terminaron ${n(s.now.finished)} de ${n(s.now.started)}` : `El ${now}% termina el registro`,
    before: before == null ? null : `El mes anterior: ${before}%.`,
    value: now,
    verdict: judged,
    rows: [{ label: 'Empezaron', n: s.now.started }, { label: 'Eligieron su rol', n: s.now.chose }, { label: 'Terminaron', n: s.now.finished, tone: judged ?? undefined }],
    todo: judged == null || judged === 'green' || stuck <= 0 ? null : `ayudar a completar el perfil. ${stuck === 1 ? '1 persona eligió su rol y no terminó' : `${n(stuck)} personas eligieron su rol y no terminaron`}.`,
  }
}

const ORIGINS: [Origin, string][] = [
  ['unknown_ios', 'iPhone, sin origen'], ['google_play', 'Google Play'], ['social', 'Instagram y otras redes'], ['unknown_web', 'Web, sin origen'],
  ['unknown_android', 'Android, sin origen'], ['search', 'Google y buscadores'], ['other', 'Otros'],
]

/** Members of 30 days against the 30 before. */
export function joinedCard(j: NonNullable<UsersData['joined']>): { title: string; verdict: Verdict | null } {
  return { title: `${n(j.now)} en 30 días. En los 30 anteriores, ${n(j.before)}`, verdict: versusBefore(j.now, j.before) }
}

/** Share with a known origin, iPhone left out (Apple never says): higher is better, against the 30 days before. */
export function knownOrigin(j: NonNullable<UsersData['joined']>): { title: string | null; before: string | null; verdict: Verdict | null } {
  const now = per100(j.known, j.told); const before = per100(j.known_before, j.told_before)
  return { title: now == null ? null : `Sin contar iPhone, sabemos de dónde viene el ${now}%`, before: now == null || before == null ? null : `El mes anterior: ${before}%.`, verdict: now == null ? null : verdict(now, before) }
}

export function originsCard(o: NonNullable<UsersData['origins']>): { title: string; total: number; rows: Row[]; todo: string | null } {
  const rows = ORIGINS.map(([key, label]) => ({ key, label, n: o[key] ?? 0, ...(key.startsWith('unknown') ? { tone: 'muted' as const } : {}) })).filter((r) => r.n > 0)
  const total = rows.reduce((sum, r) => sum + r.n, 0)
  const unknown = rows.filter((r) => r.tone).reduce((sum, r) => sum + r.n, 0)
  // Apple never says; the rest is a link of ours without its origin.
  const ours = (o.unknown_web ?? 0) + (o.unknown_android ?? 0)
  // "Otros" always closes the list.
  const sorted = rows.sort((a, b) => Number(a.key === 'other') - Number(b.key === 'other') || b.n - a.n)
  return {
    title: total === 0 ? 'No se sumó nadie en 30 días' : unknown * 3 >= total
      ? `De ${n(unknown)} de los ${n(total)} miembros nuevos no sabemos el origen`
      : `Sabemos cómo llegaron ${n(total - unknown)} de los ${n(total)} miembros nuevos`,
    total,
    rows: sorted.map(({ label, n: count, tone }) => ({ label, n: count, tone })),
    todo: ours === 0 ? null : `usar enlaces con origen en las publicaciones y los emails. ${ours === 1 ? '1 registro no dice de dónde viene' : `${n(ours)} registros no dicen de dónde vienen`}.`,
  }
}

/** A mix is neither good nor bad; what counts is clubs for that many players. */
export function rolesCard(r: NonNullable<UsersData['roles']>): { title: string; total: number; perClub: string | null } {
  const total = Object.values(r).reduce<number>((sum, k) => sum + (k ?? 0), 0)
  const players = r.player ?? 0; const have = r.club ?? 0
  return {
    title: total === 0 ? 'Todavía no hay miembros' : total < MIN_CASES ? `${n(players)} de ${n(total)} miembros son jugadores` : `El ${percent(players, total)} de los miembros son jugadores`,
    total,
    perClub: have > 0 && players >= have ? `1 club cada ${n(Math.round(players / have))}` : null,
  }
}

export function roleRows(r: NonNullable<UsersData['roles']>): Row[] {
  return ([['player', 'Jugadores'], ['coach', 'Entrenadores'], ['club', 'Clubes'], ['brand', 'Marcas'], ['umpire', 'Árbitros']] as const).map(([key, label]) => ({ label, n: r[key] ?? 0 }))
}

export function memberMonths(months: { month: string; n: number }[], today: string): MonthBar[] {
  return months.map((m) => ({ month: m.month, value: m.n, tone: null, complete: m.month.slice(0, 7) !== today.slice(0, 7) }))
}

export function reminderRows(u: NonNullable<UsersData['unfinished']>): Row[] {
  return ['Ninguno', '1 email', '2 emails', '3 emails'].map((label, i) => ({ label, n: u.by_reminders[i] ?? 0 }))
}

export function ageCard(a: NonNullable<UsersData['age']>): { title: string; missing: number; value: number | null; verdict: Verdict | null; line: string; note: string | null } {
  const missing = a.people - a.confirmed
  const measured = per100(a.confirmed, a.people) != null
  return {
    title: missing === 0 ? 'Todos confirmaron su edad' : measured ? `El ${percent(a.confirmed, a.people)} confirmó su edad` : `${n(a.confirmed)} de ${n(a.people)} confirmaron su edad`,
    missing,
    value: measured ? (a.confirmed / a.people) * 100 : null,
    // By the count, never by a rounded share: one person missing is not green.
    verdict: !measured ? null : missing === 0 ? 'green' : a.confirmed / a.people >= 0.75 ? 'yellow' : 'red',
    line: `Meta: ${AGE_GOAL}%.${missing === 0 ? '' : missing === 1 ? ` Falta 1 de ${n(a.people)} personas.` : ` Faltan ${n(missing)} de ${n(a.people)} personas.`}`,
    note: a.hidden === 0 ? null : a.hidden === 1 ? '1 perfil está oculto hasta que agregue su fecha.' : `${n(a.hidden)} perfiles están ocultos hasta que agreguen su fecha.`,
  }
}

// ── Devices and players ─────────────────────────────────────────────────────

export function devicesCard(d: NonNullable<UsersData['devices']>): { title: string; known: number; rows: Row[]; todo: string | null } {
  const known = d.active - d.unknown
  const rate = per100(d.ios, known)
  return {
    title: rate == null ? 'Desde qué dispositivo entran' : `El ${rate}% usa iPhone`,
    rows: [{ label: 'iPhone', n: d.ios }, { label: 'Android', n: d.android }, { label: 'Computadora', n: d.desktop }],
    known,
    todo: d.browser > 0 ? 'invitar a instalar la app a quienes entran con el navegador.' : null,
  }
}

const POSITIONS: Record<string, string> = { goalkeeper: 'Arco', defender: 'Defensa', midfielder: 'Mediocampo', forward: 'Delantera' }
export const positionName = (key: string) => POSITIONS[key] ?? key

/** "casi el doble": only near two or three times; otherwise so many for every 10. */
function comparison(more: number, less: number, moreName: string, lessName: string): string {
  const ratio = more / less
  if (ratio < 1.05) return `Hay casi la misma cantidad de ${moreName} que de ${lessName}`
  for (const [k, word] of [[2, 'el doble'], [3, 'el triple']] as const) {
    if (Math.abs(ratio - k) > k * 0.08) continue
    const near = more === less * k ? word : ratio < k ? `casi ${word}` : `más d${word}`
    return `Hay ${near} de ${moreName} que de ${lessName}`
  }
  return `Hay ${n(Math.round(ratio * 10))} ${moreName} por cada 10 ${lessName}`
}

/** Which side clubs look for more than there is of it: over half of the open roles and fewer players. */
function neededSide(p: { men: number; women: number; all: number; menRoles: number; womenRoles: number }): 'women' | 'men' | null {
  if (p.womenRoles * 2 > p.all && p.women < p.men) return 'women'
  if (p.menRoles * 2 > p.all && p.men < p.women) return 'men'
  return null
}

export interface MixRow { label: string; n: number; wanted: number | null; verdict: Verdict | null }

const people = (count: number, one: string, many: string) => `${n(count)} ${count === 1 ? one : many}`

/** Players against what clubs look for: share of the members and share of the open roles. `few`: counts only, no shares. */
export function playersCard(p: NonNullable<UsersData['players']>): { title: string; total: number; few: boolean; chip: { tone: Verdict | null; say: string }; genders: MixRow[]; positions: MixRow[]; note: string | null; todo: string | null } {
  const total = p.men + p.women + p.no_gender
  const comparable = p.open_roles >= MIN_CASES && total >= MIN_CASES
  const judge = (have: number, wanted: number) => (comparable && wanted > 0 ? verdict(Math.round((have / total) * 100), Math.round((wanted / p.open_roles) * 100)) : null)
  const men = judge(p.men, p.open_men); const women = judge(p.women, p.open_women)
  const short = (v: Verdict | null) => v === 'red' || v === 'yellow'
  // One side can only be short when the other is not, or both by a little: name the one clubs look for more.
  const side = short(women) && (!short(men) || p.open_women >= p.open_men) ? 'women' : short(men) ? 'men' : null
  const who = side === 'men' ? 'jugadores' : 'jugadoras'
  const mixed = p.open_roles - p.open_men - p.open_women
  const none = p.positions.none ?? 0
  const row = (label: string, count: number, wanted: number | null, v: Verdict | null = null): MixRow => ({ label, n: count, wanted, verdict: v })
  return {
    title: side
      ? `El ${percent(side === 'men' ? p.men : p.women, total)} son ${side === 'men' ? 'hombres' : 'mujeres'}, y los clubes ${side === 'men' ? 'los' : 'las'} buscan en el ${percent(side === 'men' ? p.open_men : p.open_women, p.open_roles)} de sus oportunidades`
      : total < MIN_CASES ? `Hay ${people(p.men, 'jugador', 'jugadores')} y ${people(p.women, 'jugadora', 'jugadoras')}`
      : p.men === 0 || p.women === 0 ? 'Qué jugadores hay' : p.men >= p.women ? comparison(p.men, p.women, 'jugadores', 'jugadoras') : comparison(p.women, p.men, 'jugadoras', 'jugadores'),
    total,
    few: total < MIN_CASES,
    chip: !comparable ? { tone: null, say: 'Sin comparación' } : side ? { tone: side === 'men' ? men : women, say: `Faltan ${who}` } : { tone: 'green', say: 'Hay suficientes' },
    genders: [row('Hombres', p.men, p.open_men, men), row('Mujeres', p.women, p.open_women, women), ...(p.no_gender > 0 ? [row('Sin dato', p.no_gender, null)] : [])],
    positions: [
      ...Object.keys(POSITIONS).map((key) => row(POSITIONS[key], p.positions[key] ?? 0, p.open_positions[key] ?? 0)).sort((a, b) => b.n - a.n),
      ...(none > 0 ? [row('Sin dato', none, null)] : []),
    ],
    note: p.open_roles === 0 ? null : `De ${p.open_roles === 1 ? '1 oportunidad abierta' : `${n(p.open_roles)} oportunidades abiertas`} para jugadores.${mixed > 0 ? ` El ${percent(mixed, p.open_roles)} es para equipos mixtos.` : ''}`,
    todo: side ? `buscar ${who}.` : null,
  }
}

// ── Países ──────────────────────────────────────────────────────────────────

export function countriesSummary(c: CountriesData): string {
  const from = c.rows.length === 1 ? 'Miembros de 1 país.' : `Miembros de ${n(c.rows.length)} países.`
  return c.no_country === 0 ? from : `${from} Hay ${n(c.no_country)} que todavía no ${c.no_country === 1 ? 'puso' : 'pusieron'} el suyo.`
}

/** Back after a month, against everyone in Hockia. */
export const countryReturn = (r: CountryRow, all: CountriesData): GenderCell => rate(r.month_hits, r.month_cases, { hits: all.month_hits, cases: all.month_cases })

/** What the two coloured columns are compared with. */
export function countriesReference(c: CountriesData): string | null {
  const back = per100(c.month_hits, c.month_cases)
  const parts = [c.clubs > 0 ? `en todo Hockia hay ${n(Math.round(c.players / c.clubs))} jugadores por club` : null, back == null ? null : c.clubs > 0 ? `al mes vuelve el ${back}%` : `en todo Hockia al mes vuelve el ${back}%`].filter(Boolean)
  return parts.length ? `Para comparar: ${parts.join(', y ')}.` : null
}

const top = (rows: CountryRow[], key: 'players' | 'clubs') => rows.reduce<CountryRow | null>((best, r) => (r[key] > (best?.[key] ?? 0) ? r : best), null)

export function peopleTitle(c: CountriesData): string {
  const players = top(c.rows, 'players'); const most = top(c.rows, 'clubs')
  if (!players) return 'Personas y clubes por país'
  if (!most) return `${countryName(players.country)} tiene más jugadores`
  return players.country === most.country
    ? `${countryName(players.country)} tiene más jugadores y más clubes`
    : `${countryName(players.country)} tiene más jugadores. ${countryName(most.country)}, más clubes`
}

/** The six countries with most clubs, and the rest together. */
export function clubsCard(c: CountriesData): { title: string; rows: { label: string; clubs: number; open: number }[]; todo: string | null } {
  const withClubs = c.rows.filter((r) => r.clubs > 0).sort((a, b) => b.clubs - a.clubs || b.clubs_open - a.clubs_open || countryName(a.country).localeCompare(countryName(b.country), 'es'))
  let count = 0; let sum = 0
  while (count < withClubs.length && sum * 2 <= c.clubs) { sum += withClubs[count].clubs; count += 1 }
  const rest = withClubs.slice(6)
  const total = (rows: CountryRow[], key: 'clubs' | 'clubs_open') => rows.reduce((s, r) => s + r[key], 0)
  const idle = c.clubs - c.clubs_open
  return {
    title: withClubs.length === 0 ? 'Todavía no hay clubes con país' : withClubs.length <= count ? `Clubes de ${withClubs.length === 1 ? '1 país' : `${n(withClubs.length)} países`}`
      : `${count === 1 ? '1 país tiene' : `${n(count)} países tienen`} más de la mitad de los clubes: ${n(sum)} de ${n(c.clubs)}`,
    rows: [
      ...withClubs.slice(0, 6).map((r) => ({ label: countryName(r.country), clubs: r.clubs, open: r.clubs_open })),
      ...(rest.length ? [{ label: rest.length === 1 ? 'Otro país' : `Otros ${n(rest.length)} países`, clubs: total(rest, 'clubs'), open: total(rest, 'clubs_open') }] : []),
    ],
    todo: idle === 0 ? null : `${idle === 1 ? 'pedirle al otro club' : `pedirles a los otros ${n(idle)} clubes`} que ${idle === 1 ? 'publique' : 'publiquen'} una oportunidad. Hoy la ${c.clubs_open === 1 ? 'tiene 1' : `tienen ${n(c.clubs_open)}`}.`,
  }
}

// ── Género y posición ───────────────────────────────────────────────────────

/** Applications for each open opportunity against the average of all. Under two opportunities there is nothing to compare. */
export function demand(side: { roles: number; applications: number }, all: { roles: number; applications: number }): { value: number | null; verdict: Verdict | null } {
  if (side.roles === 0) return { value: null, verdict: null }
  const value = Math.round(side.applications / side.roles)
  return { value, verdict: side.roles < 2 || all.roles === 0 ? null : verdict(value, Math.round(all.applications / all.roles)) }
}

/** A cell of the table: a plain count, a count with its share, or a rate that may have a colour. */
export type GenderCell = { n: number; of?: number } | { text: string; verdict: Verdict | null }

function rate(hits: number, cases: number, all?: { hits: number; cases: number }): GenderCell {
  const r = per100(hits, cases)
  return { text: r == null ? `${n(hits)} de ${n(cases)}` : `${r}%`, verdict: r == null || !all ? null : verdict(r, per100(all.hits, all.cases)) }
}

/** Men, women, and everyone: the last column is what the others are compared with. */
export function genderRows(g: GenderData): { label: string; cells: [GenderCell, GenderCell, GenderCell] }[] {
  const three = (label: string, read: (s: Side, side: boolean) => GenderCell) => ({ label, cells: [read(g.men, true), read(g.women, true), read(g.all, false)] as [GenderCell, GenderCell, GenderCell] })
  const everyone = { hits: g.all.month_hits, cases: g.all.month_cases }
  return [
    three('Miembros', (s, side) => ({ n: s.members, of: side ? g.all.members : undefined })),
    three('Se sumaron en 30 días', (s, side) => ({ n: s.joined, of: side ? g.all.joined : undefined })),
    three('Entraron en 30 días', (s) => ({ n: s.opened, of: s.members })),
    three('Vuelven al mes', (s, side) => rate(s.month_hits, s.month_cases, side ? everyone : undefined)),
    three('Se postularon en 30 días', (s) => ({ n: s.applied, of: s.members })),
    three('Un club o entrenador les escribió', (s) => rate(s.written, s.members)),
    three('Oportunidades abiertas para su equipo', (s) => ({ n: s.roles })),
  ]
}

export function genderCard(g: GenderData): { title: string; todo: string | null; missing: string } {
  const side = neededSide({ men: g.men.members, women: g.women.members, all: g.roles, menRoles: g.men.roles, womenRoles: g.women.roles })
  const [need, other] = side === 'men' ? [g.men, g.women] : [g.women, g.men]
  const [needed, others] = side === 'men' ? ['jugadores', 'jugadoras'] : ['jugadoras', 'jugadores']
  // With few new players the two sides cannot be compared.
  const manyMore = need.joined + other.joined >= MIN_CASES && other.joined >= need.joined * 1.5
  const mine = demand(need, g).value; const theirs = demand(other, g).value
  const coaches = g.coaches_no_gender * 2 > g.coaches ? ` De los entrenadores no se sabe: falta en ${n(g.coaches_no_gender)} de ${n(g.coaches)}.` : ''
  return {
    title: side == null ? 'Quiénes hay y qué buscan los clubes'
      : manyMore ? `Los clubes buscan más ${needed}, pero se suman muchos más ${others}` : `Los clubes buscan más ${needed} de ${side === 'men' ? 'los' : 'las'} que hay`,
    todo: side == null ? null : `traer más ${needed}. Hay ${people(need.roles, 'oportunidad', 'oportunidades')} para ${side === 'men' ? 'ellos' : 'ellas'}${mine != null && theirs != null && mine < theirs ? `: ${need.roles === 1 ? 'recibe' : 'cada una recibe'} ${n(mine)} ${mine === 1 ? 'postulación' : 'postulaciones'}, y las de ${side === 'men' ? 'mujeres' : 'hombres'}, ${n(theirs)}` : ''}.`,
    missing: `${g.no_gender === 0 ? 'Todos los jugadores pusieron su género.' : g.no_gender === 1 ? '1 jugador no puso su género.' : `${n(g.no_gender)} jugadores no pusieron su género.`}${coaches}`,
  }
}

export function positionsTitle(g: GenderData): string {
  const short = (side: 'men' | 'women') => g.positions.filter((p) => demand(p[side], g).verdict === 'red').map((p) => positionName(p.position).toLowerCase())
  const say = (who: string, names: string[]) => (names.length === 0 ? null : `Faltan ${who} en ${names.length === g.positions.length ? 'todas las posiciones' : list(names)}`)
  return [say('jugadoras', short('women')), say('jugadores', short('men'))].filter(Boolean).join('. ') || 'Ninguna posición está muy por debajo del promedio'
}

/** Women among the new players of the month, against the months before. Everyone counts in the whole, also with no gender. */
export function monthsCard(g: GenderData): { title: string; before: string | null; verdict: Verdict | null } {
  const last = g.months[g.months.length - 1]; const earlier = g.months.slice(0, -1)
  const all = earlier.reduce((s, m) => s + m.all, 0)
  const now = last ? per100(last.women, last.all) : null
  const then = per100(earlier.reduce((s, m) => s + m.women, 0), all)
  return {
    title: !last || last.all === 0 ? 'Hombres y mujeres que se sumaron'
      : now == null ? `En ${monthName(last.month)}, ${n(last.women)} de ${n(last.all)} jugadores nuevos ${last.women === 1 ? 'fue mujer' : 'fueron mujeres'}`
        : `En ${monthName(last.month)}, el ${percent(last.women, last.all)} de los jugadores nuevos fueron mujeres`,
    before: now != null && then != null && earlier.length > 1 ? `De ${monthName(earlier[0].month)} a ${monthName(earlier[earlier.length - 1].month)}, el ${then}%.` : null,
    verdict: now == null || then == null ? null : verdict(now, then),
  }
}
