import { supabase } from '@/lib/supabase'

/** Reads and the one write of "Confirm your club". How the club gets there: lib/clubRegistrationLink. */

export interface CountryLeague { id: number; name: string; region: string | null }

/** Every league of the country, in the directory's order. */
export async function fetchCountryLeagues(countryId: number): Promise<CountryLeague[]> {
  const { data, error } = await supabase
    .from('world_leagues')
    .select('id, name, province:world_provinces(name)')
    .eq('country_id', countryId)
    .order('tier', { ascending: true, nullsFirst: false })
    .order('display_order', { ascending: true, nullsFirst: false })
    .order('name', { ascending: true })
    .returns<{ id: number; name: string; province: { name: string } | null }[]>()
  if (error) throw error
  return (data ?? []).map((l) => ({ id: l.id, name: l.name, region: l.province?.name ?? null }))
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
