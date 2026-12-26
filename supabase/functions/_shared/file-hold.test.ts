import { assert, assertEquals, assertFalse } from 'https://deno.land/std@0.208.0/assert/mod.ts'
import { checkCopies, deleteDueHolds, fileHoldReminder, handleFileHold, publicAddresses, RESIZED, VIDEO_NOTE, type Hold, type HoldDeps, type HoldFile } from './file-hold.ts'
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
    remove: (b, p) => { calls.push(`remove ${b}/${p.join(',')}`); return Promise.resolve({ error: null }) },
    deleteVideo: (u) => { calls.push(`video ${u}`); return Promise.resolve('deleted') },
    purge: (b, p) => { calls.push(`purge ${b}/${p}`); return Promise.resolve(true) },
    head: () => Promise.resolve(400),
    tellAuthor: (id) => { calls.push(`tell ${id}`); return Promise.resolve('sent') },
    ...over,
  }
  return { calls, deps }
}
const BIG: HoldFile = { id: 'f1', what: 'photo 1', bucket_id: 'user-posts', object_path: 'a/b.jpg', stream_uid: null, kept: false }
const SMALL: HoldFile = { id: 'f2', what: 'photo 1 (small)', bucket_id: 'user-posts', object_path: 'a/b_thumb.jpg', stream_uid: null, kept: false }
const VIDEO: HoldFile = { id: 'f3', what: 'video', bucket_id: null, object_path: null, stream_uid: 'uid', kept: false }
const kept = (f: HoldFile) => ({ ...f, kept: true })
const hold = (state: string, files: HoldFile[], over: Partial<Hold> = {}): Hold => ({ id: HOLD, state, release_result: null, seconds_held: 300, seconds_since_purge: 300, still_public: [], files, ...over })
const ask = { action: 'hold', admin_id: ADMIN, report_id: REPORT }

Deno.test('hold: every file of the case is moved, then checked, then every copy is asked for', async () => {
  const { calls, deps } = fake({ file_hold_start: hold('holding', [BIG, SMALL]), file_hold_finish: { state: 'held', left: [], still_public: [] } })
  const a = await handleFileHold(ask, deps)
  // Held at once; finished only after the copies in other countries had time to go.
  assertEquals([a.status, a.body.ok, a.body.state, a.body.complete], [200, true, 'held', false])
  assertEquals(calls, ['file_hold_start', `move user-posts/a/b.jpg -> held-files/${HOLD}/f1`, `move user-posts/a/b_thumb.jpg -> held-files/${HOLD}/f2`, 'file_hold_finish', 'purge user-posts/a/b.jpg', 'purge user-posts/a/b_thumb.jpg', 'file_hold_copies'])
})

Deno.test('hold: all or nothing. One file that does not move sends the others back, and the answer names it', async () => {
  const { calls, deps } = fake({ file_hold_start: hold('holding', [BIG, SMALL]), file_hold_finish: { state: 'failed', left: ['photo 1', 'photo 1 (small)'] } })
  const move = deps.move
  deps.move = (b, f, t, d) => (f === 'a/b_thumb.jpg' ? Promise.resolve({ error: { message: 'timeout' } }) : move(b, f, t, d))
  const a = await handleFileHold(ask, deps)
  assertEquals([a.status, a.body.ok, a.body.state, a.body.error], [500, false, 'failed', 'photo 1 (small): timeout'])
  assertEquals(calls, ['file_hold_start', `move user-posts/a/b.jpg -> held-files/${HOLD}/f1`, `move held-files/${HOLD}/f1 -> user-posts/a/b.jpg`, 'file_hold_finish'])
})

Deno.test('hold: a half-done attempt asked again moves only what is missing', async () => {
  const { calls, deps } = fake({ file_hold_start: hold('holding', [kept(BIG), SMALL]), file_hold_finish: { state: 'held', left: [], still_public: [] } })
  assertEquals((await handleFileHold(ask, deps)).body.ok, true)
  assertEquals(calls.filter((c) => c.startsWith('move')), [`move user-posts/a/b_thumb.jpg -> held-files/${HOLD}/f2`])
})

Deno.test('hold: already held moves nothing and answers with the copies again', async () => {
  const { calls, deps } = fake({ file_hold_start: hold('held', [kept(BIG)]) })
  assertEquals((await handleFileHold(ask, deps)).body.complete, true)
  assertEquals(calls, ['file_hold_start', 'file_hold_copies'])
})

