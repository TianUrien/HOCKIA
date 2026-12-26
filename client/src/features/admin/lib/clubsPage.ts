/**
 * Clubes, the main page and the panel: what the numbers say in words.
 * Server: 20270104100000_admin_portal_clubs.sql.
 */
import type { Explanation } from '../components/portal/PortalParts'
import { countryName } from './people'
import { MIN_CASES, n, per100, percent, verdict, type Verdict } from './portal'

export interface ClubRow { id: string; name: string; country: string; crest: string | null; members: number; owned: boolean; women: string | null; men: string | null }
export type CrestReason = 'complaint' | 'person' | 'offensive'
/** A club to tell that the photo Hockia had put on its account is gone. */
export interface CrestNotice { id: string; club: string; account_id: string; account: string | null; language: string | null; reason: CrestReason; replaced: boolean }
export interface ClubsData {
  notices: CrestNotice[] | null
  head: { clubs: number; added: number; leagues: number; regions: number; countries: { id: number; code: string; n: number }[] } | null
  claims: { n: number; week: number; different: number; oldest: string | null } | null
  pairs: { n: number; example: { a: string; b: string; a_country: string; b_country: string } | null } | null
  outside: { n: number; published: number } | null
  uk: { n: number; country_id: number; twice: number } | null
  /** `need`: the fewest crests that reach the goal. */
  crests: { chosen: number; with: number; goal: number; need: number; rows: ClubRow[] } | null
  invite: { n: number; rows: ClubRow[] } | null
}
export interface ClubDetail {
  id: string; name: string; crest: string | null; country_id: number;
  /** Removing the crest for good: 'account' = it is also the account's photo and we put it there; 'kept' = the file stays; 'free' = nobody else shows it. */
  crest_use: 'account' | 'kept' | 'free' | null; region_id: number | null
  women_league_id: number | null; men_league_id: number | null; region: string | null; women: string | null; men: string | null
  members: number
  owner: { id: string; name: string | null; photo: string | null } | null
  uses: { members: number; careers: number; opportunities: number }
}
export interface SimilarClub { id: string; name: string; country: string }
export interface ClubAccount { id: string; name: string | null; photo: string | null; country: string | null; club: string | null }

