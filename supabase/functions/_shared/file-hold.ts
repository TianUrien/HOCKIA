/**
 * Hold one file (migration 20261227100000): the steps, apart from the server
 * so they can be tested. Nothing here reads, downloads or signs a file. The
 * only storage calls are "move" and "remove", by address, and a HEAD request
 * that asks whether an old address still opens (the answer has no body).
 */

import type { RemovalNoticeOutcome } from './content-removed-email.ts'
import { emailButton, emailCard, emailHeading, emailSection, emailShell } from './email-shell.ts'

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
  /** Folder of the private copy: the hold that moved it, which may not be the one it is in now. */
  folder?: string
  /** there: something shows it. gone: its owner removed it. unclear: nobody can say. */
  place?: 'there' | 'gone' | 'unclear'
}

export interface Hold {
  id: string
  state: string
  release_result: 'return' | 'delete' | null
  /** The day its files are deleted (not illegal, but it breaks our rules). */
  delete_on?: string | null
  /** Its author may be under 18: under_18 (frozen) or age_not_confirmed. */
  author_minor?: string | null
  /** Which email would go if it breaks our rules. */
  author_email?: 'content' | 'both' | 'none'
  /** Whether its author was told that it came down (content-removed-email.ts). */
  notice?: { state: string; error: string | null; sent_at: string | null; later: string | null } | null
  /** Times as the database wrote them, for the sentence the founder can pass on. */
  held_at?: string
  copies_purged_at?: string | null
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
  /** Tells the author by email that it came down, and writes down what happened. */
  tellAuthor: (holdId: string) => Promise<RemovalNoticeOutcome>
}

export interface HoldAnswer {
  status: number
  body: Record<string, unknown>
}

const refuse = (error: string, status = 400): HoldAnswer => ({ status, body: { ok: false, error } })
const uuid = (v: unknown): string | null => (typeof v === 'string' && UUID_RE.test(v) ? v : null)
const isStored = (f: HoldFile): f is HoldFile & { bucket_id: string; object_path: string } => f.bucket_id !== null && f.object_path !== null
const heldName = (hold: Hold, f: HoldFile) => `${f.folder ?? hold.id}/${f.id}`
const filesOf = (hold: Hold) => hold.files.map((f) => ({ id: f.id, what: f.what, place: f.place }))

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

/**
 * A file's address is asked at our storage, which says nothing about a copy the
 * provider may still keep: so the word is never "closed" (measured 2026-12-25:
 * our storage had let go of it and the provider's copy still opened for 4 s).
 */
export type CopyLine =
  | { what: string; kind: 'original' | 'resized'; open: number; not_in_our_storage: number; unknown: number }
  | { what: string; kind: 'video'; permits_may_be_open: boolean }

/**
 * Asks for every copy at its old address. "Open" is any answer that would show
 * the file. No answer is "unknown", which is never counted as closed.
 */
export async function checkCopies(hold: Hold, head: HoldDeps['head']): Promise<CopyLine[]> {
  const lines: CopyLine[] = []
  for (const f of hold.files) {
    if (!isStored(f)) {
      lines.push({ what: f.what, kind: 'video', permits_may_be_open: hold.seconds_held < VIDEO_PERMIT_SECONDS })
      continue
    }
    const addresses = publicAddresses(f.bucket_id, f.object_path)
    const statuses = await Promise.all(addresses.map((a) => head(a.path)))
    for (const kind of ['original', 'resized'] as const) {
      const got = statuses.filter((_, i) => addresses[i].kind === kind)
      const open = got.filter((s) => s !== null && s < 400).length
      const gone = got.filter((s) => s !== null && [400, 403, 404, 410].includes(s)).length
      lines.push({ what: f.what, kind, open, not_in_our_storage: gone, unknown: got.length - open - gone })
    }
  }
  return lines
}

