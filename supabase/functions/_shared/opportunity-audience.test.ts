import { assert, assertEquals, assertFalse } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { fetchEmailAudience, isInAppOnly } from './opportunity-audience.ts'

Deno.test('a quiet Activity row sends no push; any other row does', () => {
  assert(isInAppOnly({ quiet: true, opportunity_id: 'x' }))
  assertFalse(isInAppOnly({ opportunity_id: 'x' }))
  assertFalse(isInAppOnly({ quiet: 'true' }))
  assertFalse(isInAppOnly(null))
  assertFalse(isInAppOnly(undefined))
})

function client(pages: Array<Array<{ profile_id: string; tier: string }>>, failAt = -1) {
  const calls: Array<{ fn: string; from: number; to: number }> = []
  return {
    calls,
    rpc(fn: string, _args: Record<string, unknown>) {
      return {
        order: () => ({
          range: (from: number, to: number) => {
            const page = calls.length
            calls.push({ fn, from, to })
            if (page === failAt) return Promise.resolve({ data: null, error: { message: 'boom' } })
            return Promise.resolve({ data: pages[page] ?? [], error: null })
          },
        }),
      }
    },
  }
}

Deno.test('the email goes to the match tier only', async () => {
  const c = client([[{ profile_id: 'a', tier: 'match' }, { profile_id: 'b', tier: 'same_team' }, { profile_id: 'c', tier: 'match' }]])
  const res = await fetchEmailAudience(c, 'opp')
  assertEquals(res.error, null)
  assertEquals([...res.ids!].sort(), ['a', 'c'])
  assertEquals(c.calls, [{ fn: 'opportunity_audience', from: 0, to: 999 }])
})

Deno.test('more than one page of audience is read to the end', async () => {
  const full = Array.from({ length: 1000 }, (_, i) => ({ profile_id: `p${i}`, tier: 'match' }))
  const c = client([full, [{ profile_id: 'last', tier: 'match' }]])
  const res = await fetchEmailAudience(c, 'opp')
  assertEquals(res.ids!.size, 1001)
  assertEquals(c.calls.map((x) => x.from), [0, 1000])
})

Deno.test('a failed read gives no audience, never everyone', async () => {
  const full = Array.from({ length: 1000 }, (_, i) => ({ profile_id: `p${i}`, tier: 'match' }))
  const res = await fetchEmailAudience(client([full], 1), 'opp')
  assertEquals(res.ids, null)
  assertEquals(res.error, 'boom')
})

Deno.test('an opening nobody fits gives an empty audience, without an error', async () => {
  const res = await fetchEmailAudience(client([[]]), 'opp')
  assertEquals(res.error, null)
  assertEquals(res.ids!.size, 0)
})
