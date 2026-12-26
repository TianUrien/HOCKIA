/**
 * Clubes, two clubs that look like the same one: the words of the page and of
 * the question before merging. Server: 20270105100000_admin_merge_clubs.sql.
 */
import type { Explanation } from '../components/portal/PortalParts'
import { some } from './clubsPage'
import { countryName } from './people'
import { n } from './portal'

export interface PairClub {
  id: string; name: string; country: string; region: string | null; crest: string | null; owned: boolean; women: string | null; men: string | null
  /** Every profile that chose it: all of them move. */
  profiles: number
}
export interface ClubPair { a: PairClub; b: PairClub }
export interface ClubPairs { pairs: ClubPair[]; apart: ClubPair[] }
interface PlanLeague { name: string | null; from: 'kept' | 'other' | null }
export interface MergePlan {
  block?: string
  /** What the two disagree on, and has to be chosen. */
  choose: 'country' | 'region' | null
  /** The club whose country and region stay. */
  place: string
  women: PlanLeague; men: PlanLeague
  lost: { name: string; region: string | null; country: string }[]
  /** The account that runs it gets other leagues or another region. */
  account: boolean
  owned: boolean
  crest: 'takes' | 'two' | null
  counts: { profiles: number; careers: number; opportunities: number }
}

export const pairKey = (p: ClubPair) => `${p.a.id}:${p.b.id}`
export const profilesText = (count: number) => some(count, 'perfil', 'perfiles')

/** "a y b"; before the sound of an i, "a e i". */
const both = (a: string, b: string) => `${a} ${/^h?i(?![eaou])/i.test(b) ? 'e' : 'y'} ${b}`
/** "Inglaterra y Reino Unido", "Australia, Victoria". */
export function placeLine({ a, b }: ClubPair): string {
  if (a.country !== b.country) return both(countryName(a.country), countryName(b.country))
  const regions = [...new Set([a.region, b.region].filter(Boolean))]
  return [countryName(a.country), regions.length === 2 ? both(regions[0]!, regions[1]!) : regions[0]].filter(Boolean).join(', ')
}
/** What tells one from the other. */
export function clubLine(club: PairClub, { a, b }: ClubPair): string {
  const place = a.country !== b.country ? `${countryName(club.country)}. ` : a.region !== b.region ? `${club.region ?? 'Sin región'}. ` : ''
  const leagues = club.women || club.men
  return `${place}${profilesText(club.profiles)}. ${club.owned ? `Reclamado${leagues ? ' y con ligas' : ''}` : `Sin reclamar${leagues ? ', con ligas' : ''}`}`
}
/** The one with an account; without one, the one with more people. Null: the admin says. */
export function suggested({ a, b }: ClubPair): string | null {
  if (a.owned || b.owned) return a.owned && b.owned ? null : a.owned ? a.id : b.id
  return a.profiles === b.profiles ? null : a.profiles > b.profiles ? a.id : b.id
}
export function pairsTitle(pairs: ClubPair[]): string {
  const one = pairs.filter((p) => p.a.owned !== p.b.owned).length
  if (pairs.length === 0) return 'Ningún club parece repetido'
  return one === 0 ? 'Elige cuál queda en cada par' : `En ${one === 1 ? '1 par' : `${n(one)} pares`}, uno de los dos ya está reclamado: queda ese`
}
export const pairsIntro = (count: number) => (count === 0 ? 'Aquí aparecen los clubes con un nombre igual o muy parecido.'
  : `${count === 1 ? '1 par' : `${n(count)} pares`} con un nombre igual o muy parecido. Elige cuál queda y únelos, o marca que no son el mismo.`)

/** Which one goes: there is no button to take it back. */
export function goneText(kept: PairClub, gone: PairClub): string {
  if (kept.name.trim().toLowerCase() !== gone.name.trim().toLowerCase()) return `Todo lo de ${gone.name} pasa a este.`
  const where = kept.country !== gone.country ? countryName(gone.country) : gone.region
  return where ? `Todo lo del club de ${where} pasa a este.` : 'Todo lo del club sin región pasa a este.'
}
/** Null: nothing to say, the leagues that are lost say it. */
export function leaguesText(plan: MergePlan, kept: PairClub): string | null {
  const got = [plan.women, plan.men].filter((l) => l.from)
  if (got.length === 0) return plan.lost.length ? null : 'Ninguno de los dos tiene ligas cargadas.'
  if (got.every((l) => l.from === 'kept')) return 'Quedan las de este club.'
  if (!kept.women && !kept.men) return 'Este club no tiene: toma las del otro.'
  return got.every((l) => l.from === 'other') && got.length === 2 ? 'Las dos las toma del otro.' : `La de ${plan.women.from === 'other' ? 'mujeres' : 'hombres'} la toma del otro.`
}
export const lostText = (l: MergePlan['lost'][number]) => `${l.name} no se guarda, porque es de ${l.region ?? countryName(l.country)}.`
export const crestText = (plan: MergePlan) => (plan.crest === 'takes' ? `Toma el escudo del otro club.${plan.owned ? ' La foto de la cuenta no cambia.' : ''}`
  : plan.crest === 'two' ? 'Queda el de este club. El otro se borra a los 12 meses.' : null)

export function mergeBlock(block: string | undefined): string {
  if (block === 'both_owned') return 'Los dos tienen cuenta. Quítale el club a una de las dos antes de unirlos.'
  if (block === 'name_taken') return 'Ya hay otro club con ese nombre en ese país y esa región. No se unieron.'
  return 'Uno de los dos cambió desde que abriste la página. Vuelve a cargarla y míralos otra vez.'
}
export const mergedText = (kept: string, c: MergePlan['counts']) => {
  const moved = [c.profiles > 0 && profilesText(c.profiles), c.careers > 0 && some(c.careers, 'trayectoria', 'trayectorias'), c.opportunities > 0 && some(c.opportunities, 'oportunidad', 'oportunidades')].filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' y $1')
  return `Listo. ${kept} queda como un solo club.${moved ? ` Se pasaron ${moved}.` : ''}`
}
export const PAIRS_EXPLAIN: Explanation = { title: 'Pares para comparar', parts: [
  ['Qué mide', 'Clubes que pueden estar dos veces en el directorio.'],
  ['Cómo se calcula', 'Se comparan los nombres del mismo país sin las palabras que todos comparten, como "club" o "hockey". Inglaterra, Escocia, Gales, Irlanda del Norte y Reino Unido se comparan juntos.'],
  ['Qué son los perfiles', 'Cuenta a todos los que eligieron ese club, también cuentas bloqueadas o de prueba, porque todas se mueven.'],
] }