const MESES_ES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const diaUtc = (d: Date) => `${d.getUTCDate()} de ${MESES_ES[d.getUTCMonth()]} de ${d.getUTCFullYear()}`
const horaUtc = (d: Date) => `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`

/** What the founder can tell the authority, word for word (Legal, 2026-12-25). Only once complete. */
function sentenceForFounder(files: number, heldAt: string, purgedAt: string): string {
  const held = new Date(heldAt)
  const purged = new Date(purgedAt)
  const when = diaUtc(held) === diaUtc(purged) ? `A las ${horaUtc(purged)}` : `El ${diaUtc(purged)} a las ${horaUtc(purged)}`
  return `${files === 1 ? 'El archivo dejó' : `Los ${files} archivos dejaron`} de estar en nuestro almacenamiento el ${diaUtc(held)} a las ${horaUtc(held)} (UTC). ${when} pedimos borrar las copias de nuestro proveedor y esperamos 2 minutos. No podemos comprobar que no quede ninguna copia.`
}
const purgeRefused = (files: number) => files === 1
  ? 'El archivo ya no está en nuestro almacenamiento, pero nuestro proveedor no aceptó borrar sus copias. Todavía podría abrirse. Hay que volver a pedirlo.'
  : 'Los archivos ya no están en nuestro almacenamiento, pero nuestro proveedor no aceptó borrar sus copias. Todavía podrían abrirse. Hay que volver a pedirlo.'

async function copiesAnswer(hold: Hold, deps: HoldDeps): Promise<HoldAnswer> {
  const stored = hold.files.filter(isStored)
  const purge = async () => (await Promise.all(stored.map((f) => deps.purge(f.bucket_id, f.object_path)))).every(Boolean)

  // Servers in other countries keep their own copy, and a HEAD from here only
  // asks the nearest one. So the copies are told to go, and time must pass.
  let purged: boolean | null = null
  if (stored.length > 0 && hold.seconds_since_purge === null) purged = await purge()
  const copies = await checkCopies(hold, deps.head)
  const files = copies.filter((c) => c.kind !== 'video')
  if (purged === null && files.some((c) => c.open > 0)) purged = await purge()

  const settled = stored.length === 0 || (purged === null && (hold.seconds_since_purge ?? 0) >= PURGE_SETTLE_SECONDS)
  const videoOpen = copies.some((c) => c.kind === 'video' && c.permits_may_be_open)
  const complete = settled && !videoOpen && files.every((c) => c.open === 0 && c.unknown === 0) && hold.still_public.length === 0
  await deps.rpc('file_hold_copies', { p_hold_id: hold.id, p_all_closed: complete, p_purged: purged })
  const notes = [
    ...(purged === false ? [purgeRefused(stored.length)] : []),
    ...(complete && stored.length > 0 && hold.held_at && hold.copies_purged_at ? [sentenceForFounder(stored.length, hold.held_at, hold.copies_purged_at)] : []),
    ...(videoOpen ? [VIDEO_NOTE] : []),
  ]
  return {
    status: 200,
    // "ok" means the files are held. Only "complete" means that no copy opens,
    // that the copies elsewhere had time to go, and that nothing else of the
    // same content is public.
    body: {
      ok: true, hold_id: hold.id, state: hold.state, complete, seconds: hold.seconds_held, still_public: hold.still_public,
      files: filesOf(hold), copies, checked_from: 'our server only',
      copies_elsewhere: purged === false ? 'could not be told to go: ask again' : settled ? 'told to go, time passed' : `told to go: ask again after ${PURGE_SETTLE_SECONDS} seconds`,
      ...(notes.length > 0 ? { note: notes.join(' ') } : {}),
    },
  }
}

// For the founder, through engineering: what the person knows, and what happens next.
const minorLine = (why: string | null | undefined): string =>
  why === 'age_not_confirmed' ? 'No se le avisa: la cuenta está oculta porque no confirmó su fecha de nacimiento y puede ser de un menor.' : 'No se le avisa: la cuenta está congelada porque puede ser de un menor.'
