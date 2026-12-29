/**
 * Brand campaigns to look at (founder approved 2026-12-28): the row in Hoy and
 * the page "Campañas de marcas". Spanish only; pure functions with tests.
 */
import { countryName } from './people'
import { n, type AttentionRow } from './portal'

export type LookReason = 'new' | 'changed' | 'again'

export interface CampaignAlert {
  read_at: string
  waiting: number
  oldest: { title: string | null; brand: string; since: string; why: LookReason; visible: boolean } | null
}

export interface Campaign {
  id: string
  /** Sent back with "Está bien": nobody approves a text they did not see. */
  version: string
  /** What it promotes; null = the brand or its products. */
  kind: 'camp' | 'scholarship' | 'scholarship_advice' | null
  title: string | null
  body: string | null
  image_url: string | null
  link_url: string | null
  perk: string | null
  promo_code: string | null
  everywhere: boolean
  regions: string[]
  countries: string[]
  area: string | null
  roles: string[]
  starts_at: string | null
  ends_at: string | null
  since: string | null
  why: LookReason | null
  looked_at: string | null
  looked_by: string | null
  taken_down_at: string | null
  takedown_reason: string | null
  brand: string
  brand_slug: string | null
  brand_language: string | null
  brand_test: boolean
  first: boolean
}

export type CampaignTab = 'review' | 'live' | 'down'
export type CampaignsData = { read_at: string } & Record<CampaignTab, Campaign[]>

const HOUR = 3_600_000
const DAY = 24 * HOUR

/** "menos de una hora", "2 horas", "3 días". */
export function howLong(since: string, now: string): string {
  const ms = Math.max(0, new Date(now).getTime() - new Date(since).getTime())
  if (ms < HOUR) return 'menos de una hora'
  const [count, one, many] = ms < DAY ? [Math.floor(ms / HOUR), 'hora', 'horas'] : [Math.floor(ms / DAY), 'día', 'días']
  return `${n(count)} ${count === 1 ? one : many}`
}

/** Red in Hoy, and on the page, once it has waited more than 24 hours. */
export const waitedTooLong = (since: string | null, now: string) => since !== null && new Date(now).getTime() - new Date(since).getTime() > DAY

/** One row for all of them. Yellow; red once the oldest has waited more than 24 hours. */
export function campaignAttention(a: CampaignAlert): AttentionRow[] {
  if (a.waiting === 0 || !a.oldest) return []
  const o = a.oldest
  const ago = howLong(o.since, a.read_at)
  const one = a.waiting === 1
  const what = o.why === 'new' ? `hace ${ago}` : o.why === 'changed' ? `cambió hace ${ago}` : `volvió a publicarse hace ${ago}`
  return [{
    key: 'campaigns',
    tone: waitedTooLong(o.since, a.read_at) ? 'red' : 'yellow',
    title: !one ? `${n(a.waiting)} campañas de marcas por revisar` : o.why === 'new' ? '1 campaña nueva de una marca' : '1 campaña de una marca por revisar',
    detail: one
      ? `“${o.title ?? 'Sin título'}”, de ${o.brand}, ${what}.${o.visible ? ' Los miembros ya la ven.' : ''}`
      : `La más antigua es de hace ${ago}.`,
    action: 'Revisar',
    to: '/admin/offers',
  }]
}

const KIND = { camp: 'Camp', scholarship: 'Beca', scholarship_advice: 'Asesoría de becas' }
export const KINDS: Campaign['kind'][] = ['camp', 'scholarship', 'scholarship_advice', null]
export const kindText = (c: Pick<Campaign, 'kind'>) => (c.kind ? KIND[c.kind] : 'Marca o productos')

const REGION: Record<string, string> = {
  Europe: 'Europa', 'South America': 'Sudamérica', Oceania: 'Oceanía', Asia: 'Asia', Africa: 'África',
  'North America': 'Norteamérica', 'Central America': 'Centroamérica', Caribbean: 'el Caribe',
}
const ROLE: Record<string, string> = { player: 'Jugadores/as', coach: 'Entrenadores/as', club: 'Clubes', umpire: 'Árbitros/as' }

