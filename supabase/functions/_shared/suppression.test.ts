// Run: deno test --allow-env --allow-read supabase/functions/_shared/suppression.test.ts
import { countsAsSuppressed, getSuppressedSet, isSuppressed } from './suppression.ts'

const RELEASE = '2026-12-23T16:02:00+00:00'
const BEFORE = '2026-12-23T09:00:00+00:00'
const AFTER = '2026-12-24T09:00:00+00:00'

type Send = { recipient_email: string; status: string; created_at: string }
type Release = { email: string; released_at: string }

/** An in-memory stand-in for the two tables, answering the filters the lookups use. */
function fakeClient(sends: Send[], releases: Release[], fail: { sends?: boolean; releases?: boolean; detail?: boolean } = {}) {
  const queries: string[] = []
  const client = {
    from: (table: string) => ({
      select: (cols: string) => {
        const filters: Record<string, string[]> = {}
        let newestFirst = false
        let take: [number, number] | null = null
        const run = () => {
          queries.push(`${table}:${cols}`)
          if (table === 'email_suppression_releases') {
            if (fail.releases) return { data: null, error: { message: 'boom' } }
            return { data: releases.filter((r) => filters.email.includes(r.email)), error: null }
          }
          if (fail.sends && cols === 'id') return { data: null, error: { message: 'boom' } }
          if (fail.sends && cols !== 'id' && take && take[1] > 1) return { data: null, error: { message: 'boom' } }
          if (fail.detail && cols !== 'id') return { data: null, error: { message: 'boom' } }
          let rows = sends.filter((s) => filters.status.includes(s.status) && filters.recipient_email.includes(s.recipient_email))
          if (newestFirst) rows = [...rows].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
          if (take) rows = rows.slice(take[0], take[1] + 1)
          return { data: rows, error: null }
        }
        const chain: any = {
          in: (column: string, values: string[]) => { filters[column] = values; return chain },
          order: (column: string, opts: { ascending: boolean }) => { newestFirst = column === 'created_at' && !opts.ascending; return chain },
          range: (from: number, to: number) => { take = [from, to]; return Promise.resolve(run()) },
          limit: (n: number) => { take = [0, n - 1]; return Promise.resolve(run()) },
          then: (ok: any, no: any) => Promise.resolve(run()).then(ok, no),
        }
        return chain
      },
    }),
  } as any
  return { client, queries }
}

