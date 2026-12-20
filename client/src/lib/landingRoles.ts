import { supabase } from '@/lib/supabase'
import { intlLocale, isEnglish } from '@/i18n/format'
import { countryLabel } from '@/i18n/countryNames'
import { tLanding } from '@/i18n/ns/landing'
import { positionLabel } from '@/lib/identity'

/**
 * The open opportunities on the public home page. They come from the
 * `public-opportunities` edge function, never from a browser select: the
 * function applies the test-account and hidden-publisher fences, and its
 * `logo_url` is always a club crest (a coach's photo is never returned).
 */

/** The facts of one opportunity. `roleText` words them in the page's language. */
export interface LandingRole {
  id: string
  clubName: string
  crestUrl: string | null
  position: string | null
  title: string | null
  gender: string | null
  city: string | null
  country: string | null
  startDate: string | null
}

export interface LandingRoles {
  roles: LandingRole[]
  /** Every open opportunity, not only the ones listed. */
  total: number
  /** Countries they are in; null when not every row was read. */
  countries: number | null
}

/** The slice of the public API's opportunity object that a row uses. */
export type PublicOpportunity = {
  id?: string | null
  title?: string | null
  position?: string | null
  gender?: string | null
  start_date?: string | null
  location?: { city?: string | null; country?: string | null } | null
  club?: { name?: string | null; logo_url?: string | null } | null
}

/** The API's maximum: the country count needs every row. */
const FETCH_LIMIT = 100
const LISTED = 6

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

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "2027-02-15" → "Feb 2027". Read as text, so no time zone moves the month. */
export function startMonth(date: string | null | undefined, now = new Date()): string | null {
  const m = /^(\d{4})-(\d{2})/.exec(date ?? '')
  if (!m || !MONTHS[+m[2] - 1]) return null
  const past = +m[1] < now.getFullYear() || (+m[1] === now.getFullYear() && +m[2] < now.getMonth() + 1)
  if (past) return null
  const month = isEnglish() ? MONTHS[+m[2] - 1] : new Intl.DateTimeFormat(intlLocale(), { month: 'short' }).format(new Date(+m[1], +m[2] - 1, 1))
  return `${month} ${m[1]}`
}

/** What a row says, in the active language. */
export function roleText(role: LandingRole): { position: string; detail: string; starts: string | null } {
  return {
    position: positionLabel(role.position) ?? role.title ?? tLanding('open.untitled'),
    detail: [teamTag(role.gender), role.city, countryLabel(role.country)].filter(Boolean).join(', '),
    starts: startMonth(role.startDate),
  }
}

const text = (value: string | null | undefined) => value?.trim() || null

function toRole(row: PublicOpportunity): LandingRole | null {
  const clubName = text(row.club?.name)
  if (!row.id || !clubName || clubName === UNKNOWN_CLUB) return null
  return {
    id: row.id,
    clubName,
    crestUrl: text(row.club?.logo_url),
    position: text(row.position),
    title: text(row.title),
    gender: text(row.gender),
    city: text(row.location?.city),
    country: text(row.location?.country),
    startDate: text(row.start_date),
  }
}

/**
 * Six rows that show the reach of the network: one club per country first, then
 * more clubs, always newest first and never the same club twice. Of a club's
 * several openings, the position listed least so far. Crested clubs go first.
 */
export function pickRoles(rows: PublicOpportunity[]): LandingRole[] {
  const clubs = new Map<string, { country: string; crest: boolean; roles: LandingRole[] }>()
  for (const row of rows) {
    const role = toRole(row)
    if (!role) continue
    const key = role.clubName.toLowerCase()
    const club = clubs.get(key) ?? { country: role.country ?? '', crest: !!role.crestUrl, roles: [] }
    club.roles.push(role)
    clubs.set(key, club)
  }
  const all = [...clubs.values()].sort((a, b) => Number(b.crest) - Number(a.crest))
  const seen = new Set<string>()
  const firsts = all.filter((c) => c.country && !seen.has(c.country) && seen.add(c.country))
  const chosen = [...firsts, ...all.filter((c) => !firsts.includes(c))].slice(0, LISTED)
  const used = new Map<string | null, number>()
  return chosen.map(({ roles }) => {
    const count = (r: LandingRole) => used.get(r.position) ?? 0
    const pick = roles.reduce((best, r) => (count(r) < count(best) ? r : best))
    used.set(pick.position, count(pick) + 1)
    return pick
  })
}

export async function fetchLandingRoles(): Promise<LandingRoles> {
  const { data, error } = await supabase.functions.invoke<{ data?: PublicOpportunity[]; meta?: { total?: number } }>(
    `public-opportunities?limit=${FETCH_LIMIT}`,
    { method: 'GET' },
  )
  if (error) throw error
  const rows = data?.data ?? []
  const total = data?.meta?.total ?? rows.length
  const countries = new Set(rows.map((r) => r.location?.country?.trim()).filter(Boolean)).size
  return { total, roles: pickRoles(rows), countries: rows.length >= total && countries > 0 ? countries : null }
}

/* ── Build-time copy ─────────────────────────────────────────────────────── */

type RolesWindow = Window & { __LANDING_ROLES__?: LandingRoles; __PRERENDER__?: boolean }

/** True inside the build-time browser (scripts/prerender-landing.mjs). */
export const isPrerendering = (): boolean => typeof window !== 'undefined' && (window as RolesWindow).__PRERENDER__ === true

/**
 * The list baked into the static page. React starts from it, so what the
 * visitor is already looking at never blinks; the live read then replaces it.
 */
export function bakedRoles(): LandingRoles | null {
  const baked = typeof window === 'undefined' ? undefined : (window as RolesWindow).__LANDING_ROLES__
  return baked && Array.isArray(baked.roles) ? baked : null
}

/** Hands the list to the prerender script, which bakes it into the page. */
export function handOverRoles(roles: LandingRoles): void {
  if (isPrerendering()) (window as RolesWindow).__LANDING_ROLES__ = roles
}
