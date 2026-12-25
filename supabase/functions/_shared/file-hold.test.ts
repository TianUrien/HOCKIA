import { assertEquals, assert, assertFalse } from 'https://deno.land/std@0.208.0/assert/mod.ts'
import { handleFileHold, fileHoldReminderLines, type HoldDeps } from './file-hold.ts'
import { deleteStreamAsset } from './cloudflare-stream.ts'

const ADMIN = '11111111-1111-4111-8111-111111111111'
const REPORT = '22222222-2222-4222-8222-222222222222'
const HOLD = '33333333-3333-4333-8333-333333333333'
const here = new URL('.', import.meta.url)
const read = (p: string) => Deno.readTextFileSync(new URL(p, here))

function fake(answers: Record<string, unknown>, over: Partial<HoldDeps> = {}) {
  const calls: string[] = []
  const deps: HoldDeps = {
    rpc: (name) => {
      calls.push(name)
      const a = answers[name]
      return Promise.resolve(a instanceof Error ? { data: null, error: { message: a.message } } : { data: a, error: null })
    },
    move: (b, f, t, d) => { calls.push(`move ${b}/${f} -> ${d}/${t}`); return Promise.resolve({ error: null }) },
    remove: (b, p) => { calls.push(`remove ${b}/${p}`); return Promise.resolve({ error: null }) },
    deleteVideo: (u) => { calls.push(`video ${u}`); return Promise.resolve('deleted') },
    ...over,
  }
  return { calls, deps }
}
const file = (state: string, release_result: string | null = null) => ({ id: HOLD, kind: 'file', bucket_id: 'user-posts', object_path: 'a/b.jpg', stream_uid: null, state, release_result })
const video = (state: string, release_result: string | null = null) => ({ id: HOLD, kind: 'video', bucket_id: null, object_path: null, stream_uid: 'uid', state, release_result })

Deno.test('hold: writes the row, moves the file under the hold id, then checks', async () => {
  const { calls, deps } = fake({ file_hold_start: file('holding'), file_hold_finish: 'held' })
  const a = await handleFileHold({ action: 'hold', admin_id: ADMIN, report_id: REPORT, bucket: 'user-posts', path: 'a/b.jpg' }, deps)
  assertEquals(a, { status: 200, body: { ok: true, hold_id: HOLD, state: 'held' } })
  assertEquals(calls, ['file_hold_start', `move user-posts/a/b.jpg -> held-files/${HOLD}`, 'file_hold_finish'])
})

Deno.test('hold: a move that did not happen is reported, never taken as done', async () => {
  const { deps } = fake({ file_hold_start: file('holding'), file_hold_finish: 'failed' }, { move: () => Promise.resolve({ error: { message: 'timeout' } }) })
  const a = await handleFileHold({ action: 'hold', admin_id: ADMIN, bucket: 'user-posts', path: 'a/b.jpg' }, deps)
  assertEquals(a, { status: 500, body: { ok: false, hold_id: HOLD, state: 'failed', error: 'timeout' } })
})

Deno.test('hold: asking twice moves nothing the second time; a video is not moved', async () => {
  for (const r of [file('held'), video('held')]) {
    const { calls, deps } = fake({ file_hold_start: r })
    const a = await handleFileHold({ action: 'hold', admin_id: ADMIN, bucket: 'x', path: 'y' }, deps)
    assertEquals(a.body.ok, true)
    assertEquals(calls, ['file_hold_start'])
  }
})

Deno.test('release: return moves it back to its own address, delete removes only the held copy', async () => {
  const back = fake({ file_hold_release_start: file('releasing', 'return'), file_hold_release_finish: 'returned' })
  const base = { action: 'release', admin_id: ADMIN, report_id: REPORT, hold_id: HOLD }
  assertEquals((await handleFileHold({ ...base, result: 'return', reason: 'wrong_file' }, back.deps)).body.state, 'returned')
  assertEquals(back.calls[1], `move held-files/${HOLD} -> user-posts/a/b.jpg`)
  const gone = fake({ file_hold_release_start: file('releasing', 'delete'), file_hold_release_finish: 'deleted' })
  assertEquals((await handleFileHold({ ...base, result: 'delete', reason: 'authority_says_delete', answer_date: '2026-12-30' }, gone.deps)).body.ok, true)
  assertEquals(gone.calls[1], `remove held-files/${HOLD}`)
})