/** Said before deciding, in "check". */
const wouldTell = (hold: Hold): string | undefined => {
  if (hold.author_minor) {
    const why = hold.author_minor === 'age_not_confirmed' ? 'oculta porque no confirmó su fecha de nacimiento y puede ser de un menor' : 'congelada porque puede ser de un menor'
    return `La cuenta está ${why}, así que no se le avisa. Antes de decidir: ¿la autoridad sabe que quien lo publicó puede ser menor?`
  }
  if (hold.author_email === 'both') return 'Si rompe las reglas, recibe un solo email: por el contenido y por su cuenta cerrada.'
  if (hold.author_email === 'content') return 'Si rompe las reglas, recibe un email por el contenido.'
  if (hold.author_email === 'none') return 'Si rompe las reglas, no recibe ningún email: ya lo había quitado, o la cuenta no existe.'
}
const toldLine = (hold: Hold): string => {
  switch (hold.notice?.state) {
    case 'sent': return 'La persona ya recibió el email con el motivo y la fecha. Si te escribe, el borrado se detiene hasta que le respondas.'
    case 'refused': return 'El email no puede llegarle. Quedó anotado, y el plazo corre igual.'
    case 'later': return 'Todavía no se le avisó. Los 30 días empiezan el día del email.'
    case 'withheld': return minorLine(hold.notice.error) + (hold.delete_on ? '' : ' La autoridad tiene que saberlo antes de eliminar algo. Vuelve a preguntarle y decide otra vez: mientras tanto no se borra nada.')
    default: return 'El email todavía no salió. Se vuelve a intentar cada noche, hasta 7 días, y nada se elimina antes.'
  }
}
const waitingAnswer = (hold: Hold): HoldAnswer => {
  const one = hold.files.length === 1
  const day = hold.delete_on ? ` ${one ? 'Su archivo se elimina' : 'Sus archivos se eliminan'} el ${diaUtc(new Date(`${hold.delete_on}T00:00:00Z`))}. Hasta ese día se puede deshacer.` : ''
  return {
    status: 200,
    body: { ok: true, hold_id: hold.id, state: 'waiting', delete_on: hold.delete_on ?? null, author: hold.notice ?? null, note: `El contenido ya no se ve en Hockia.${day} ${toldLine(hold)}` },
  }
}
/** Sends what is to be sent, then answers with what the database says. A failure to send is tried again at night. */
async function tellAndAnswer(hold: Hold, deps: HoldDeps): Promise<HoldAnswer> {
  if (hold.notice?.state === 'later') return waitingAnswer(hold)
  let problem: string | undefined
  try {
    await deps.tellAuthor(hold.id)
  } catch (err) {
    problem = err instanceof Error ? err.message : 'unknown'
  }
  const { data, error } = await deps.rpc('file_hold_get', { p_hold_id: hold.id })
  const answer = waitingAnswer(error || !data ? hold : data as Hold)
  if (problem) answer.body.email_problem = problem
  return answer
}

/** The release the database already accepted: files deleted or put back, then what is really there. */
async function endHold(hold: Hold, deps: Pick<HoldDeps, 'rpc' | 'move' | 'remove' | 'deleteVideo'>): Promise<HoldAnswer> {
  const stored = hold.files.filter(isStored)
  const problems: string[] = []
  let videosDeleted = true
  if (hold.release_result === 'delete') {
    if (stored.length > 0) {
      const { error } = await deps.remove(HELD_BUCKET, stored.map((f) => heldName(hold, f)))
      if (error) problems.push(error.message)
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
      const { error } = await deps.move(HELD_BUCKET, heldName(hold, f), f.object_path, f.bucket_id)
      if (error) problems.push(`${f.what}: ${error.message}`)
    }
  }
  const done = await deps.rpc('file_hold_release_finish', { p_hold_id: hold.id, p_videos_deleted: videosDeleted })
  if (done.error) return { status: 500, body: { ok: false, hold_id: hold.id, state: 'releasing', error: done.error.message } }
  const { state, left } = done.data as { state: string; left: string[] }
  const ok = state === (hold.release_result === 'delete' ? 'deleted' : 'returned')
  return { status: ok ? 200 : 500, body: { ok, hold_id: hold.id, state, ...(ok ? {} : { still_held: left, error: problems.join('; ') || 'A file is not where it should be' }) } }
}

