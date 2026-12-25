/**
 * Hold one file (migration 20261227100000): the steps, apart from the server
 * so they can be tested. Nothing here reads, downloads or signs a file. The
 * only storage calls are "move" and "remove", by address, and a HEAD request
 * that asks whether an old address still opens (the answer has no body).
 */

export const HELD_BUCKET = 'held-files'
/** A permit already given for a video lasts this long (video-playback-token). */
export const VIDEO_PERMIT_SECONDS = 60 * 60
/** A purge takes up to 60 seconds to reach every server (Supabase docs); twice that, to be sure. */
export const PURGE_SETTLE_SECONDS = 120
export const VIDEO_NOTE = 'Este video todavía podría reproducirse hasta 60 minutos. Díselo a la autoridad.'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/**
 * The resized copies the app asks for (client/src/lib/imageUrl.ts: every
 * preset, its half-width twin, and the blur placeholder). A test compares this
 * list with that file.
 */
export const RESIZED: { width: number; height?: number; quality: number }[] = [
  { width: 80, quality: 72 },
  { width: 160, quality: 72 },
  { width: 320, quality: 75 },
  { width: 480, quality: 80 },
  { width: 400, quality: 70 },
  { width: 800, quality: 80 },
  { width: 200, quality: 65 },
  { width: 1200, quality: 85 },
  { width: 1440, height: 2500, quality: 85 },
]

export interface HoldFile {
  id: string
  what: string
  bucket_id: string | null
  object_path: string | null
  stream_uid: string | null
  /** Already in the private bucket. */
  kept: boolean
}

export interface Hold {
  id: string
  state: string
  release_result: 'return' | 'delete' | null
  seconds_held: number
  /** Since the copies around the world were last told to go. Null: never, or it failed. */
  seconds_since_purge: number | null
  /** Files of the same content that are still at their public address. */
  still_public: string[]
  files: HoldFile[]
}

type Err = { error: { message: string } | null }

export interface HoldDeps {
  rpc: (name: string, args: Record<string, unknown>) => Promise<{ data: unknown } & Err>
  move: (bucket: string, from: string, to: string, destinationBucket: string) => Promise<Err>
  remove: (bucket: string, paths: string[]) => Promise<Err>
  deleteVideo: (uid: string) => Promise<'deleted' | 'skipped' | 'failed'>
  /** Tells every server to drop its copy of a public file, resized ones included. True when accepted. */
  purge: (bucket: string, path: string) => Promise<boolean>
  /** Status of a HEAD request to a public storage address; null when it got no answer. */
  head: (path: string) => Promise<number | null>
}

export interface HoldAnswer {
  status: number
  body: Record<string, unknown>
}

const refuse = (error: string, status = 400): HoldAnswer => ({ status, body: { ok: false, error } })
const uuid = (v: unknown): string | null => (typeof v === 'string' && UUID_RE.test(v) ? v : null)
const isStored = (f: HoldFile): f is HoldFile & { bucket_id: string; object_path: string } => f.bucket_id !== null && f.object_path !== null
const heldName = (hold: Hold, f: HoldFile) => `${hold.id}/${f.id}`

/** Addresses of one stored file, as members load it. */
export function publicAddresses(bucket: string, path: string): { kind: 'original' | 'resized'; path: string }[] {
  const file = `${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`
  const format = path.toLowerCase().endsWith('.png') ? '' : '&format=webp'
  const seen = new Set<string>()
  for (const s of RESIZED) {
    const height = s.height ? `&height=${s.height}` : ''
    for (const width of [s.width, Math.round(s.width / 2)]) seen.add(`render/image/public/${file}?width=${width}${height}&resize=contain&quality=${s.quality}${format}`)
  }
  seen.add(`render/image/public/${file}?width=24&resize=contain&quality=30${format}`)
  return [{ kind: 'original', path: `object/public/${file}` }, ...[...seen].map((p) => ({ kind: 'resized' as const, path: p }))]
}

export interface CopyLine { what: string; kind: 'original' | 'resized' | 'video'; open: number; closed: number; unknown: number }

/**
 * Asks for every copy at its old address. "Open" is any answer that would show
 * the file. No answer is "unknown", which is never counted as closed.
 */