Deno.test('copies: one that still opens, or that gave no answer, is never "complete"', async () => {
  for (const [status, open, unknown] of [[200, 1, 0], [304, 1, 0], [null, 0, 1], [500, 0, 1], [429, 0, 1]] as const) {
    const { deps } = fake({ file_hold_get: hold('held', [kept(BIG)], { seconds_held: 40 }) }, { head: (p) => Promise.resolve(p.includes('width=160&') ? status : 400) })
    const a = await handleFileHold({ action: 'check', hold_id: HOLD }, deps)
    assertEquals([a.body.ok, a.body.complete, a.body.seconds], [true, false, 40], String(status))
    const [original, resized] = a.body.copies as { kind: string; open: number; not_in_our_storage: number; unknown: number }[]
    assertEquals([original.kind, original.open, original.not_in_our_storage], ['original', 0, 1])
    assertEquals([resized.kind, resized.open > 0, resized.unknown > 0], ['resized', open > 0, unknown > 0], String(status))
  }
})

Deno.test('copies: a video counts as open for the hour a permit lasts, and says what to tell the authority', async () => {
  const early = fake({ file_hold_get: hold('held', [VIDEO], { seconds_held: 3599 }) })
  const a = await handleFileHold({ action: 'check', hold_id: HOLD }, early.deps)
  assertEquals([a.body.complete, a.body.note], [false, VIDEO_NOTE])
  const late = fake({ file_hold_get: hold('held', [VIDEO], { seconds_held: 3600 }) })
  const b = await handleFileHold({ action: 'check', hold_id: HOLD }, late.deps)
  assertEquals([b.body.complete, b.body.note], [true, undefined])
})

Deno.test('copies: the sizes are the ones the app asks for', async () => {
  const app = read('../../../client/src/lib/imageUrl.ts')
  const sizes = [...app.matchAll(/^ {2}'[a-z-]+':\s*\{ width: (\d+),(?:\s+height: (\d+),)?\s+quality: (\d+) \}/gm)]
    .map((m) => ({ width: +m[1], ...(m[2] ? { height: +m[2] } : {}), quality: +m[3] })).filter((s) => s.width > 0)
  assertEquals(sizes.length, 10)
  const key = (s: { width: number; height?: number; quality: number }) => `${s.width}x${s.height ?? ''}q${s.quality}`
  assertEquals(new Set(RESIZED.map(key)), new Set(sizes.map(key)))
  const jpg = publicAddresses('user-posts', 'a/b.jpg').map((x) => x.path)
  assert(jpg.includes('render/image/public/user-posts/a/b.jpg?width=80&resize=contain&quality=72&format=webp'))
  assert(jpg.includes('render/image/public/user-posts/a/b.jpg?width=24&resize=contain&quality=30&format=webp'))
  assert(jpg.includes('render/image/public/user-posts/a/b.jpg?width=1440&height=2500&resize=contain&quality=85&format=webp'))
  assert(publicAddresses('avatars', 'a/b.png').every((x) => !x.path.includes('format=')))
  const [, small] = await checkCopies(hold('held', [BIG]), () => Promise.resolve(400))
  assertEquals(small, { what: 'photo 1', kind: 'resized', open: 0, not_in_our_storage: jpg.length - 1, unknown: 0 })
})

Deno.test('release: return puts every file back at its own address; delete removes only the held copies', async () => {
  const base = { action: 'release', admin_id: ADMIN, report_id: REPORT, hold_id: HOLD }
  const back = fake({ file_hold_release_start: hold('releasing', [kept(BIG), kept(SMALL)], { release_result: 'return' }), file_hold_release_finish: { state: 'returned', left: [] } })
  assertEquals((await handleFileHold({ ...base, result: 'return', reason: 'wrong_file' }, back.deps)).body.state, 'returned')
  assertEquals(back.calls.slice(1, 3), [`move held-files/${HOLD}/f1 -> user-posts/a/b.jpg`, `move held-files/${HOLD}/f2 -> user-posts/a/b_thumb.jpg`])
  const gone = fake({ file_hold_release_start: hold('releasing', [kept(BIG), kept(SMALL), VIDEO], { release_result: 'delete' }), file_hold_release_finish: { state: 'deleted', left: [] } })
  assertEquals((await handleFileHold({ ...base, result: 'delete', reason: 'authority_says_delete', answer_date: '2026-12-30' }, gone.deps)).body.ok, true)
  assertEquals(gone.calls.slice(1, 3), [`remove held-files/${HOLD}/f1,${HOLD}/f2`, 'video uid'])
})

