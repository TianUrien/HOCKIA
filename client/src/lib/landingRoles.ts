import { supabase } from '@/lib/supabase'
import { tLanding } from '@/i18n/ns/landing'
import { positionLabel } from '@/lib/identity'

/**
 * The open opportunities on the public home page. They come from the
 * `public-opportunities` edge function, never from a browser select: the
 * function applies the test-account and hidden-publisher fences, and its
 * `logo_url` is always a club crest (a coach's photo is never returned).
 */

/** One opening of a club. */
export interface OpenRole { id: string; position: string | null; title: string | null; gender: string | null }

/** A club with openings in one city. `name` null = the API gave no club for it. */
export interface OpenClub {
  name: string | null
  crestUrl: string | null
  city: string | null
  /** What every opening of the club offers ("housing"), most useful first. */
  offers: string[]
  roles: OpenRole[]
}

export interface OpenCountry { name: string; total: number; clubs: OpenClub[] }

/** A club or a brand on Hockia: its name and its crest or logo. */
export interface Club { id: string; name: string; crestUrl: string }
export interface Community { clubs: Club[]; clubTotal: number; brands: Club[] }

export interface LandingRoles {
  /** Every open opportunity, not only the ones listed. */
  total: number
  /** Clubs with a name; the ones without are listed but not counted. */
  clubs: number
  /** Most openings first. */
  countries: OpenCountry[]
  /** False when the API holds more than it returned: then no country is claimed as the full count. */
  complete: boolean
}

/** The slice of the public API's opportunity object that a row uses. */
export type PublicOpportunity = {
  id?: string | null
  title?: string | null
  position?: string | null
  gender?: string | null
  benefits?: string[] | null
  location?: { city?: string | null; country?: string | null } | null
  club?: { name?: string | null; logo_url?: string | null } | null
}

/** The API's maximum: the country count needs every row. */
const FETCH_LIMIT = 100

/** What makes someone move, in the order it matters. The rest of the package is on the opportunity. */
const OFFERS = ['housing', 'flights', 'job', 'meals', 'car', 'visa']

/** The API substitutes this when the publisher has no name. Not a club. */
const UNKNOWN_CLUB = 'Unknown Club'

/** opportunity_gender → the team: "Women's", "Damas". */
export function teamTag(gender: string | null | undefined): string | null {
  switch (gender) {
    case 'Women': return tLanding('team.Women')
    case 'Men': return tLanding('team.Men')
    case 'Girls': return tLanding('team.Girls')
    case 'Boys': return tLanding('team.Boys')
    case 'Mixed': return tLanding('team.Mixed')
    default: return null
  }
}

const text = (value: string | null | undefined) => value?.trim() || null

/** Clubs write "Melbourne VIC" and "Melbourne": one city. */
const cityName = (value: string | null | undefined) => text(value)?.replace(/,?\s+(NSW|VIC|QLD|WA|SA|TAS|ACT|NT)$/, '') ?? null

/** Every opening under its club, every club under its country, in the API's order (newest first). */
export function groupRoles(rows: PublicOpportunity[]): OpenCountry[] {
  const countries = new Map<string, { total: number; clubs: Map<string, OpenClub> }>()
  for (const row of rows) {
    const country = text(row.location?.country)
    if (!row.id || !country) continue
    const named = text(row.club?.name)
    const name = named === UNKNOWN_CLUB ? null : named
    const city = cityName(row.location?.city)
    const group = countries.get(country) ?? { total: 0, clubs: new Map<string, OpenClub>() }
    countries.set(country, group)
    group.total++
    const key = `${name?.toLowerCase()}|${city?.toLowerCase()}`
    const offers = OFFERS.filter((o) => row.benefits?.includes(o))
    const club = group.clubs.get(key)
    const role = { id: row.id, position: text(row.position), title: text(row.title), gender: text(row.gender) }
    if (club) {
      club.roles.push(role)
      club.offers = club.offers.filter((o) => offers.includes(o))
    } else group.clubs.set(key, { name, crestUrl: name ? crest(text(row.club?.logo_url)) : null, city, offers, roles: [role] })
  }
  return [...countries]
    .map(([name, { total, clubs }]) => ({ name, total, clubs: [...clubs.values()].sort((a, b) => Number(!!b.crestUrl) - Number(!!a.crestUrl)) }))
    .sort((a, b) => b.total - a.total)
}