export async function checkCopies(hold: Hold, head: HoldDeps['head']): Promise<CopyLine[]> {
  const lines: CopyLine[] = []
  for (const f of hold.files) {
    if (!isStored(f)) {
      const open = hold.seconds_held < VIDEO_PERMIT_SECONDS ? 1 : 0
      lines.push({ what: f.what, kind: 'video', open, closed: 1 - open, unknown: 0 })
      continue
    }
    const addresses = publicAddresses(f.bucket_id, f.object_path)
    const statuses = await Promise.all(addresses.map((a) => head(a.path)))
    for (const kind of ['original', 'resized'] as const) {
      const got = statuses.filter((_, i) => addresses[i].kind === kind)
      const open = got.filter((s) => s !== null && s < 400).length
      const closed = got.filter((s) => s !== null && [400, 403, 404, 410].includes(s)).length
      lines.push({ what: f.what, kind, open, closed, unknown: got.length - open - closed })
    }
  }
  return lines
}

async function copiesAnswer(hold: Hold, deps: HoldDeps): Promise<HoldAnswer> {
  const stored = hold.files.filter(isStored)
  const purge = async () => (await Promise.all(stored.map((f) => deps.purge(f.bucket_id, f.object_path)))).every(Boolean)

  // Servers in other countries keep their own copy, and a HEAD from here only
  // asks the nearest one. So the copies are told to go, and time must pass.
  let purged: boolean | null = null
  if (stored.length > 0 && hold.seconds_since_purge === null) purged = await purge()
  const copies = await checkCopies(hold, deps.head)
  if (purged === null && copies.some((c) => c.kind !== 'video' && c.open > 0)) purged = await purge()

  const settled = stored.length === 0 || (purged === null && (hold.seconds_since_purge ?? 0) >= PURGE_SETTLE_SECONDS)
  const closed = copies.every((c) => c.open === 0 && c.unknown === 0)
  const complete = settled && closed && hold.still_public.length === 0
  await deps.rpc('file_hold_copies', { p_hold_id: hold.id, p_all_closed: complete, p_purged: purged })
  const videoOpen = copies.some((c) => c.kind === 'video' && c.open > 0)
  return {
    status: 200,
    // "ok" means the files are held. Only "complete" means that no copy opens,
    // that the copies elsewhere had time to go, and that nothing else of the
    // same content is public.
    body: {
      ok: true, hold_id: hold.id, state: hold.state, complete, seconds: hold.seconds_held, still_public: hold.still_public,
      copies, checked_from: 'our server only',
      copies_elsewhere: purged === false ? 'could not be told to go: ask again' : settled ? 'told to go, time passed' : `told to go: ask again after ${PURGE_SETTLE_SECONDS} seconds`,
      ...(videoOpen ? { note: VIDEO_NOTE } : {}),
    },
  }
}

