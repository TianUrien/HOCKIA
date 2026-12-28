import { supabase } from '@/lib/supabase'

/** Reads and the one write of "Confirm your club". How the club gets there: lib/clubRegistrationLink. */

export interface CountryLeague { id: number; name: string; region: string | null }

/**
 * The leagues a club can play in, in the directory's order: those of its
 * country and, when the club has a region, none of another region
 * (world_league_fits on the server). A regional league can lack its own
 * country, so the country's regions are asked for too.
 */
export async function fetchLeaguesForClub(club: { countryId: number; provinceId: number | null }): Promise<CountryLeague[]> {
  const regions = await supabase.from('world_provinces').select('id, name').eq('country_id', club.countryId)
  if (regions.error) throw regions.error
  const names = new Map((regions.data ?? []).map((r) => [r.id, r.name]))
  const query = supabase.from('world_leagues').select('id, name, province_id')
  const { data, error } = await (names.size > 0
    ? query.or(`country_id.eq.${club.countryId},province_id.in.(${[...names.keys()].join(',')})`)
    : query.eq('country_id', club.countryId))
    .order('tier', { ascending: true, nullsFirst: false })
    .order('display_order', { ascending: true, nullsFirst: false })
    .order('name', { ascending: true })
  if (error) throw error
  return (data ?? [])
    .filter((l) => l.province_id === null || club.provinceId === null || l.province_id === club.provinceId)
    .map((l) => ({ id: l.id, name: l.name, region: (l.province_id !== null && names.get(l.province_id)) || null }))
}

/** 'taken': someone registered it in the meantime. */
export async function registerClub(input: { clubId: string; profileId: string; womenLeagueId: number | null; menLeagueId: number | null }): Promise<'done' | 'taken'> {
  // The leagues always go: the function writes what it gets, so a missing one empties it.
  const { data, error } = await supabase.rpc('claim_world_club', {
    p_world_club_id: input.clubId,
    p_profile_id: input.profileId,
    p_men_league_id: input.menLeagueId ?? undefined,
    p_women_league_id: input.womenLeagueId ?? undefined,
  })
  if (error) throw error
  const result = data as { success?: boolean; error?: string } | null
  if (result?.success) return 'done'
  if (/already been claimed/i.test(result?.error ?? '')) return 'taken'
  throw new Error(result?.error || 'claim_world_club refused')
}