export const some = (count: number, one: string, many: string) => `${n(count)} ${count === 1 ? one : many}`
export const members = (count: number) => some(count, 'miembro', 'miembros')
/** "a", "a y b", "a, b y c". */
const list = (items: string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`)

export function headLine(h: NonNullable<ClubsData['head']>): string {
  const base = `El directorio de World: ${some(h.clubs, 'club', 'clubes')} de ${some(h.countries.length, 'país', 'países')}.`
  if (h.added === 0) return base
  return `${base} ${h.added === 1 ? '1 lo sumó un miembro' : `${n(h.added)} los sumaron los miembros`} en los últimos 30 días.`
}

const WEEK = 7 * 24 * 60 * 60 * 1000
export type TodoKey = 'notice' | 'claims' | 'pairs' | 'outside' | 'uk'
export interface TodoRow { key: TodoKey; title: string; detail: string; action: string; late?: boolean; notice?: CrestNotice }

/** Only what waits for somebody. `failed`: what could not be read, said and never shown as done. */
export function todoRows(d: ClubsData, now = Date.now()): { rows: TodoRow[]; failed: string[] } {
  const rows: TodoRow[] = []
  const { claims, pairs, outside, uk } = d
  for (const notice of d.notices ?? []) {
    rows.push({ key: 'notice', action: 'Avisarle', title: `Falta avisarle a ${notice.club} que ${notice.replaced ? 'cambiamos' : 'quitamos'} su foto`, detail: 'Escríbele por el chat de Hockia. El texto ya está listo.', notice })
  }
  if (claims && claims.n > 0) {
    const parts = [
      claims.week > 0 ? `${claims.week === 1 ? '1 es' : `${n(claims.week)} son`} de esta semana` : null,
      claims.different > 0 ? `conviene mirar ${claims.different === 1 ? 'uno' : n(claims.different)} primero` : null,
    ].filter(Boolean)
    const rest = parts.length ? ` ${parts.join(', y ').replace(/^c/, 'C')}.` : ''
    rows.push({
      key: 'claims', action: 'Revisar', title: claims.n === 1 ? '1 club reclamado, sin revisar' : `${n(claims.n)} clubes reclamados, sin revisar`,
      detail: `Hockia se ${claims.n === 1 ? 'lo dio al momento a quien lo pidió' : 'los dio al momento a quien los pidió'}.${rest}`,
      late: claims.oldest != null && now - new Date(claims.oldest).getTime() > WEEK,
    })
  }
  if (pairs && pairs.n > 0) {
    const e = pairs.example
    rows.push({
      key: 'pairs', action: 'Comparar', title: pairs.n === 1 ? '1 par de clubes parece repetido' : `${n(pairs.n)} pares de clubes parecen repetidos`,
      detail: !e ? 'Dos clubes con un nombre casi igual.' : e.a_country !== e.b_country
        ? `Por ejemplo, ${e.a} está en ${countryName(e.a_country)} y también en ${countryName(e.b_country)}.`
        : `Por ejemplo, ${e.a} y ${e.b}, en ${countryName(e.a_country)}.`,
    })
  }
  if (outside && outside.n > 0) {
    rows.push({
      key: 'outside', action: outside.n === 1 ? 'Sumarlo' : 'Sumarlos', title: outside.n === 1 ? '1 club con cuenta no está en el directorio' : `${n(outside.n)} clubes con cuenta no están en el directorio`,
      detail: outside.published === 0 ? 'Todavía no publicaron oportunidades.' : outside.published === 1 ? '1 de ellos ya publicó oportunidades.' : `${n(outside.published)} de ellos ya publicaron oportunidades.`,
    })
  }
  if (uk && uk.n > 0) {
    rows.push({
      key: 'uk', action: 'Corregir', title: uk.n === 1 ? '1 club figura en Reino Unido' : `${n(uk.n)} clubes figuran en Reino Unido`,
      detail: `Los demás están en Inglaterra, Escocia, Gales o Irlanda del Norte.${uk.twice > 0 ? ` Por eso ${uk.twice === 1 ? '1 club está' : `${n(uk.twice)} clubes están`} dos veces.` : ''}`,
    })
  }
  const failed = [!d.notices && 'los avisos a clubes', !claims && 'los reclamos', !pairs && 'los repetidos', !outside && 'las cuentas sin club', !uk && 'los de Reino Unido'].filter((x): x is string => Boolean(x))
  return { rows, failed }
}
export const couldNotRead = (what: string[]) => `No se pudo calcular: ${list(what)}. Vuelve a intentar en unos minutos.`

export function crestsCard(c: NonNullable<ClubsData['crests']>): { title: string; detail: string; tone: Verdict | null } {
  const tone = verdict(per100(c.with, c.chosen), c.goal)
  const more = c.rows.reduce((sum, r) => sum + r.members, 0)
  const base = `${n(c.with)} de ${n(c.chosen)}.`
  const need = tone && tone !== 'green' && c.need > 0 ? ` Para la meta ${c.need === 1 ? 'falta 1 escudo' : `faltan ${n(c.need)} escudos`}.` : ''
  return {
    tone,
    title: c.chosen === 0 ? 'Ningún miembro eligió su club todavía' : c.with === c.chosen ? 'Todos los miembros con club tienen su escudo'
      : c.chosen < MIN_CASES ? `${n(c.with)} de ${n(c.chosen)} miembros con club tienen su escudo`
        : `${percent(c.with, c.chosen)} de los miembros con club tiene su escudo`,
    detail: c.chosen === 0 ? '' : more === 0 ? base + need : `${base} Con ${c.rows.length === 1 ? 'este escudo' : `estos ${n(c.rows.length)} escudos`} ${more === 1 ? 'se suma 1 miembro' : `se suman ${n(more)} miembros`}.${need}`,
  }
}
export const inviteTitle = (count: number) => (count === 0 ? 'Ningún club espera una invitación' : count === 1 ? '1 club tiene 3 miembros o más y nadie lo administra' : `${n(count)} clubes tienen 3 miembros o más y nadie los administra`)

export const rangeText = (offset: number, shown: number, total: number) => (total === 0 ? 'Ningún club con esos filtros' : `${n(offset + 1)} a ${n(offset + shown)} de ${n(total)}, primero los que tienen más miembros`)

/** Why the club cannot be deleted. Null: nobody uses it. */
export function whyNotDelete(c: ClubDetail): string | null {
  if (c.owner) return 'No se puede eliminar porque una cuenta lo administra. Primero quítale el club.'
  const uses = [
    c.uses.members > 0 ? some(c.uses.members, 'perfil', 'perfiles') : null,
    c.uses.careers > 0 ? some(c.uses.careers, 'trayectoria', 'trayectorias') : null,
    c.uses.opportunities > 0 ? some(c.uses.opportunities, 'oportunidad', 'oportunidades') : null,
  ].filter((x): x is string => Boolean(x))
  return uses.length ? `No se puede eliminar porque está en ${list(uses)}.` : null
}

export const ownerBlock = (block: string | undefined, club?: string) => (block === 'has_club' ? `Esa cuenta ya administra ${club ?? 'otro club'}. Quítasela primero.`
  : block === 'not_a_club' ? 'Esa cuenta no es de un club, o está bloqueada.' : 'El club ya no está. Vuelve a cargar la página.')

/** What the panel says when saving fails. What was typed stays. */
export const saveError = (error: unknown) => (/duplicate key/i.test(error instanceof Error ? error.message : '')
  ? 'Ya hay un club con ese nombre en ese país y esa región. No se guardó nada.' : 'No se pudo guardar. No cambió nada. Prueba otra vez.')

const make = (title: string, measures: string, how: string): Explanation => ({ title, parts: [['Qué mide', measures], ['Cómo se calcula', how]] })
export const CLUBS_EXPLAIN = {
  todo: make('Para resolver', 'Lo que espera una decisión tuya en el directorio.', 'Un reclamo pasa a "Atrasado" cuando el más antiguo espera hace más de 7 días. Dos clubes parecen repetidos cuando su nombre es casi igual en el mismo país. Inglaterra, Escocia, Gales, Irlanda del Norte y Reino Unido se comparan juntos.'),
  crests: make('Escudos', 'De los miembros que eligieron su club, cuántos ven su escudo en el perfil.', 'Cuenta a jugadores y entrenadores que eligieron un club del directorio. No cuenta cuentas de prueba, bloqueadas ni de menores de 18. La meta es la mitad para el 31 de marzo de 2027. Verde desde el 50%, amarillo desde el 37,5% y rojo por debajo. La lista muestra los clubes sin escudo con más miembros.'),
  invite: make('Para invitar', 'Clubes que ya tienen gente en Hockia y ninguna cuenta que los administre.', 'Son los que tienen 3 miembros o más. No aparece un club que está dos veces en la lista si el otro ya tiene cuenta: ese hay que unirlo.'),
}

export const CREST_REASONS: [CrestReason, string][] = [['complaint', 'Alguien se quejó de la imagen'], ['person', 'Muestra a una persona'], ['offensive', 'Puede resultar ofensiva']]
const WHY_GONE = {
  es: { complaint: 'recibimos una queja sobre ella', person: 'muestra a una persona', offensive: 'puede resultar ofensiva' },
  en: { complaint: 'we received a complaint about it', person: 'it shows a person', offensive: 'it could be offensive' },
}
/** The message for the club, by paragraph. Words approved by Legal and the founder, 2026-12-26. */
export function crestNoticeText(x: Pick<CrestNotice, 'reason' | 'replaced'>, language: 'es' | 'en'): string[] {
  const why = WHY_GONE[language][x.reason]
  if (language === 'es') {
    return [
      x.replaced ? `Hola. Cambiamos la foto de la cuenta de tu club en Hockia por otro escudo. La imagen anterior la habíamos puesto nosotros, y ${why}.`
        : `Hola. Quitamos la foto de la cuenta de tu club en Hockia. Esa imagen la habíamos puesto nosotros como escudo, y ${why}.`,
      x.replaced ? 'Si prefieres otra foto, puedes cambiarla en Editar perfil.' : 'Puedes agregar tu propia foto en Editar perfil.',
      'Si crees que es un error, responde a este mensaje y lo revisamos de nuevo.',
    ]
  }
  return [
    x.replaced ? `Hi. We changed the photo on your club's Hockia account to a different crest. We had added the previous image ourselves, and ${why}.`
      : `Hi. We removed the photo from your club's Hockia account. We had added that image ourselves as the club crest, and ${why}.`,
    x.replaced ? 'If you prefer another photo, you can change it in Edit profile.' : 'You can add your own photo in Edit profile.',
    'If you think this is a mistake, reply to this message and we will review it again.',
  ]
}

