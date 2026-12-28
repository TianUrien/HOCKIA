import { supabase } from '@/lib/supabase'

/**
 * World: countries, leagues and clubs of the public directory. One path
 * everywhere: country, league, club (design 2026-12-19, page 34). Regions are
 * section labels of the country, not pages.
 *
 * A club is "on Hockia" only while the profile that claimed it can be read by
 * this viewer: row security leaves a hidden profile out, and then the copy of
 * its crest is left out too.
 */
export type WorldCategory = 'women' | 'men'

export interface WorldCountry { id: number; code: string; name: string; flag: string | null; clubs: number; leagues: number }
export interface WorldLeague { id: number; name: string; provinceId: number | null; women: number; men: number }
export interface WorldRegion { id: number; name: string; slug: string }
export interface WorldClub {
  id: string
  name: string
  crest: string | null
  womenLeagueId: number | null
  menLeagueId: number | null
  countryId: number | null
  provinceId: number | null
  /** The profile to open; null when the club is not on Hockia. */
  profile: { id: string; username: string | null } | null
  /** An account registered it, also when that account cannot be read by this viewer. */
  claimed: boolean
  openOpportunities: number
}

export interface WorldCountryDetail { country: WorldCountry; regions: WorldRegion[]; leagues: WorldLeague[]; unplaced: WorldClub[] }
export type WorldCountryResult =
  | ({ kind: 'country' } & WorldCountryDetail)
  /** A real country with nothing in the directory yet. */
  | { kind: 'empty'; name: string; code: string }
  | { kind: 'redirect'; code: string }
  | { kind: 'unknown' }

interface ClubRow {
  id: string
  club_name: string
  avatar_url: string | null
  country_id: number | null
  province_id: number | null
  men_league_id: number | null
  women_league_id: number | null
  claimed_profile_id: string | null
  claimed_profile: { id: string; username: string | null; avatar_url: string | null } | null
}

const CLUB_COLUMNS =
  'id, club_name, avatar_url, country_id, province_id, men_league_id, women_league_id, claimed_profile_id, claimed_profile:profiles!world_clubs_claimed_profile_id_fkey(id, username, avatar_url)'

function toClub(row: ClubRow): WorldClub {
  const hiddenClaimant = Boolean(row.claimed_profile_id) && !row.claimed_profile
  return {
    id: row.id,
    name: row.club_name,
    crest: row.claimed_profile?.avatar_url ?? (hiddenClaimant ? null : row.avatar_url),
    womenLeagueId: row.women_league_id,
    menLeagueId: row.men_league_id,
    countryId: row.country_id,
    provinceId: row.province_id ?? null,
    profile: row.claimed_profile ? { id: row.claimed_profile.id, username: row.claimed_profile.username } : null,
    claimed: Boolean(row.claimed_profile_id),
    openOpportunities: 0,
  }
}

/**
 * Adds how many open opportunities each club on Hockia has. The line is an
 * extra: if it cannot be read, the list shows without it.
 *
 * Row security already hides the opportunities of hidden and blocked clubs,
 * with one exception: a member keeps reading one they applied to after a
 * block. So a signed-in viewer asks the same fence again for each club.
 */
export async function withOpenOpportunities(clubs: WorldClub[], signedIn: boolean): Promise<WorldClub[]> {
  const ids = clubs.flatMap((c) => (c.profile ? [c.profile.id] : []))
  if (ids.length === 0) return clubs
  const { data, error } = await supabase.from('opportunities').select('club_id').eq('status', 'open').in('club_id', ids)
  if (error || !data) return clubs
  const counts = new Map<string, number>()
  for (const row of data) counts.set(row.club_id, (counts.get(row.club_id) ?? 0) + 1)
  if (signedIn) {
    await Promise.all([...counts.keys()].map(async (id) => {
      const { data: allowed } = await supabase.rpc('viewer_can_view_open_opportunity', { p_club_id: id })
      if (allowed !== true) counts.delete(id)
    }))
  }
  return clubs.map((c) => ({ ...c, openOpportunities: c.profile ? counts.get(c.profile.id) ?? 0 : 0 }))
}

/** Teams a league has in each category. */
export function countTeams(clubs: Pick<WorldClub, 'womenLeagueId' | 'menLeagueId'>[], leagueId: number): { women: number; men: number } {
  return {
    women: clubs.filter((c) => c.womenLeagueId === leagueId).length,
    men: clubs.filter((c) => c.menLeagueId === leagueId).length,
  }
}

export const byName = (language: string) => (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, language, { sensitivity: 'base', numeric: true })

/** Clubs on Hockia first, each half A to Z. */
export function splitClubs(clubs: WorldClub[], language: string): { onHockia: WorldClub[]; others: WorldClub[] } {
  const sorted = [...clubs].sort(byName(language))
  return { onHockia: sorted.filter((c) => c.profile), others: sorted.filter((c) => !c.profile) }
}