export async function handleFileHold(input: Record<string, unknown>, deps: HoldDeps): Promise<HoldAnswer> {
  if (input.action === 'check') {
    const holdId = uuid(input.hold_id)
    if (!holdId) return refuse('hold_id is required')
    const { data, error } = await deps.rpc('file_hold_get', { p_hold_id: holdId })
    if (error) return refuse(error.message)
    const hold = data as Hold | null
    if (!hold) return refuse('Hold not found', 404)
    if (hold.state !== 'held') return { status: 200, body: { ok: false, hold_id: hold.id, state: hold.state, complete: false } }
    return copiesAnswer(hold, deps)
  }

  const adminId = uuid(input.admin_id)
  if (!adminId) return refuse('admin_id is required')
  const reportId = input.report_id == null ? null : uuid(input.report_id)
  if (input.report_id != null && !reportId) return refuse('report_id is not valid')

  if (input.action === 'hold') {
    const subjectId = input.subject_id == null ? null : uuid(input.subject_id)
    if (input.subject_id != null && !subjectId) return refuse('subject_id is not valid')
    const { data, error } = await deps.rpc('file_hold_start', {
      p_admin_id: adminId,
      p_report_id: reportId,
      p_subject: typeof input.subject === 'string' ? input.subject : null,
      p_subject_id: subjectId,
      p_files: input.files ?? null,
    })
    if (error) return refuse(error.message)
    const hold = data as Hold
    if (hold.state === 'needs_subject') {
      return { status: 409, body: { ok: false, error: 'This report is about a whole profile: say which photo or video (subject and subject_id)', items: (data as { items: unknown }).items } }
    }
    if (hold.state === 'held') return copiesAnswer(hold, deps)
    if (hold.state !== 'holding') return { status: 409, body: { ok: false, hold_id: hold.id, state: hold.state } }

    // All or nothing: at the first file that does not move, the moved ones go back.
    const moved = hold.files.filter((f) => f.kept)
    let problem: string | undefined
    for (const f of hold.files.filter(isStored)) {
      if (f.kept) continue
      const { error: moveError } = await deps.move(f.bucket_id, f.object_path, heldName(hold, f), HELD_BUCKET)
      if (moveError) {
        problem = `${f.what}: ${moveError.message}`
        break
      }
      moved.push(f)
    }
    if (problem) for (const f of moved.filter(isStored)) await deps.move(HELD_BUCKET, heldName(hold, f), f.object_path, f.bucket_id)

    const done = await deps.rpc('file_hold_finish', { p_hold_id: hold.id })
    if (done.error) return { status: 500, body: { ok: false, hold_id: hold.id, state: 'holding', error: done.error.message } }
    const { state, left, still_public } = done.data as { state: string; left: string[]; still_public: string[] }
    if (state !== 'held') {
      return { status: 500, body: { ok: false, hold_id: hold.id, state, not_held: left, error: problem ?? 'A file is not where it should be' } }
    }
    return copiesAnswer({ ...hold, state, still_public, seconds_held: 0, seconds_since_purge: null }, deps)
  }

  if (input.action === 'release') {
    const holdId = uuid(input.hold_id)
    if (!holdId) return refuse('hold_id is required')
    if (input.answer_date != null && !(typeof input.answer_date === 'string' && DATE_RE.test(input.answer_date))) return refuse('answer_date must be YYYY-MM-DD')
    if (input.breaks_rules != null && typeof input.breaks_rules !== 'boolean') return refuse('breaks_rules must be true or false')
    const { data, error } = await deps.rpc('file_hold_release_start', {
      p_hold_id: holdId,
      p_admin_id: adminId,
      p_report_id: reportId,
      p_result: input.result ?? null,
      p_reason: input.reason ?? null,
      p_answer_date: input.answer_date ?? null,
      p_breaks_rules: input.breaks_rules ?? null,
      p_case_number: typeof input.case_number === 'string' ? input.case_number : null,
    })
    if (error) return refuse(error.message)
    const hold = data as Hold
    const stored = hold.files.filter(isStored)

    const problems: string[] = []
    let videosDeleted = true
    if (hold.release_result === 'delete') {
      if (stored.length > 0) {
        const { error: removeError } = await deps.remove(HELD_BUCKET, stored.map((f) => heldName(hold, f)))
        if (removeError) problems.push(removeError.message)
      }
      for (const f of hold.files) {
        if (!f.stream_uid) continue
        if ((await deps.deleteVideo(f.stream_uid)) !== 'deleted') {
          videosDeleted = false
          problems.push(`${f.what}: Cloudflare did not delete it`)
        }
      }
    } else {
      for (const f of stored.filter((x) => x.kept)) {
        const { error: moveError } = await deps.move(HELD_BUCKET, heldName(hold, f), f.object_path, f.bucket_id)
        if (moveError) problems.push(`${f.what}: ${moveError.message}`)
      }
    }
    const done = await deps.rpc('file_hold_release_finish', { p_hold_id: hold.id, p_videos_deleted: videosDeleted })
    if (done.error) return { status: 500, body: { ok: false, hold_id: hold.id, state: 'releasing', error: done.error.message } }
    const { state, left } = done.data as { state: string; left: string[] }
    const ok = state === (hold.release_result === 'delete' ? 'deleted' : 'returned')
    return { status: ok ? 200 : 500, body: { ok, hold_id: hold.id, state, ...(ok ? {} : { still_held: left, error: problems.join('; ') || 'A file is not where it should be' }) } }
  }

  return refuse('Unknown action')
}

export interface FileHoldReminderPayload { kind: 'file_hold_reminder'; report_id: string | null; held_since: string }

const MESES_ES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

// Spanish: only the founder reads it. It never says what the files are, nor how
// many: one photo is two files.
export function fileHoldReminder(p: FileHoldReminderPayload): { subject: string; lines: string[]; button?: { label: string; url: string }; foot: string } {
  const d = new Date(p.held_since)
  const desde = `${d.getUTCDate()} de ${MESES_ES[d.getUTCMonth()]} de ${d.getUTCFullYear()}`
  return {
    subject: 'Un caso con archivos retenidos: vuelve a preguntar a la autoridad',
    lines: [
      `Los archivos de este caso están retenidos desde el ${desde}. Nadie puede abrirlos en Hockia y no se borran solos.`,
      'Si la autoridad ya respondió por escrito, avísale a ingeniería. Si no, vuelve a preguntarle.',
      ...(p.report_id ? [] : ['Este caso no tiene un reporte.']),
    ],
    ...(p.report_id ? { button: { label: 'Ver el reporte', url: `https://inhockia.com/admin/reports?reporte=${encodeURIComponent(p.report_id)}` } } : {}),
    foot: 'Te lo recordamos cada 30 días.',
  }
}
