import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'

/** What the recruiter screens read of a directory club a coach is linked to. */
export interface LinkedWorldClub {
  club_name: string | null
  avatar_url: string | null
  country_id: number | null
}

/**
 * The one read of a coach's linked directory club. Every screen that needs
 * its name, crest or country goes through here, so the cached row always has
 * the same shape: a second hook with the same key and a shorter column list
 * would leave a row with no country in the cache, and a role's place would be
 * decided as if the club had none.
 *
 * A failed read is an error, not "no club": `data` stays undefined and
 * `isError` is true, so a caller never mistakes it for a club with no country.
 * `data === null` means the read worked and there is no such club.
 */
export function useLinkedWorldClub(worldClubId: string | null | undefined) {
  return useQuery({
    queryKey: ['world-club-crest', worldClubId ?? null],
    enabled: !!worldClubId,
    staleTime: 10 * 60_000,
    retry: false,
    queryFn: async (): Promise<LinkedWorldClub | null> => {
      const { data, error } = await supabase.from('world_clubs').select('club_name, avatar_url, country_id').eq('id', worldClubId as string).maybeSingle()
      if (error) throw error
      return (data as LinkedWorldClub | null) ?? null
    },
  })
}