/** Where a club row goes: its profile, or its own page in World. Never nowhere. */
export function worldClubPath(club: Pick<WorldClub, 'id' | 'profile'>): string {
  if (!club.profile) return `/world/clubs/${club.id}`
  return club.profile.username ? `/clubs/${club.profile.username}` : `/clubs/id/${club.profile.id}`
}

export function worldLeaguePath(countryCode: string, leagueId: number | string, category?: WorldCategory): string {
  return `/world/${countryCode.toLowerCase()}/leagues/${leagueId}${category ? `?gender=${category}` : ''}`
}

/**
 * Links from before the redesign: a region had its own page, and the league or
 * club to show travelled in the query. Null when the address is already new.
 */
export function legacyWorldTarget(countryCode: string, region: string | undefined, search: string): string | null {
  const params = new URLSearchParams(search)
  const league = params.get('league')
  if (league && /^\d+$/.test(league)) return worldLeaguePath(countryCode, league, params.get('gender') === 'men' ? 'men' : undefined)
  const club = params.get('club')
  if (club) return `/world/clubs/${encodeURIComponent(club)}`
  return region ? `/world/${countryCode}?region=${encodeURIComponent(region)}` : null
}

/** The league opens on the member's own category, when their profile has just one. */
export function memberCategory(profile: { role?: string | null; playing_category?: string | null; coaching_categories?: string[] | null } | null | undefined): WorldCategory | null {
  const own = profile?.role === 'player' ? profile.playing_category : profile?.role === 'coach' && profile.coaching_categories?.length === 1 ? profile.coaching_categories[0] : null
  if (own === 'adult_men' || own === 'boys') return 'men'
  if (own === 'adult_women' || own === 'girls') return 'women'
  return null
}

interface CountryRow { country_id: number | null; country_code: string | null; country_name: string | null; flag_emoji: string | null; total_clubs: number | null; total_leagues: number | null }
const toCountry = (row: CountryRow): WorldCountry => ({
  id: row.country_id ?? 0, code: row.country_code ?? '', name: row.country_name ?? '', flag: row.flag_emoji, clubs: row.total_clubs ?? 0, leagues: row.total_leagues ?? 0,
})

export async function fetchWorldCountries(): Promise<WorldCountry[]> {
  const { data, error } = await supabase.from('world_countries_with_directory').select('country_id, country_code, country_name, flag_emoji, total_clubs, total_leagues')
  if (error) throw error
  return (data ?? []).filter((row) => row.country_id && row.country_code).map(toCountry)
}

export async function fetchWorldCountry(slugRaw: string, signedIn: boolean): Promise<WorldCountryResult> {
  const slug = slugRaw.trim()
  const { data: row, error } = await supabase
    .from('world_countries_with_directory')
    .select('country_id, country_code, country_name, flag_emoji, total_clubs, total_leagues')
    .eq('country_code', slug.toUpperCase())
    .maybeSingle()
  if (error) throw error
  if (!row) {
    // A name instead of a code (/world/argentina), then a country we have nothing for yet.
    if (slug.length > 2) {
      const named = await supabase.from('countries').select('code').ilike('name', slug.replace(/-/g, ' ')).maybeSingle()
      if (named.error) throw named.error
      if (named.data?.code) return { kind: 'redirect', code: named.data.code.toLowerCase() }
    }
    const known = await supabase.from('countries').select('code, name').eq('code', slug.toUpperCase()).maybeSingle()
    if (known.error) throw known.error
    return known.data ? { kind: 'empty', name: known.data.name, code: known.data.code } : { kind: 'unknown' }
  }
  const country = toCountry(row)

  const provinces = await supabase.from('world_provinces').select('id, name, slug').eq('country_id', country.id)
  if (provinces.error) throw provinces.error
  const regions: WorldRegion[] = provinces.data ?? []
  // A regional league may carry its region alone, without the country.
  const leagueQuery = supabase.from('world_leagues').select('id, name, province_id')
  const leagueRes = await (regions.length > 0
    ? leagueQuery.or(`country_id.eq.${country.id},province_id.in.(${regions.map((r) => r.id).join(',')})`)
    : leagueQuery.eq('country_id', country.id)
  ).order('tier').order('display_order').order('name')
  if (leagueRes.error) throw leagueRes.error
  const ids = (leagueRes.data ?? []).map((l) => l.id)

  // The country's clubs, plus any club listed in one of its leagues: the count
  // on a league's row and the league's own list come from the same clubs.
  const inLeagues = ids.length > 0 ? `,women_league_id.in.(${ids.join(',')}),men_league_id.in.(${ids.join(',')})` : ''
  const clubRes = await supabase.from('world_clubs').select(CLUB_COLUMNS).or(`country_id.eq.${country.id}${inLeagues}`).returns<ClubRow[]>()
  if (clubRes.error) throw clubRes.error
  const clubs = (clubRes.data ?? []).map(toClub)
  const listed = new Set(ids)
  const isListed = (id: number | null) => id !== null && listed.has(id)
  const unplaced = clubs.filter((c) => c.countryId === country.id && !isListed(c.womenLeagueId) && !isListed(c.menLeagueId))
  return {
    kind: 'country',
    country,
    regions,
    leagues: (leagueRes.data ?? []).map((l) => ({ id: l.id, name: l.name, provinceId: l.province_id, ...countTeams(clubs, l.id) })),
    unplaced: await withOpenOpportunities(unplaced, signedIn),
  }
}