const logger = { warn: () => {} }
const bounce = (email: string, at: string): Send => ({ recipient_email: email, status: 'bounced', created_at: at })
const eq = (got: unknown, want: unknown, what: string) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${what}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`)
}

Deno.test('rule: a bounce up to the release is forgiven, a later one is not', () => {
  eq(countsAsSuppressed(bounce('a@x.com', BEFORE), RELEASE), false, 'before')
  eq(countsAsSuppressed(bounce('a@x.com', RELEASE), RELEASE), false, 'same instant')
  eq(countsAsSuppressed(bounce('a@x.com', AFTER), RELEASE), true, 'after')
})

Deno.test('rule: a send after the fix that bounces before the release is written stays suppressed', () => {
  // The release is dated at the fix (16:02), though its row is written later.
  const sentAfterTheFix = '2026-12-23T18:30:00+00:00'
  eq(countsAsSuppressed(bounce('a@x.com', sentAfterTheFix), RELEASE), true, 'after the fix')
})

Deno.test('rule: without a release, or without dates, a bounce counts', () => {
  eq(countsAsSuppressed(bounce('a@x.com', BEFORE), undefined), true, 'no release')
  eq(countsAsSuppressed({ recipient_email: 'a@x.com', status: 'bounced' }, RELEASE), true, 'no send date')
  eq(countsAsSuppressed(bounce('a@x.com', BEFORE), 'not a date'), true, 'bad release date')
})

Deno.test('rule: a complaint or an unsubscribe is never forgiven', () => {
  eq(countsAsSuppressed({ recipient_email: 'a@x.com', status: 'complained', created_at: BEFORE }, RELEASE), true, 'complaint')
  eq(countsAsSuppressed({ recipient_email: 'a@x.com', status: 'unsubscribed', created_at: BEFORE }, RELEASE), true, 'unsubscribe')
  eq(countsAsSuppressed({ recipient_email: 'a@x.com', created_at: BEFORE }, RELEASE), true, 'unknown status')
})

// The same six members through both paths: single sends and the batch must agree.
const SENDS: Send[] = [
  bounce('old@relay.com', BEFORE),                                   // released, only old bounces
  bounce('old@relay.com', '2026-12-20T09:00:00+00:00'),
  bounce('again@relay.com', BEFORE), bounce('again@relay.com', AFTER), // released, bounced again
  bounce('spam@relay.com', BEFORE),                                  // released, but also complained
  { recipient_email: 'spam@relay.com', status: 'complained', created_at: '2026-11-01T09:00:00+00:00' },
  bounce('dead@mail.com', BEFORE),                                   // never released
  bounce('Mixed@Relay.com', BEFORE),                                 // stored with capitals, released in lowercase
]
const RELEASES: Release[] = ['old@relay.com', 'again@relay.com', 'spam@relay.com', 'mixed@relay.com'].map((email) => ({ email, released_at: RELEASE }))
const EVERYONE = ['old@relay.com', 'again@relay.com', 'spam@relay.com', 'dead@mail.com', 'Mixed@Relay.com', 'fine@mail.com']
const EXPECT_SUPPRESSED = ['again@relay.com', 'dead@mail.com', 'spam@relay.com']

Deno.test('batch: only what the release does not forgive is left out', async () => {
  const { client } = fakeClient(SENDS, RELEASES)
  const set = await getSuppressedSet(client, EVERYONE, logger)
  eq([...set].sort(), EXPECT_SUPPRESSED, 'suppressed set')
})

Deno.test('single: the same members get the same answer as in the batch', async () => {
  const { client } = fakeClient(SENDS, RELEASES)
  const out: string[] = []
  for (const email of EVERYONE) if (await isSuppressed(client, email, logger)) out.push(email.toLowerCase())
  eq(out.sort(), EXPECT_SUPPRESSED, 'suppressed singles')
})

Deno.test('single: an address with no suppressed row costs one query', async () => {
  const { client, queries } = fakeClient(SENDS, RELEASES)
  eq(await isSuppressed(client, 'fine@mail.com', logger), false, 'not suppressed')
  eq(queries.length, 1, 'queries')
})

Deno.test('a failed release lookup leaves released addresses suppressed, in both paths', async () => {
  const { client } = fakeClient(SENDS, RELEASES, { releases: true })
  const set = await getSuppressedSet(client, EVERYONE, logger)
  eq(set.has('old@relay.com'), true, 'batch')
  eq(await isSuppressed(client, 'old@relay.com', logger), true, 'single')
})

Deno.test('single: a failed bounce lookup still lets the email go, a failed detail lookup does not', async () => {
  const open = fakeClient(SENDS, RELEASES, { sends: true })
  eq(await isSuppressed(open.client, 'dead@mail.com', logger), false, 'fails open')
  const closed = fakeClient(SENDS, RELEASES, { detail: true })
  eq(await isSuppressed(closed.client, 'old@relay.com', logger), true, 'stays suppressed')
})

Deno.test('batch: releases are asked only for addresses that bounced, in chunks', async () => {
  const many = Array.from({ length: 130 }, (_, i) => `m${i}@relay.com`)
  const { client, queries } = fakeClient(many.map((e) => bounce(e, BEFORE)), many.map((email) => ({ email, released_at: RELEASE })))
  const set = await getSuppressedSet(client, [...many, 'fine@mail.com'], logger)
  eq(set.size, 0, 'all released')
  eq(queries.filter((q) => q.startsWith('email_suppression_releases')).length, 3, 'release lookups')
})