// ── Claims, accounts outside the directory, leagues ─────────────────────────
// Server: 20270104110000_admin_portal_clubs_lists.sql.
/** "23 de diciembre", with the year when it is not this one. */
export const shortDate = (iso: string, now = new Date()) => new Date(iso).toLocaleDateString('es', { day: 'numeric', month: 'long', ...(new Date(iso).getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) })
export interface OpenClaim {
  id: string; club_id: string; club: string; country: string; crest: string | null; account_id: string; account: string | null; at: string
  /** It asked for the club and does not have it yet. */
  pending: boolean
  /** Blocked or frozen account. */
  hidden: boolean
  match: 'same' | 'similar' | 'different'
}
/** To look at one by one, and the rest, which can be marked together. */
export function splitClaims(claims: OpenClaim[]): { first: OpenClaim[]; rest: OpenClaim[] } {
  const look = (c: OpenClaim) => c.match === 'different' || c.pending || c.hidden
  return { first: claims.filter(look), rest: claims.filter((c) => !look(c)) }
}
export const claimNote = (c: OpenClaim) => (c.hidden ? 'La cuenta está bloqueada.' : c.pending ? 'Todavía no se lo dimos: espera tu respuesta.' : c.match === 'different' ? 'El nombre de la cuenta no se parece al del club.' : '')

