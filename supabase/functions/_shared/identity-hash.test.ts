// Run: deno test --allow-env --allow-read supabase/functions/_shared/identity-hash.test.ts
import { identityHash, stageDeletedAccountIdentity } from './identity-hash.ts'

const KEY = 'k'.repeat(40)
const eq = (got: unknown, want: unknown, what: string) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${what}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`)
}

Deno.test('same address, any case or spacing, gives the same hash', async () => {
  const a = await identityHash('report-identity', 'Member@Example.com', KEY)
  const b = await identityHash('report-identity', '  member@example.com ', KEY)
  eq(a, b, 'normalised')
  eq(/^[0-9a-f]{64}$/.test(a ?? ''), true, 'hex sha-256')
})

Deno.test('the hash does not contain the address and changes with the key', async () => {
  const a = await identityHash('report-identity', 'member@example.com', KEY)
  const b = await identityHash('report-identity', 'member@example.com', 'z'.repeat(40))
  eq(a === b, false, 'different key, different hash')
  eq((a ?? '').includes('member'), false, 'no address inside')
})

Deno.test('different addresses give different hashes', async () => {
  const a = await identityHash('report-identity', 'one@example.com', KEY)
  const b = await identityHash('report-identity', 'two@example.com', KEY)
  eq(a === b, false, 'distinct')
})

Deno.test('no key, a short key or no address gives no hash', async () => {
  eq(await identityHash('report-identity', 'member@example.com', ''), null, 'empty key')
  eq(await identityHash('report-identity', 'member@example.com', 'short'), null, 'short key')
  eq(await identityHash('report-identity', '', KEY), null, 'empty address')
  eq(await identityHash('report-identity', null, KEY), null, 'null address')
})

function client(answer: { data: unknown; error: { message: string } | null } | 'throw') {
  const calls: Array<Record<string, unknown>> = []
  return {
    calls,
    c: {
      rpc: (_fn: string, args: Record<string, unknown>) => {
        calls.push(args)
        if (answer === 'throw') return Promise.reject(new Error('network'))
        return Promise.resolve(answer)
      },
    },
  }
}

Deno.test('staging: reported account with a key is staged with its hash', async () => {
  const { c, calls } = client({ data: true, error: null })
  eq(await stageDeletedAccountIdentity(c, 'p1', 'member@example.com', KEY), 'staged', 'outcome')
  eq(typeof calls[0].p_identity_hash, 'string', 'hash sent')
  eq(JSON.stringify(calls[0]).includes('member@example.com'), false, 'the address is never sent')
})

Deno.test('staging: no reports against the account stores nothing', async () => {
  const { c } = client({ data: false, error: null })
  eq(await stageDeletedAccountIdentity(c, 'p1', 'member@example.com', KEY), 'not_reported', 'outcome')
})

Deno.test('staging: a missing key is reported only when it matters', async () => {
  eq(await stageDeletedAccountIdentity(client({ data: true, error: null }).c, 'p1', 'member@example.com', ''), 'staged_without_hash', 'reported account')
  eq(await stageDeletedAccountIdentity(client({ data: false, error: null }).c, 'p1', 'member@example.com', ''), 'not_reported', 'unreported account')
})

Deno.test('staging never throws: a database error or a network error is "failed"', async () => {
  eq(await stageDeletedAccountIdentity(client({ data: null, error: { message: 'boom' } }).c, 'p1', 'a@example.com', KEY), 'failed', 'db error')
  eq(await stageDeletedAccountIdentity(client('throw').c, 'p1', 'a@example.com', KEY), 'failed', 'thrown')
})
