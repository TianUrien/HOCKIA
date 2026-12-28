import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts'
import { readStreamState, removeUnfinishedUploads, streamState, type StreamState } from './unfinished-uploads.ts'

const now = Date.parse('2026-12-30T04:00:00Z')
const video = (result: unknown) => JSON.stringify({ success: true, result })

Deno.test('waiting only when Cloudflare says so and the link has ended', () => {
  const past = '2026-12-28T10:00:00Z'
  assertEquals(readStreamState(video({ status: { state: 'pendingupload' }, uploaded: null, uploadExpiry: past }), now), 'waiting')
  // As Cloudflare really answers: `uploaded` is the moment the link was made.
  assertEquals(readStreamState(video({ status: { state: 'pendingupload' }, uploaded: '2026-12-28T09:00:00Z', uploadExpiry: past }), now), 'waiting')
  // The link still works, or no date, or one nobody can read: left alone.
  assertEquals(readStreamState(video({ status: { state: 'pendingupload' } }), now), 'unknown')
  assertEquals(readStreamState(video({ status: { state: 'pendingupload' }, uploadExpiry: '2026-12-30T09:00:00Z' }), now), 'unknown')
  assertEquals(readStreamState(video({ status: { state: 'pendingupload' }, uploadExpiry: 'soon' }), now), 'unknown')
  for (const state of ['ready', 'queued', 'inprogress', 'downloading', 'error', 'a new one']) {
    assertEquals(readStreamState(video({ status: { state } }), now), 'arrived')
  }
  for (const odd of ['', '<html>', '{}', video(null), video({})]) assertEquals(readStreamState(odd, now), 'unknown')
})

Deno.test('Cloudflare down, refusing or without keys is never "gone"', async () => {
  const uid = 'a'.repeat(32)
  Deno.env.set('CF_ACCOUNT_ID', 'x'); Deno.env.set('CF_STREAM_API_TOKEN', 'x')
  try {
    const answer = (status: number, body = '{}') => () => Promise.resolve(new Response(body, { status }))
    assertEquals(await streamState(uid, answer(404)), 'gone')
    for (const status of [401, 403, 429, 500, 503]) assertEquals(await streamState(uid, answer(status)), 'unknown')
    assertEquals(await streamState(uid, () => Promise.reject(new Error('timeout'))), 'unknown')
    assertEquals(await streamState('not-an-id', answer(404)), 'unknown')
  } finally { Deno.env.delete('CF_ACCOUNT_ID'); Deno.env.delete('CF_STREAM_API_TOKEN') }
  assertEquals(await streamState(uid, () => Promise.resolve(new Response('', { status: 404 }))), 'unknown')
})

Deno.test('only what never arrived is removed, Cloudflare first and the row after', async () => {
  const states: Record<string, StreamState> = { u1: 'waiting', u2: 'arrived', u3: 'gone', u4: 'unknown', u5: 'waiting' }
  const steps: string[] = []
  const rpc = (name: string, args: Record<string, unknown>) => {
    if (name === 'unfinished_uploads_due') {
      return Promise.resolve({ data: [...Object.keys(states).map((u) => ({ video_id: `v${u}`, stream_uid: u })), { video_id: 'v6', stream_uid: null }], error: null })
    }
    steps.push(`row ${args.p_video_id}`)
    return Promise.resolve({ data: args.p_video_id !== 'v6', error: null })
  }
  const counts = await removeUnfinishedUploads({
    rpc, state: (u) => Promise.resolve(states[u]),
    remove: (u) => { steps.push(`file ${u}`); return Promise.resolve(u === 'u5' ? 'failed' : 'deleted') },
  })
  // u5: Cloudflare did not delete it, so the row stays for tomorrow. v6: the row changed meanwhile.
  assertEquals(steps, ['file u1', 'row vu1', 'row vu3', 'file u5', 'row v6'])
  assertEquals(counts, { due: 6, removed: 2, arrived: 1, failed: 3 })
})

Deno.test('a list that cannot be read removes nothing', async () => {
  const counts = await removeUnfinishedUploads({ rpc: () => Promise.resolve({ data: null, error: { message: 'boom' } }), remove: () => { throw new Error('no') } })
  assertEquals(counts, { due: 0, removed: 0, arrived: 0, failed: 0, error: 'unfinished_uploads_due: boom' })
})

Deno.test('no link outlives the two days the database waits', () => {
  const plan = Deno.readTextFileSync(new URL('./stream-upload-plan.ts', import.meta.url))
  const longest = Number(/MAX_LINK_SECONDS = (\d+)/.exec(plan)?.[1])
  assert(longest > 0 && longest <= 24 * 3600)
  const client = Deno.readTextFileSync(new URL('../../../client/src/lib/unfinishedVideo.ts', import.meta.url))
  // Two hours to prepare a video that arrived at the last minute.
  assert(Number(/HIDDEN_AFTER_HOURS = (\d+)/.exec(client)?.[1]) * 3600 >= longest + 2 * 3600)
})