Deno.test('release: the database\'s refusal stops everything before a file is touched', async () => {
  const { calls, deps } = fake({ file_hold_release_start: new Error('violates check constraint "file_holds_release_rule"') })
  const a = await handleFileHold({ action: 'release', admin_id: ADMIN, hold_id: HOLD, result: 'delete', reason: 'wrong_file' }, deps)
  assertEquals(a.status, 400)
  assertEquals(calls, ['file_hold_release_start'])
})

Deno.test('release: a video Cloudflare did not delete stays held', async () => {
  const { deps } = fake({ file_hold_release_start: video('releasing', 'delete'), file_hold_release_finish: 'held' }, { deleteVideo: () => Promise.resolve('failed') })
  const a = await handleFileHold({ action: 'release', admin_id: ADMIN, hold_id: HOLD, result: 'delete', reason: 'authority_says_delete', answer_date: '2026-12-30' }, deps)
  assertEquals([a.status, a.body.ok, a.body.state], [500, false, 'held'])
})

Deno.test('bad input never reaches the database', async () => {
  for (const body of [{}, { action: 'hold' }, { action: 'hold', admin_id: 'x' }, { action: 'hold', admin_id: ADMIN, report_id: 'x' }, { action: 'hold', admin_id: ADMIN, video_id: 'x' },
    { action: 'release', admin_id: ADMIN }, { action: 'release', admin_id: ADMIN, hold_id: HOLD, answer_date: '30/12/2026' }, { action: 'open', admin_id: ADMIN }]) {
    const { calls, deps } = fake({})
    assertEquals((await handleFileHold(body, deps)).status, 400)
    assertEquals(calls, [])
  }
})

Deno.test('a held video is not deleted by any other path, nor when holds cannot be read', async () => {
  const uid = 'a'.repeat(32)
  Deno.env.set('CF_ACCOUNT_ID', 'x'); Deno.env.set('CF_STREAM_API_TOKEN', 'x')
  const real = globalThis.fetch
  let fetched = 0
  globalThis.fetch = () => { fetched++; return Promise.resolve(new Response('{}', { status: 200 })) }
  try {
    assertEquals(await deleteStreamAsset(uid, 't', { held: () => Promise.resolve(new Set([uid])) }), 'skipped')
    assertEquals(await deleteStreamAsset(uid, 't', { held: () => Promise.reject(new Error('down')) }), 'failed')
    assertEquals(fetched, 0)
    assertEquals(await deleteStreamAsset(uid, 't', { held: () => Promise.resolve(new Set()) }), 'deleted')
    assertEquals(await deleteStreamAsset(uid, 't', { releasingHold: true, held: () => Promise.reject(new Error('not asked')) }), 'deleted')
    assertEquals(fetched, 2)
  } finally {
    globalThis.fetch = real
    Deno.env.delete('CF_ACCOUNT_ID'); Deno.env.delete('CF_STREAM_API_TOKEN')
  }
})

Deno.test('account deletion and the nightly clean-up never name the private bucket; the hold never reads a file', () => {
  for (const f of ['../delete-account/index.ts', '../admin-actions/index.ts', '../storage-cleanup/index.ts']) assertFalse(read(f).includes('held-files'), f)
  assert(read('../storage-cleanup/index.ts').includes("rpc('storage_cleanup_eligible'"))
  const code = read('./file-hold.ts') + read('../file-hold/index.ts')
  for (const call of ['.download(', 'createSignedUrl', 'getPublicUrl', '.list(', '.copy(']) assertFalse(code.includes(call), call)
  // Only the end of a hold may delete a held video.
  for (const f of ['../video-delete/index.ts', '../delete-account/index.ts', '../admin-actions/index.ts']) assertFalse(read(f).includes('releasingHold'), f)
})

Deno.test('the reminder says since when and the report, not what the file is', () => {
  const one = fileHoldReminderLines({ kind: 'file_hold_reminder', report_id: REPORT, held_since: '2026-12-27T10:00:00Z', files: 1 })
  assertEquals(one.subject, 'Hay un archivo retenido: vuelve a preguntar a la autoridad')
  assertEquals(one.lines[0], 'El archivo sigue retenido desde el 27 de diciembre de 2026. Nadie puede verlo y no se borra solo.')
  const two = fileHoldReminderLines({ kind: 'file_hold_reminder', report_id: null, held_since: '2026-12-27T10:00:00Z', files: 2 })
  assertEquals(two.lines[0], 'Los archivos siguen retenidos desde el 27 de diciembre de 2026. Nadie puede verlos y no se borran solos.')
  assertEquals(two.lines[1], 'No tiene un reporte asociado.')
})