export interface DueHoldCounts { due: number; deleted: number; failed: number; told: number; error?: string }

/** The nightly job: deletes the files whose 30 days are over. What fails is tried again the next night. */
export async function deleteDueHolds(deps: Pick<HoldDeps, 'rpc' | 'remove' | 'deleteVideo' | 'tellAuthor'>): Promise<DueHoldCounts> {
  const counts: DueHoldCounts = { due: 0, deleted: 0, failed: 0, told: 0 }
  // First whoever is still to be told: their days start with the email.
  const waiting = await deps.rpc('file_hold_notices_waiting', {})
  if (waiting.error) counts.error = `file_hold_notices_waiting: ${waiting.error.message}`
  for (const id of (waiting.data ?? []) as string[]) {
    try {
      if ((await deps.tellAuthor(id)) === 'sent') counts.told++
    } catch (err) {
      counts.error = `${id}: ${err instanceof Error ? err.message : 'unknown'}`
    }
  }
  const { data, error } = await deps.rpc('file_holds_due', {})
  if (error) return { ...counts, error: `file_holds_due: ${error.message}` }
  const holds = (data ?? []) as Hold[]
  counts.due = holds.length
  for (const hold of holds) {
    // Never a return: a list that says otherwise is not acted on.
    const answer = hold.release_result === 'delete'
      ? await endHold(hold, { ...deps, move: () => Promise.resolve({ error: { message: 'not here' } }) })
      : { body: { ok: false, error: 'not a deletion' } }
    if (answer.body.ok) counts.deleted++
    else {
      counts.failed++
      counts.error = `${hold.id}: ${answer.body.error}`
    }
  }
  return counts
}

export async function handleFileHold(input: Record<string, unknown>, deps: HoldDeps): Promise<HoldAnswer> {
  if (input.action === 'check') {
    const holdId = uuid(input.hold_id)
    if (!holdId) return refuse('hold_id is required')
    const { data, error } = await deps.rpc('file_hold_get', { p_hold_id: holdId })
    if (error) return refuse(error.message)
    const hold = data as Hold | null
    if (!hold) return refuse('Hold not found', 404)
    if (hold.state === 'waiting') return waitingAnswer(hold)
    if (hold.state !== 'held') return { status: 200, body: { ok: false, hold_id: hold.id, state: hold.state, complete: false } }
    const answer = await copiesAnswer(hold, deps)
    answer.body.author = wouldTell(hold)
    return answer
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
    if (input.founder_decided != null && typeof input.founder_decided !== 'boolean') return refuse('founder_decided must be true or false')
    if (input.notice != null && (typeof input.notice !== 'object' || Array.isArray(input.notice))) return refuse('notice must be an object')
    if (input.file_ids != null && !(Array.isArray(input.file_ids) && input.file_ids.length > 0 && input.file_ids.every(uuid))) return refuse('file_ids must list file ids')
    const { data, error } = await deps.rpc('file_hold_release_start', {
      p_hold_id: holdId,
      p_admin_id: adminId,
      p_report_id: reportId,
      p_result: input.result ?? null,
      p_reason: input.reason ?? null,
      p_answer_date: input.answer_date ?? null,
      p_breaks_rules: input.breaks_rules ?? null,
      p_case_number: typeof input.case_number === 'string' ? input.case_number : null,
      p_founder_decided: input.founder_decided ?? null,
      p_file_ids: input.file_ids ?? null,
      p_notice: input.notice ?? null,
    })
    if (error) return refuse(error.message)
    const hold = data as Hold
    // Not illegal, but it breaks our rules: taken down now, deleted by the nightly job.
    if (hold.state === 'waiting') return tellAndAnswer(hold, deps)
    return endHold(hold, deps)
  }

  // The silence ended, or a failed email should go now.
  if (input.action === 'notify') {
    const holdId = uuid(input.hold_id)
    if (!holdId) return refuse('hold_id is required')
    const { error } = await deps.rpc('file_hold_notice_now', { p_hold_id: holdId, p_admin_id: adminId, p_report_id: reportId })
    if (error) return refuse(error.message)
    return tellAndAnswer({ id: holdId, state: 'waiting', files: [] } as unknown as Hold, deps)
  }

  if (input.action === 'undo') {
    const holdId = uuid(input.hold_id)
    if (!holdId) return refuse('hold_id is required')
    const { data, error } = await deps.rpc('file_hold_undo', { p_hold_id: holdId, p_admin_id: adminId, p_report_id: reportId })
    if (error) return refuse(error.message)
    const hold = data as Hold
    return { status: 200, body: { ok: true, hold_id: hold.id, state: hold.state, files: filesOf(hold), note: 'Los archivos siguen retenidos y el contenido sigue sin verse. Hay que volver a decidir.' } }
  }

  return refuse('Unknown action')
}