interface AccountFacts { id: string; name: string | null; photo: string | null; since: string; published: boolean }
export interface OutsideAccount extends AccountFacts {
  country: string | null
  kind: 'taken' | 'free' | 'similar' | 'none'
  club: { id: string; name: string; country: string; crest: string | null; owner: (AccountFacts & { hidden: boolean }) | null } | null
}
export const addBlock = (block: string | undefined) => (block === 'similar' ? 'Ya hay un club parecido en la lista. Míralo antes de agregar otro.'
  : block === 'no_country' ? 'El perfil de esa cuenta no tiene país. Agrega el club a mano.' : 'Esa cuenta cambió desde que abriste la página. Mírala otra vez.')

export interface League {
  id: number; name: string; tier: number | null; country_id: number; country: string; region_id: number | null; region: string | null
  women: number; men: number; clubs: number
  /** Profiles and searches that also use it. */
  others: number
  /** Leagues below this one. */
  under: number
}
export interface Region { id: number; name: string; country_id: number; country: string; leagues: number; clubs: number; others: number }
export interface LeagueCountry { id: number; code: string; without: number; leagues: number; used: number }
export interface LeaguesData { clubs: number; countries: LeagueCountry[]; leagues: League[]; regions: Region[] }
export interface ClubToAssign { id: string; name: string; crest: string | null; region_id: number | null; women: boolean; men: boolean }

export const clubsText = (count: number) => some(count, 'club', 'clubes')
export const leaguePlace = (l: { country: string; region: string | null }) => `${countryName(l.country)}${l.region ? `, ${l.region}` : ''}`
export function missingLeagues(d: LeaguesData): { title: string; detail: string; ready: LeagueCountry[]; empty: LeagueCountry[] } {
  const without = d.countries.filter((c) => c.without > 0).sort((a, b) => b.without - a.without || countryName(a.code).localeCompare(countryName(b.code), 'es'))
  const total = without.reduce((sum, c) => sum + c.without, 0)
  const ready = without.filter((c) => c.leagues > 0)
  const here = ready.reduce((sum, c) => sum + c.without, 0)
  return {
    ready, empty: without.filter((c) => c.leagues === 0),
    title: total === 0 ? 'Todos los clubes tienen liga' : d.clubs < MIN_CASES ? `A ${n(total)} de ${clubsText(d.clubs)} ${total === 1 ? 'le' : 'les'} falta la liga` : `Al ${percent(total, d.clubs)} de los clubes le falta la liga`,
    detail: total === 0 ? '' : `${n(total)} de ${n(d.clubs)}.${here === 0 ? '' : ` ${here === 1 ? '1 está en un país' : `${n(here)} están en países`} con ligas cargadas. Puedes asignarlas a varios clubes a la vez.`}`,
  }
}
/** Where its leagues are, when none is of the whole country: clubs elsewhere cannot take them. */
function onlyRegions(c: LeagueCountry, leagues: League[]): string {
  const here = leagues.filter((l) => l.country_id === c.id)
  if (here.length === 0 || here.some((l) => l.region == null)) return ''
  return ` Las ligas cargadas son de ${list([...new Set(here.map((l) => l.region!))].sort((a, b) => a.localeCompare(b, 'es')))}.`
}
export const countryNote = (c: LeagueCountry, leagues: League[]) => `${clubsText(c.without)} sin liga.${onlyRegions(c, leagues)}${c.leagues > 0 && c.used === 0 ? ` Hay ${some(c.leagues, 'liga', 'ligas')} y ningún club asignado.` : c.leagues === 0 ? ' Todavía no hay ligas cargadas.' : ''}`