Deno.test('release: the database\'s refusal stops everything before a file is touched', async () => {
  const { calls, deps } = fake({ file_hold_release_start: new Error('it stays held until the founder decides') })
  const a = await handleFileHold({ action: 'release', admin_id: ADMIN, hold_id: HOLD, result: 'return', reason: 'authority_says_not_illegal', answer_date: '2026-12-30', breaks_rules: false }, deps)
  assertEquals(a, { status: 400, body: { ok: false, error: 'it stays held until the founder decides' } })
  assertEquals(calls, ['file_hold_release_start'])
})

Deno.test('release: a video Cloudflare did not delete is not reported as deleted', async () => {
  const { deps } = fake({ file_hold_release_start: hold('releasing', [VIDEO], { release_result: 'delete' }), file_hold_release_finish: { state: 'held', left: [] } }, { deleteVideo: () => Promise.resolve('failed') })
  const a = await handleFileHold({ action: 'release', admin_id: ADMIN, hold_id: HOLD, result: 'delete', reason: 'authority_says_delete', answer_date: '2026-12-30' }, deps)
  assertEquals([a.status, a.body.ok, a.body.state, a.body.error], [500, false, 'held', 'video: Cloudflare did not delete it'])
})

Deno.test('bad input never reaches the database', async () => {
  const release = { action: 'release', admin_id: ADMIN, hold_id: HOLD }
  for (const body of [{}, { action: 'hold' }, { action: 'hold', admin_id: 'x' }, { ...ask, report_id: 'x' }, { ...ask, subject: 'post', subject_id: 'x' }, { action: 'check' },
    { action: 'release', admin_id: ADMIN }, { ...release, answer_date: '30/12/2026' }, { ...release, breaks_rules: 'no' }, { action: 'open', admin_id: ADMIN }]) {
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

Deno.test('hold: something else of the same content still public is named, and is never "complete"', async () => {
  const { deps } = fake({ file_hold_start: hold('holding', [BIG]), file_hold_finish: { state: 'held', left: [], still_public: ['photo 1 (small)'] } })
  const a = await handleFileHold({ ...ask, files: [{ bucket: 'user-posts', path: 'a/b.jpg' }] }, deps)
  assertEquals([a.body.ok, a.body.complete, a.body.still_public], [true, false, ['photo 1 (small)']])
})

Deno.test('the old addresses are asked for with HEAD only', () => {
  const code = read('../file-hold/index.ts')
  assertEquals([...code.matchAll(/fetch\(/g)].length, 1)
  assert(code.includes("{ method: 'HEAD'"))
})

Deno.test('reminder: since when, how many days, the report, and nothing about what the files are', () => {
  const at = (days: number, report_id: string | null = REPORT) => fileHoldReminder({ kind: 'file_hold_reminder', report_id, held_since: '2026-11-26T10:00:00Z', days })
  const [first, second] = [at(30), at(60)]
  assert(second.text.includes('retenidos desde el 26 de noviembre de 2026, hace 60 días. Nadie puede abrirlos en Hockia y no se borran solos.'))
  assert(second.text.endsWith('Te lo recordamos cada 30 días. Este es el aviso de los 60\u00a0días.'))
  // Same case, same subject: the words differ, or an inbox folds the second one away.
  assertEquals(first.subject, second.subject)
  assert(first.html !== second.html && first.text !== second.text)
  for (const part of [second.html, second.text]) assert(part.includes(`/admin/reports?reporte=${REPORT}`))
  assert(second.html.includes('color-scheme') && second.html.includes('/brand/email/'))
  const none = at(30, null)
  assert(none.text.includes('Este caso no tiene un reporte.') && !none.html.includes('reporte='))
})

Deno.test('copies elsewhere: complete needs two minutes since the last purge, which is not repeated', async () => {
  for (const [since, complete] of [[0, false], [119, false], [120, true]] as const) {
    const { calls, deps } = fake({ file_hold_get: hold('held', [kept(BIG)], { seconds_since_purge: since }) })
    const a = await handleFileHold({ action: 'check', hold_id: HOLD }, deps)
    assertEquals([a.body.complete, a.body.checked_from], [complete, 'our server only'], String(since))
    assertEquals(calls, ['file_hold_get', 'file_hold_copies'])
  }
})

Deno.test('copies elsewhere: what still opens is purged again, and the two minutes start again', async () => {
  const { calls, deps } = fake({ file_hold_get: hold('held', [kept(BIG)]) }, { head: () => Promise.resolve(200) })
  const a = await handleFileHold({ action: 'check', hold_id: HOLD }, deps)
  assertEquals([a.body.complete, a.body.copies_elsewhere], [false, 'told to go: ask again after 120 seconds'])
  assertEquals(calls, ['file_hold_get', 'purge user-posts/a/b.jpg', 'file_hold_copies'])
})

Deno.test('copies elsewhere: a purge that failed is said, never complete, and tried again', async () => {
  let given: unknown
  const { deps } = fake({ file_hold_get: hold('held', [kept(BIG)], { seconds_since_purge: null }) }, { purge: () => Promise.resolve(false) })
  const rpc = deps.rpc
  deps.rpc = (name, args) => { if (name === 'file_hold_copies') given = args.p_purged; return rpc(name, args) }
  const a = await handleFileHold({ action: 'check', hold_id: HOLD }, deps)
  assertEquals([a.body.complete, a.body.copies_elsewhere, given], [false, 'could not be told to go: ask again', false])
})

Deno.test('a report about a profile holds nothing until someone says which photo', async () => {
  const items = [{ subject: 'gallery_photo', position: 3, uploaded: '2026-12-01T10:00:00Z', subject_id: ADMIN }]
  const { calls, deps } = fake({ file_hold_start: { state: 'needs_subject', items } })
  const a = await handleFileHold(ask, deps)
  assertEquals([a.status, a.body.ok, a.body.items], [409, false, items])
  assertEquals(calls, ['file_hold_start'])
})

Deno.test('note: the sentence for the authority, with both times in UTC, only once complete', async () => {
  const times = { held_at: '2026-12-25T18:32:05Z', copies_purged_at: '2026-12-25T18:33:10+00:00' }
  const note = async (h: Hold, over: Partial<HoldDeps> = {}) => (await handleFileHold({ action: 'check', hold_id: HOLD }, fake({ file_hold_get: h }, over).deps)).body.note
  assertEquals(await note(hold('held', [kept(BIG)], times)),
    'El archivo dejó de estar en nuestro almacenamiento el 25 de diciembre de 2026 a las 18:32 (UTC). A las 18:33 pedimos borrar las copias de nuestro proveedor y esperamos 2 minutos. No podemos comprobar que no quede ninguna copia.')
  assert(String(await note(hold('held', [kept(BIG), kept(SMALL)], times))).startsWith('Los 2 archivos dejaron de estar en nuestro almacenamiento el 25 de'))
  // Asked again after midnight: the second time has its own date.
  assert(String(await note(hold('held', [kept(BIG)], { ...times, copies_purged_at: '2026-12-26T00:05:00Z' }))).includes('El 26 de diciembre de 2026 a las 00:05 pedimos'))
  assertEquals(await note(hold('held', [kept(BIG)], { ...times, seconds_since_purge: 119 })), undefined)
  assertEquals(await note(hold('held', [kept(BIG)], times), { head: () => Promise.resolve(200) }), undefined)
})

Deno.test('note: a refused purge says so, and never the sentence for the authority', async () => {
  const over = { purge: () => Promise.resolve(false) }
  const body = async (files: HoldFile[]) => (await handleFileHold({ action: 'check', hold_id: HOLD }, fake({ file_hold_get: hold('held', files, { seconds_since_purge: null }) }, over).deps)).body
  const one = await body([kept(BIG)])
  assertEquals([one.complete, one.note], [false, 'El archivo ya no está en nuestro almacenamiento, pero nuestro proveedor no aceptó borrar sus copias. Todavía podría abrirse. Hay que volver a pedirlo.'])
  assert(String((await body([kept(BIG), kept(SMALL)])).note).startsWith('Los archivos ya no están en nuestro almacenamiento'))
})

Deno.test('the answer never says "closed" about a file', async () => {
  const { deps } = fake({ file_hold_get: hold('held', [kept(BIG), VIDEO]) })
  assertFalse(JSON.stringify((await handleFileHold({ action: 'check', hold_id: HOLD }, deps)).body).includes('closed'))
})

Deno.test('video-delete says that the owner removed a held video, after checking that they own it', () => {
  const src = read('../video-delete/index.ts')
  assert(src.indexOf("row.user_id !== userId") < src.indexOf("rpc('note_owner_removed_held_video'"))
  assert(src.indexOf('.delete()') < src.indexOf("rpc('note_owner_removed_held_video'"))
})

Deno.test('breaks our rules: nothing is deleted that day, and the answer says when', async () => {
  const waiting = hold('waiting', [kept(BIG), VIDEO], { release_result: 'delete', delete_on: '2027-02-03' })
  const body = { action: 'release', admin_id: ADMIN, hold_id: HOLD, result: 'delete', reason: 'authority_says_not_illegal', answer_date: '2027-01-04', breaks_rules: true }
  const told = { ...waiting, notice: { state: 'sent', error: null, sent_at: '2027-01-04T10:00:00Z', later: null } }
  const { calls, deps } = fake({ file_hold_release_start: waiting, file_hold_get: told })
  const a = await handleFileHold(body, deps)
  assertEquals([a.status, a.body.state, a.body.delete_on, a.body.note], [200, 'waiting', '2027-02-03', 'El contenido ya no se ve en Hockia. Sus archivos se eliminan el 3 de febrero de 2027. Hasta ese día se puede deshacer. La persona ya recibió el email con el motivo y la fecha. Si te escribe, el borrado se detiene hasta que le respondas.'])
  assertEquals((await handleFileHold({ action: 'check', hold_id: HOLD }, deps)).body.state, 'waiting')
  assertEquals(calls, ['file_hold_release_start', `tell ${HOLD}`, 'file_hold_get', 'file_hold_get'])
})

Deno.test('breaks our rules: told later, no email leaves and no day is given; notify sends it', async () => {
  const later = hold('waiting', [kept(BIG)], { release_result: 'delete', delete_on: null, notice: { state: 'later', error: null, sent_at: null, later: 'risk' } })
  const { calls, deps } = fake({ file_hold_release_start: later, file_hold_notice_now: null, file_hold_get: later })
  const a = await handleFileHold({ action: 'release', admin_id: ADMIN, hold_id: HOLD, result: 'delete', reason: 'authority_says_not_illegal', answer_date: '2027-01-04', breaks_rules: true, notice: { reason: 'violence', later: 'risk', note: 'x' } }, deps)
  assertEquals([a.body.delete_on, a.body.note], [null, 'El contenido ya no se ve en Hockia. Todavía no se le avisó. Los 30 días empiezan el día del email.'])
  assertEquals(calls, ['file_hold_release_start'])
  await handleFileHold({ action: 'notify', admin_id: ADMIN, hold_id: HOLD }, deps)
  assertEquals(calls.slice(1), ['file_hold_notice_now', `tell ${HOLD}`, 'file_hold_get'])
  assertEquals((await handleFileHold({ action: 'release', admin_id: ADMIN, hold_id: HOLD, notice: 'x' }, deps)).status, 400)
})

Deno.test('breaks our rules: an email that breaks does not undo the decision, and is said', async () => {
  const waiting = hold('waiting', [kept(BIG)], { delete_on: '2027-02-03', notice: { state: 'pending', error: null, sent_at: null, later: null } })
  const { deps } = fake({ file_hold_release_start: waiting, file_hold_get: waiting }, { tellAuthor: () => Promise.reject(new Error('down')) })
  const a = await handleFileHold({ action: 'release', admin_id: ADMIN, hold_id: HOLD, result: 'delete', reason: 'authority_says_not_illegal' }, deps)
  assertEquals([a.body.ok, a.body.state, a.body.email_problem], [true, 'waiting', 'down'])
  assert(String(a.body.note).includes('El email todavía no salió.'))
})

Deno.test('undo: back to held, and no file moves', async () => {
  const { calls, deps } = fake({ file_hold_undo: hold('held', [kept(BIG)]) })
  const a = await handleFileHold({ action: 'undo', admin_id: ADMIN, report_id: REPORT, hold_id: HOLD }, deps)
  assertEquals([a.body.ok, a.body.state], [true, 'held'])
  assertEquals(calls, ['file_hold_undo'])
})

Deno.test('the night: due holds are deleted, one failure does not stop the next, and a return is never acted on', async () => {
  const due = [
    hold('releasing', [VIDEO], { id: 'h1', release_result: 'delete' }),
    hold('releasing', [{ ...kept(BIG), folder: 'other' }], { id: 'h2', release_result: 'delete' }),
    hold('releasing', [kept(SMALL)], { id: 'h3', release_result: 'return' }),
  ]
  const { calls, deps } = fake({ file_hold_notices_waiting: ['h8', 'h9'], file_holds_due: due }, { deleteVideo: () => Promise.resolve('failed') })
  const rpc = deps.rpc
  deps.rpc = (name, args) => name === 'file_hold_release_finish'
    ? Promise.resolve({ data: args.p_hold_id === 'h1' ? { state: 'waiting', left: [] } : { state: 'deleted', left: [] }, error: null })
    : rpc(name, args)
  const r = await deleteDueHolds(deps)
  assertEquals([r.told, r.due, r.deleted, r.failed, r.error], [2, 3, 1, 2, 'h3: not a deletion'])
  // The copy of a file that changed hold is where the first one put it.
  // Whoever is still to be told comes first: their days start with the email.
  assertEquals(calls, ['file_hold_notices_waiting', 'tell h8', 'tell h9', 'file_holds_due', 'remove held-files/other/f1'])
})

Deno.test('the night: a list that cannot be read deletes nothing and says so', async () => {
  const { calls, deps } = fake({ file_holds_due: new Error('boom') })
  assertEquals(await deleteDueHolds(deps), { due: 0, deleted: 0, failed: 0, told: 0, error: 'file_holds_due: boom' })
  assertEquals(calls, ['file_hold_notices_waiting', 'file_holds_due'])
})

Deno.test('release: the founder\'s word and the named files reach the database, or the call is refused', async () => {
  let given: Record<string, unknown> = {}
  const { deps } = fake({}, {})
  deps.rpc = (_n, args) => { given = args; return Promise.resolve({ data: null, error: { message: 'stop' } }) }
  const base = { action: 'release', admin_id: ADMIN, hold_id: HOLD, result: 'delete', reason: 'wrong_file' }
  await handleFileHold({ ...base, founder_decided: true, file_ids: [ADMIN] }, deps)
  assertEquals([given.p_founder_decided, given.p_file_ids], [true, [ADMIN]])
  for (const bad of [{ founder_decided: 'yes' }, { file_ids: [] }, { file_ids: ['x'] }, { file_ids: ADMIN }]) {
    given = {}
    assertEquals((await handleFileHold({ ...base, ...bad }, deps)).status, 400)
    assertEquals(given, {})
  }
})

Deno.test('an author who may be under 18: said before deciding, never written to, and why', async () => {
  const minor = hold('held', [kept(BIG)], { author_minor: 'under_18', author_email: 'none' })
  const before = await handleFileHold({ action: 'check', hold_id: HOLD }, fake({ file_hold_get: minor }).deps)
  assertEquals(before.body.author, 'Si rompe las reglas: No se le avisa: la cuenta está congelada porque puede ser de un menor. Antes, la autoridad tiene que saberlo: ¿la autoridad sabe que quien lo publicó puede ser menor?')
  const stopped = hold('waiting', [kept(BIG)], { delete_on: null, notice: { state: 'withheld', error: 'age_not_confirmed', sent_at: null, later: null } })
  const after = await handleFileHold({ action: 'check', hold_id: HOLD }, fake({ file_hold_get: stopped }).deps)
  assertEquals(after.body.note, 'El contenido ya no se ve en Hockia. No se le avisa: la cuenta está oculta porque no confirmó su fecha de nacimiento y puede ser de un menor. La autoridad tiene que saberlo antes de eliminar algo. Vuelve a preguntarle y decide otra vez: mientras tanto no se borra nada.')
  for (const [author_email, words] of [['content', 'recibe un email por el contenido.'], ['both', 'recibe un solo email'], ['none', 'no recibe ningún email']] as const) {
    const a = await handleFileHold({ action: 'check', hold_id: HOLD }, fake({ file_hold_get: hold('held', [kept(BIG)], { author_email }) }).deps)
    assert(String(a.body.author).includes(words), String(a.body.author))
  }
})

Deno.test('the reminder of someone still to be told has its own words', () => {
  const at = (tell: 'risk' | 'authority_silence' | null) => fileHoldReminder({ kind: 'file_hold_reminder', report_id: REPORT, held_since: '2026-12-01T10:00:00Z', days: 30, tell })
  const risk = at('risk')
  assertEquals(risk.subject, 'Un caso con archivos retenidos: falta avisarle a la persona')
  assert(risk.text.includes('Falta avisarle a una persona') && risk.text.includes('Si todavía lo hay, no hagas nada.') && risk.text.includes('30\u00a0días'))
  assertFalse(/vuelve a preguntar/i.test(risk.text + risk.html))
  assert(at('authority_silence').text.includes('Pregúntale a la autoridad si ya se le puede avisar.'))
  assert(at(null).subject.includes('vuelve a preguntar a la autoridad'))
})