/** "y", or "e" before the sound i: "Reino Unido e Irlanda". */
const and = (next: string) => (/^h?i(?![aeou])/i.test(next.normalize('NFD').replace(/\p{M}/gu, '')) ? 'e' : 'y')
const join = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${and(names[names.length - 1])} ${names[names.length - 1]}`)

export function whereText(c: Pick<Campaign, 'everywhere' | 'regions' | 'countries' | 'area'>): string {
  const places = [...c.regions.map((r) => REGION[r] ?? r), ...c.countries.map(countryName)]
  const where = c.everywhere ? 'Todo el mundo' : places.length ? `Quienes viven en ${join(places)}` : 'Sin lugar elegido'
  return c.area ? `${where}, solo en ${c.area}` : where
}

export const whoText = (roles: string[]) => join(roles.map((r, i) => { const name = ROLE[r] ?? r; return i ? name.toLowerCase() : name })) || 'Sin roles elegidos'

const day = (iso: string, month = true) => new Intl.DateTimeFormat('es', { day: 'numeric', ...(month ? { month: 'long' } : {}), timeZone: 'UTC' }).format(new Date(iso))

/** "Del 5 al 19 de enero", "Del 28 de diciembre al 11 de enero". */
export function datesText(from: string | null, to: string | null): string {
  if (!from && !to) return 'Sin fechas'
  if (!to) return `Desde el ${day(from!)}, sin fecha de fin`
  if (!from) return `Hasta el ${day(to)}`
  const same = from.slice(0, 7) === to.slice(0, 7)
  return `Del ${day(from, !same)} al ${day(to)}`
}

/** What a tab lists. "Publicadas" is everything members can see now, so the ones to look at are in it too, first. */
export const campaignsIn = (data: CampaignsData, tab: CampaignTab): Campaign[] => (tab === 'live' ? [...data.review, ...data.live] : data[tab])

/** Whether it waits to be looked at decides its words and its buttons, whatever the tab. */
export const kindOf = (c: Campaign, tab: CampaignTab): CampaignTab => (c.why ? 'review' : tab)

/** What the page says about its state, next to the title. */
export function stateText(c: Campaign, listed: CampaignTab, now: string): string {
  const tab = kindOf(c, listed)
  if (tab === 'down') return c.taken_down_at ? `Quitada el ${day(c.taken_down_at)}` : 'Quitada'
  if (tab === 'live') {
    if (c.looked_at) return `Revisada el ${day(c.looked_at)}${c.looked_by ? ` por ${c.looked_by}` : ''}`
    return c.brand_slug === 'hockia' ? 'Es de Hockia' : c.brand_test ? 'Es de una cuenta de prueba' : 'Publicada'
  }
  const ago = c.since ? `hace ${howLong(c.since, now)}` : ''
  return c.why === 'changed' ? `Cambió ${ago}` : c.why === 'again' ? `Volvió a publicarse ${ago}` : `Sin revisar, publicada ${ago}`
}

export const CHECKS = ['Que el tipo sea el correcto', 'Que diga el precio total', 'Que sea para mayores de 18', 'Que no prometa lugar, contrato, beca ni visa', 'Que no cobre por conseguir club']
export const checksFor = (c: Pick<Campaign, 'kind'>) => (c.kind === 'scholarship_advice' ? [...CHECKS, 'Que haya respondido por escrito las preguntas de Legal'] : CHECKS)

/** Each fills the box with a sentence the brand can act on, in the brand's language. */
export const TAKEDOWN_REASONS: { label: string; en: string; es: string }[] = [
  { label: 'Dice algo que no se puede comprobar', en: 'Please remove claims we can’t check, like "best" or "cheapest". Say exactly what members get, then publish again.', es: 'Quita las afirmaciones que no podemos comprobar, como "el mejor" o "el más barato". Di exactamente qué recibe cada persona y vuelve a publicarla.' },
  { label: 'El enlace no abre', en: 'The link doesn’t open or doesn’t match the campaign. Please fix it and publish again.', es: 'El enlace no abre o no corresponde a la campaña. Corrígelo y vuelve a publicarla.' },
  { label: 'Elige por nacionalidad', en: 'Campaigns can reach members only by where they live, never by nationality. Please change it and publish again.', es: 'Las campañas llegan a las personas según dónde viven, nunca por su nacionalidad. Cámbiala y vuelve a publicarla.' },
  { label: 'Categoría no permitida', en: 'This category isn’t allowed on Hockia (for example betting, alcohol or tobacco).', es: 'Esta categoría no está permitida en Hockia (por ejemplo, apuestas, alcohol o tabaco).' },
  { label: 'Es para menores de 18', en: 'Campaigns on Hockia are for adults only. Please change it so it isn’t aimed at under-18s.', es: 'Las campañas en Hockia son solo para mayores de 18 años. Cámbiala para que no esté dirigida a menores.' },
  { label: 'La foto tiene texto', en: 'Please use a real photo of the product or service, without text on the image, then publish again.', es: 'Usa una foto real del producto o servicio, sin texto en la imagen, y vuelve a publicarla.' },
]

export const reasonFor = (label: string, language: string | null) => {
  const reason = TAKEDOWN_REASONS.find((r) => r.label === label)
  return reason ? (language === 'es' ? reason.es : reason.en) : ''
}

/** Only a web address opens; anything else is shown as text. */
export function webAddress(link: string | null): { href: string; text: string } | null {
  if (!link) return null
  try {
    const url = new URL(link)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    return { href: url.href, text: url.host + url.pathname.replace(/\/$/, '') }
  } catch { return null }
}