export interface FileHoldReminderPayload {
  kind: 'file_hold_reminder'
  report_id: string | null
  held_since: string
  /** 30, 60, 90: which reminder it is. */
  days: number
  /** It came down and its author was not told yet: why. */
  tell?: 'authority_silence' | 'risk' | null
}

// Spanish: only the founder reads it. It never says what the files are, nor how
// many: one photo is two files. The days are said twice on purpose: an inbox
// folds away a second email of the same case with the same words.
export function fileHoldReminder(p: FileHoldReminderPayload): { subject: string; html: string; text: string } {
  const title = p.tell ? 'Falta avisarle a una persona' : 'Un caso con archivos retenidos'
  const lead = p.tell ? 'Quitamos algo suyo y todavía no se lo dijimos. Sus archivos no se borran hasta que reciba el email.' : `Los archivos de este caso están retenidos desde el ${diaUtc(new Date(p.held_since))}, hace ${p.days} días. Nadie puede abrirlos en Hockia y no se borran solos.`
  const ask = p.tell === 'risk' ? 'Si ya no hay riesgo, pide a ingeniería que envíe el email. Si todavía lo hay, no hagas nada.'
    : p.tell === 'authority_silence' ? 'Pregúntale a la autoridad si ya se le puede avisar. Si responde que sí por escrito, pide a ingeniería que envíe el email.'
    : 'Si la autoridad ya respondió por escrito, avísale a ingeniería. Si no, vuelve a preguntarle.'
  const foot = `Te lo recordamos cada 30 días. Este es el aviso de los ${p.days}\u00a0días.`
  const url = p.report_id ? `https://inhockia.com/admin/reports?reporte=${encodeURIComponent(p.report_id)}` : null
  const none = 'Este caso no tiene un reporte.'
  return {
    subject: p.tell ? 'Un caso con archivos retenidos: falta avisarle a la persona' : 'Un caso con archivos retenidos: vuelve a preguntar a la autoridad',
    html: emailShell({
      language: 'es',
      preview: p.tell ? `Hace ${p.days} días. Todavía no recibió el email.` : `Hace ${p.days} días. Vuelve a preguntar a la autoridad.`,
      inner: emailHeading(title, lead) + emailCard([emailSection('Qué hacer', ask), ...(url ? [] : [emailSection('Reporte', none)])]) + (url ? emailButton(url, 'Ver el reporte') : ''),
      footer: foot,
    }),
    text: [title, lead, ask, url ? `Ver el reporte: ${url}` : none, foot].join('\n\n'),
  }
}
