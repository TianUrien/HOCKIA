import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts'

/**
 * opportunities reaches profiles by more than one path (its publisher key and
 * the tables that link roles to people), so PostgREST refuses an embed of
 * profiles under opportunities unless the foreign key is named (PGRST201).
 * An unnamed one failed every application expiry email from 2026-10-05 until
 * it was found on 2026-12-22. This scans every function for that shape.
 */
const ROOT = new URL('..', import.meta.url)

async function* sources(dir: URL): AsyncGenerator<[string, string]> {
  for await (const entry of Deno.readDir(dir)) {
    const url = new URL(entry.name + (entry.isDirectory ? '/' : ''), dir)
    if (entry.isDirectory) yield* sources(url)
    else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) yield [url.pathname, await Deno.readTextFile(url)]
  }
}

/** Embeds of profiles written inside an opportunities select, or under an opportunities embed. */
function unhintedPublisherEmbeds(source: string): string[] {
  const found: string[] = []
  const underOpportunities = /opportunities\s*\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g
  const fromOpportunities = /\.from\(\s*['"`]opportunities['"`]\s*\)\s*\.select\(\s*(['"`])([\s\S]*?)\1/g
  const bare = /\bprofiles\s*\(/
  for (const m of source.matchAll(underOpportunities)) if (bare.test(m[1])) found.push(m[0])
  for (const m of source.matchAll(fromOpportunities)) if (bare.test(m[2])) found.push(m[2])
  return found
}

Deno.test('the scan recognises the shape that broke and the fixed one', () => {
  assertEquals(unhintedPublisherEmbeds(".select('id, opportunity:opportunities (id, title, club:profiles (full_name))')").length, 1)
  assertEquals(unhintedPublisherEmbeds(".from('opportunities')\n  .select('id, title, club:profiles (full_name)')").length, 1)
  assertEquals(unhintedPublisherEmbeds(".select('id, opportunity:opportunities (id, title, club:profiles!opportunities_club_id_fkey (full_name))')").length, 0)
  assertEquals(unhintedPublisherEmbeds(".from('opportunities').select('id, title, club:profiles!opportunities_club_id_fkey (full_name)')").length, 0)
  // An applicant embedded next to the opportunity, not under it, has one path and needs no hint.
  assertEquals(unhintedPublisherEmbeds('opportunity:opportunities (id, title),\n applicant:profiles (full_name)').length, 0)
})

Deno.test('no function embeds profiles under opportunities without naming the foreign key', async () => {
  const offenders: string[] = []
  let scanned = 0
  for await (const [path, text] of sources(ROOT)) {
    scanned++
    if (unhintedPublisherEmbeds(text).length) offenders.push(path.slice(path.indexOf('/functions/') + 11))
  }
  assert(scanned > 20, `scanned only ${scanned} files`)
  assertEquals(offenders, [])
})
