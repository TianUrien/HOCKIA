type Leagues = { men: string | null | undefined; women: string | null | undefined }

/**
 * The league a role is played in: its own team's, never the other team's.
 * The club directory's league first, then the one on the club's profile. With
 * no team, or a mixed one, a name only when both teams share it or there is
 * just one.
 */
export function roleLeague(gender: string | null | undefined, directory: Leagues | null | undefined, profile: Leagues | null | undefined): string | null {
  const pick = (leagues: Leagues | null | undefined): string | null => {
    const men = leagues?.men?.trim() || null
    const women = leagues?.women?.trim() || null
    if (gender === 'Women' || gender === 'Girls') return women
    if (gender === 'Men' || gender === 'Boys') return men
    return men && women && men !== women ? null : women ?? men
  }
  return pick(directory) ?? pick(profile)
}