/** "Women's: Midfielder, Defender": one line per team, each position once (its newest opening). */
export function teamLines(roles: OpenRole[]): { team: string | null; roles: { id: string; label: string }[] }[] {
  const teams = new Map<string | null, Map<string, string>>()
  for (const role of roles) {
    const team = teamTag(role.gender)
    const label = positionLabel(role.position) ?? role.title ?? tLanding('open.untitled')
    const line = teams.get(team) ?? new Map<string, string>()
    if (!line.has(label)) line.set(label, role.id)
    teams.set(team, line)
  }
  return [...teams].map(([team, line]) => ({ team, roles: [...line].map(([label, id]) => ({ id, label })) }))
}

export async function fetchLandingRoles(): Promise<LandingRoles> {
  const { data, error } = await supabase.functions.invoke<{ data?: PublicOpportunity[]; meta?: { total?: number } }>(
    `public-opportunities?limit=${FETCH_LIMIT}`,
    { method: 'GET' },
  )
  if (error) throw error
  const rows = data?.data ?? []
  const total = data?.meta?.total ?? rows.length
  const countries = groupRoles(rows)
  const clubs = new Set(countries.flatMap((c) => c.clubs.map((club) => club.name?.toLowerCase())).filter(Boolean)).size
  return { total, clubs, countries, complete: rows.length >= total }
}

/**
 * Files a club or a brand uploaded where its crest goes, and that show people
 * or a building instead (one of them, girls). Never on the public home page.
 * By file, so the day they upload a crest it shows by itself.
 */
const NOT_A_CREST = ['avatar_1787552406048.jpg', 'avatar_1779192089074.jpg', 'brand-logo-1776781824758.webp']
const crest = (url: string | null | undefined) => (url && !NOT_A_CREST.some((file) => url.includes(file)) ? url : null)

/**
 * The clubs and brands of Hockia with their crests, latest active first. A
 * public read behind the table's own rules (hidden profiles are out), of
 * organisations only: no person is read. Hockia's own accounts are left out.
 */
export async function fetchCommunity(): Promise<Community> {
  const [clubs, brands] = await Promise.all([
    supabase.from('profiles').select('id, full_name, avatar_url').eq('role', 'club').eq('onboarding_completed', true).eq('is_test_account', false)
      .not('full_name', 'ilike', 'hockia%').order('last_active_at', { ascending: false, nullsFirst: false }).limit(200),
    supabase.rpc('get_brands', { p_limit: 30 }),
  ])
  if (clubs.error) throw clubs.error
  const list = (clubs.data ?? []).flatMap((c) => { const url = crest(c.avatar_url); const name = c.full_name?.trim(); return url && name ? [{ id: c.id, name, crestUrl: url }] : [] })
  const rows = (brands.data as { brands?: { id: string; name: string | null; logo_url: string | null }[] } | null)?.brands ?? []
  return {
    clubs: list,
    clubTotal: clubs.data?.length ?? 0,
    brands: rows.flatMap((b) => { const url = crest(b.logo_url); const name = b.name?.trim(); return url && name && !/^hockia/i.test(name) ? [{ id: b.id, name, crestUrl: url }] : [] }),
  }
}

/**
 * How many players are open to play, counted by the search every visitor can
 * use (`discover_profiles`): it leaves out hidden profiles, test accounts and
 * anyone under 18. Asked for zero rows, so only the number travels.
 */
export async function fetchPlayersOpen(): Promise<number> {
  const { data, error } = await supabase.rpc('discover_profiles', { p_roles: ['player'], p_availability: 'open_to_play', p_limit: 0 })
  if (error) throw error
  return Number((data as { total?: number } | null)?.total ?? 0)
}

/* ── Build-time copy ─────────────────────────────────────────────────────── */

/** Named for what it first held; the prerender script reads it by this name. */
type Baked = Partial<LandingRoles> & { players?: number; community?: Community }
type RolesWindow = Window & { __LANDING_ROLES__?: Baked; __PRERENDER__?: boolean }

const baked = (): Baked | undefined => (typeof window === 'undefined' ? undefined : (window as RolesWindow).__LANDING_ROLES__)

/** True inside the build-time browser (scripts/prerender-landing.mjs). */
export const isPrerendering = (): boolean => typeof window !== 'undefined' && (window as RolesWindow).__PRERENDER__ === true

/**
 * What the build painted into the static page. React starts from it, so what
 * the visitor is already looking at never blinks; the live read then replaces it.
 */
export function bakedRoles(): LandingRoles | null {
  const b = baked()
  return b && Array.isArray(b.countries) ? (b as LandingRoles) : null
}
export const bakedCommunity = (): Community | null => baked()?.community ?? null
export const bakedPlayers = (): number | null => baked()?.players ?? null

/** Hands what was read to the prerender script, which bakes it into the page. */
export function handOver(part: Baked): void {
  if (isPrerendering()) (window as RolesWindow).__LANDING_ROLES__ = { ...baked(), ...part }
}