/** The clubs that can take a league: those of its place, or without a region yet, with that part empty. */
export function canTake(clubs: ClubToAssign[], league: League, women: boolean, men: boolean): { /** Of the league's own place. */ here: ClubToAssign[]; /** Without a region: choosing one puts it in the league's. */ nowhere: ClubToAssign[]; elsewhere: number } {
  const free = clubs.filter((c) => (!women || !c.women) && (!men || !c.men))
  const here = free.filter((c) => c.region_id === league.region_id)
  const nowhere = league.region_id == null ? [] : free.filter((c) => c.region_id == null)
  return { here, nowhere, elsewhere: free.length - here.length - nowhere.length }
}
export const elsewhereText = (count: number, league: League) => `${count === 1 ? '1 club no aparece porque' : `${n(count)} clubes no aparecen porque`} ${league.region_id != null ? `${count === 1 ? 'es' : 'son'} de otra región.` : `${count === 1 ? 'tiene' : 'tienen'} una región, y esta liga es de todo el país.`}`
export const assignedText = (done: number, asked: number, league: string) => `${done === 0 ? 'Ningún club cambió.' : `Listo. ${clubsText(done)} en ${league}.`}${done < asked ? ` ${asked - done === 1 ? '1 quedó' : `${n(asked - done)} quedaron`} igual: ya ${asked - done === 1 ? 'tenía' : 'tenían'} liga o hay otro con el mismo nombre en esa región.` : ''}`

/** Why a league or region cannot be deleted. Null: nobody uses it. */
export function whyInUse(what: 'liga' | 'región', x: { clubs: number; others: number; leagues?: number }): string | null {
  const uses = [x.leagues ? some(x.leagues, 'liga', 'ligas') : null, x.clubs > 0 ? clubsText(x.clubs) : null, x.others > 0 ? some(x.others, 'perfil o búsqueda', 'perfiles o búsquedas') : null].filter((u): u is string => Boolean(u))
  return uses.length ? `No se puede eliminar porque esta ${what} tiene ${list(uses)}.` : null
}
export const placeError = (error: unknown) => (/already exists/i.test(error instanceof Error ? error.message : '') ? 'Ya hay una con ese nombre en ese lugar. No se guardó nada.' : 'No se pudo guardar. No cambió nada. Prueba otra vez.')

export const LISTS_EXPLAIN = {
  claims: make('Mirar primero', 'Los reclamos que conviene comprobar uno por uno.', 'El nombre de la cuenta y el del club se comparan sin las palabras que todos comparten, como "club" o "hockey". Aquí van los que no se parecen, los que todavía esperan el club y los de cuentas bloqueadas.'),
  taken: make('Mirar primero', 'Cuentas con el mismo nombre que un club que ya administra otra cuenta.', 'Se compara el nombre sin palabras como "club" o "hockey", en el mismo país. Inglaterra, Escocia, Gales, Irlanda del Norte y Reino Unido se comparan juntos.'),
  free: make('Listos para vincular', 'Cuentas cuyo club ya está en la lista y no lo administra nadie.', 'Al vincularlo, la cuenta pasa a administrar el club y toma sus ligas y su región.'),
  add: make('Para agregar', 'Cuentas cuyo club no está en la lista.', 'El club se crea con el nombre, el país y la foto de su perfil, y con las ligas que la cuenta ya eligió. Lo puedes corregir después.'),
  leagues: make('Para completar', 'Clubes que no tienen liga de mujeres ni de hombres.', 'Se cuentan por país. Asignar solo llena lo que está vacío: nunca cambia una liga que el club ya tiene.'),
}
