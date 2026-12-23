/**
 * Who a new opening reaches (slice 1 of "fewer, better notifications",
 * founder 2026-12-23). The rule itself lives in SQL, in
 * public.opportunity_audience_tier, and is read by both the trigger that
 * writes Activity rows and by notify-vacancy, so push and email cannot differ.
 *
 *   match      main or second position fits: Activity row, push and email
 *   same_team  same team, another outfield position: Activity row only
 */
export type AudienceTier = 'match' | 'same_team'

/** A 'same_team' Activity row carries metadata.quiet: it shows in the app and sends no push. */
export function isInAppOnly(metadata: Record<string, unknown> | null | undefined): boolean {
  return metadata?.quiet === true
}

const PAGE = 1000

type Rpc = (fn: string, args: Record<string, unknown>) => {
  order: (column: string, opts: { ascending: boolean }) => {
    range: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>
  }
}

/**
 * The ids the opening's email goes to: tier 'match' only. Read in pages,
 * because PostgREST caps one answer at 1,000 rows. An error returns null: the
 * caller must not fall back to "everyone".
 */
export async function fetchEmailAudience(
  client: { rpc: unknown },
  opportunityId: string,
): Promise<{ ids: Set<string>; error: null } | { ids: null; error: string }> {
  const rpc = (client.rpc as Rpc).bind(client)
  const ids = new Set<string>()
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await rpc('opportunity_audience', { p_opportunity_id: opportunityId })
      .order('profile_id', { ascending: true })
      .range(from, from + PAGE - 1)
    if (error) return { ids: null, error: error.message }
    const rows = (data ?? []) as Array<{ profile_id: string; tier: string }>
    for (const row of rows) if (row.tier === 'match') ids.add(row.profile_id)
    if (rows.length < PAGE) return { ids, error: null }
  }
}
