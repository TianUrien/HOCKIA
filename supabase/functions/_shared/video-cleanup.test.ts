import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts'
import { cleanUpVideos } from './video-cleanup.ts'
import { streamUidsOfAccount, type StreamDeleteResult } from './cloudflare-stream.ts'

const row = (n: number) => ({ stream_uid: `uid${n}`, video_id: `v${n}` })
function db(rows: unknown, error: string | null = null) {
  const written: Record<string, unknown>[] = []
  const rpc = (name: string, args: Record<string, unknown>) => {
    if (name === 'video_cleanup_eligible') return Promise.resolve({ data: rows, error: error ? { message: error } : null })
    written.push(args)
    return Promise.resolve({ data: null, error: null })
  }
  return { rpc, written }
}
const read = (p: string) => Deno.readTextFileSync(new URL(p, import.meta.url))

Deno.test('videos: gone, failed and held are three different results', async () => {
  const { rpc, written } = db([row(1), row(2), row(3)])
  const answers: Record<string, StreamDeleteResult> = { uid1: 'deleted', uid2: 'failed', uid3: 'skipped' }
  assertEquals(await cleanUpVideos({ rpc, remove: (u) => Promise.resolve(answers[u]) }), { eligible: 3, removed: 1, failed: 1, skipped: 1 })
  // The held one leaves no trace: it is asked for again the next night.
  assertEquals(written.map((w) => [w.p_stream_uid, w.p_error]), [['uid1', null], ['uid2', 'Cloudflare did not delete it']])
})

Deno.test('videos: a list that cannot be read deletes nothing and says so', async () => {
  const removed: string[] = []
  const r = await cleanUpVideos({ rpc: db(null, 'boom').rpc, remove: (u) => { removed.push(u); return Promise.resolve('deleted') } })
  assertEquals([removed.length, r.error], [0, 'video_cleanup_eligible: boom'])
})

Deno.test('an account being deleted takes its kept videos with it, and never loses its own over an error there', async () => {
  const client = (keptError: string | null) => ({
    from: (table: string) => {
      const answer = table === 'player_videos'
        ? { data: [{ cf_uid: 'own' }], error: null }
        : { data: keptError ? null : [{ stream_uid: 'kept' }], error: keptError ? { message: keptError } : null }
      const chain = { select: () => chain, eq: () => chain, not: () => Promise.resolve(answer), is: () => Promise.resolve(answer) }
      return chain
    },
  // deno-lint-ignore no-explicit-any
  }) as any
  assertEquals(await streamUidsOfAccount('u', client(null)), ['own', 'kept'])
  assertEquals(await streamUidsOfAccount('u', client('boom')), ['own'])
})

Deno.test('video-delete asks whether to keep the file before deleting it, and never tells the member', () => {
  const src = read('../video-delete/index.ts')
  const asks = src.indexOf("rpc('keep_reported_video'")
  assert(src.indexOf('row.user_id !== userId') < asks && asks < src.indexOf('deleteStreamAsset(row.cf_uid'))
  assert(src.includes("if (keepErr) return json({ error: 'delete_failed' }, 500)"))
  assert(src.includes('return json({ success: true })'))
})