/** The data keeps national leagues under a region called "National". It groups them on the country page; it is not a place. */
const placeRegion = (name: string | null | undefined): string | null => (!name || name === 'National' ? null : name)

export interface WorldLeagueDetail { id: number; name: string; region: string | null; country: { code: string; name: string } | null; clubs: WorldClub[] }

export async function fetchWorldLeague(id: number, signedIn: boolean): Promise<WorldLeagueDetail | null> {
  const league = await supabase.from('world_leagues').select('id, name, country_id, province_id').eq('id', id).maybeSingle()
  if (league.error) throw league.error
  if (!league.data) return null
  const region = league.data.province_id
    ? (await supabase.from('world_provinces').select('name, country_id').eq('id', league.data.province_id).maybeSingle()).data
    : null
  const countryId = league.data.country_id ?? region?.country_id ?? null
  const [country, clubs] = await Promise.all([
    countryId ? supabase.from('countries').select('code, name').eq('id', countryId).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from('world_clubs').select(CLUB_COLUMNS).or(`women_league_id.eq.${id},men_league_id.eq.${id}`).returns<ClubRow[]>(),
  ])
  if (clubs.error) throw clubs.error
  return { id, name: league.data.name, region: placeRegion(region?.name), country: country.data, clubs: await withOpenOpportunities((clubs.data ?? []).map(toClub), signedIn) }
}

export interface WorldClubDetail {
  club: WorldClub
  country: { code: string; name: string; flag: string | null } | null
  leagues: { id: number; name: string; category: WorldCategory; region: string | null }[]
}

/** Players and coaches who say they are at this club. Row security leaves hidden members out. */
export async function fetchClubMemberCount(clubId: string): Promise<number> {
  const { count, error } = await supabase
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    .eq('current_world_club_id', clubId)
    .in('role', ['player', 'coach'])
    .eq('onboarding_completed', true)
    .not('is_test_account', 'is', true)
  if (error) throw error
  return count ?? 0
}

export async function fetchWorldClub(id: string): Promise<WorldClubDetail | null> {
  // Not an id: the database would answer with an error, not "no such club".
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return null
  const { data, error } = await supabase.from('world_clubs').select(CLUB_COLUMNS).eq('id', id).maybeSingle().returns<ClubRow | null>()
  if (error) throw error
  if (!data) {
    // Merged with another one: the old link opens the club that stayed.
    const { data: moved } = await supabase.from('world_club_redirects').select('club_id').eq('old_id', id).maybeSingle()
    return moved ? fetchWorldClub(moved.club_id) : null
  }
  const club = toClub(data)
  const ids = [club.womenLeagueId, club.menLeagueId].filter((v): v is number => v !== null)
  const [country, leagues] = await Promise.all([
    club.countryId ? supabase.from('countries').select('code, name, flag_emoji').eq('id', club.countryId).maybeSingle() : Promise.resolve({ data: null }),
    ids.length > 0 ? supabase.from('world_leagues').select('id, name, province_id').in('id', ids) : Promise.resolve({ data: [] as { id: number; name: string; province_id: number | null }[] }),
  ])
  const provinceIds = (leagues.data ?? []).map((l) => l.province_id).filter((v): v is number => v !== null)
  // Two leagues of a country can share a name (Premier League): the region tells them apart.
  const regions = provinceIds.length > 0 ? (await supabase.from('world_provinces').select('id, name').in('id', provinceIds)).data ?? [] : []
  const rows = [
    { id: club.womenLeagueId, category: 'women' as const },
    { id: club.menLeagueId, category: 'men' as const },
  ].flatMap(({ id: leagueId, category }) => {
    const league = leagues.data?.find((l) => l.id === leagueId)
    return league ? [{ id: league.id, name: league.name, category, region: placeRegion(regions.find((r) => r.id === league.province_id)?.name) }] : []
  })
  return { club, country: country.data ? { code: country.data.code, name: country.data.name, flag: country.data.flag_emoji } : null, leagues: rows }
}

export interface WorldClubHit extends WorldClub { countryName: string }

/** Clubs by name (the directory's own search), each with the profile to open. */
export async function searchWorldClubs(query: string): Promise<WorldClubHit[]> {
  const { data, error } = await supabase.rpc('search_world_clubs', { p_query: query, p_limit: 20 })
  if (error) throw error
  const hits = data ?? []
  if (hits.length === 0) return []
  const rows = await supabase.from('world_clubs').select(CLUB_COLUMNS).in('id', hits.map((h) => h.id)).returns<ClubRow[]>()
  if (rows.error) throw rows.error
  const byId = new Map((rows.data ?? []).map((row) => [row.id, toClub(row)]))
  return hits.flatMap((hit) => {
    const club = byId.get(hit.id)
    return club ? [{ ...club, countryName: hit.country_name }] : []
  })
}
