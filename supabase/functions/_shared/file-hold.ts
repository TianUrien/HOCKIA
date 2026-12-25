/**
 * Hold one file (migration 20261227100000): the steps, apart from the server
 * so they can be tested. Nothing here reads, downloads or signs the file: the
 * only storage calls are "move" and "remove", by address.
 */

export const HELD_BUCKET = 'held-files'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export interface HoldRow {
  id: string
  kind: 'file' | 'video'
  bucket_id: string | null
  object_path: string | null
  stream_uid: string | null
  state: string
  release_result: 'return' | 'delete' | null
}

export interface HoldDeps {
  rpc: (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>
  move: (bucket: string, from: string, to: string, destinationBucket: string) => Promise<{ error: { message: string } | null }>
  remove: (bucket: string, path: string) => Promise<{ error: { message: string } | null }>
  deleteVideo: (uid: string) => Promise<'deleted' | 'skipped' | 'failed'>
}

export interface HoldAnswer {
  status: number
  body: Record<string, unknown>
}

const refuse = (error: string, status = 400): HoldAnswer => ({ status, body: { ok: false, error } })
const uuid = (v: unknown): string | null => (typeof v === 'string' && UUID_RE.test(v) ? v : null)

/** Supabase returns a composite as an object, or as a one-row list. */
const row = (data: unknown): HoldRow => (Array.isArray(data) ? data[0] : data) as HoldRow

export async function handleFileHold(input: Record<string, unknown>, deps: HoldDeps): Promise<HoldAnswer> {
  const adminId = uuid(input.admin_id)
  if (!adminId) return refuse('admin_id is required')
  const reportId = input.report_id == null ? null : uuid(input.report_id)
  if (input.report_id != null && !reportId) return refuse('report_id is not valid')

  if (input.action === 'hold') {
    const videoId = input.video_id == null ? null : uuid(input.video_id)
    if (input.video_id != null && !videoId) return refuse('video_id is not valid')
    const { data, error } = await deps.rpc('file_hold_start', {
      p_admin_id: adminId,
      p_report_id: reportId,
      p_bucket: typeof input.bucket === 'string' ? input.bucket : null,
      p_path: typeof input.path === 'string' ? input.path : null,
      p_video_id: videoId,
    })
    if (error) return refuse(error.message)
    const hold = row(data)
    if (hold.kind === 'video' || hold.state !== 'holding') return { status: 200, body: { ok: hold.state === 'held', hold_id: hold.id, state: hold.state } }

    const moved = await deps.move(hold.bucket_id!, hold.object_path!, hold.id, HELD_BUCKET)
    const done = await deps.rpc('file_hold_finish', { p_hold_id: hold.id })
    if (done.error) return { status: 500, body: { ok: false, hold_id: hold.id, state: 'holding', error: done.error.message } }
    const ok = done.data === 'held'
    return { status: ok ? 200 : 500, body: { ok, hold_id: hold.id, state: done.data, ...(ok ? {} : { error: moved.error?.message ?? 'The file is not where it should be' }) } }
  }

  if (input.action === 'release') {
    const holdId = uuid(input.hold_id)
    if (!holdId) return refuse('hold_id is required')
    if (input.answer_date != null && !(typeof input.answer_date === 'string' && DATE_RE.test(input.answer_date))) return refuse('answer_date must be YYYY-MM-DD')
    const { data, error } = await deps.rpc('file_hold_release_start', {
      p_hold_id: holdId,
      p_admin_id: adminId,
      p_report_id: reportId,
      p_result: input.result ?? null,
      p_reason: input.reason ?? null,
      p_answer_date: input.answer_date ?? null,
      p_case_number: typeof input.case_number === 'string' ? input.case_number : null,
    })
    if (error) return refuse(error.message)
    const hold = row(data)

    let problem: string | undefined
    let videoDeleted = false
    if (hold.kind === 'video') {
      if (hold.release_result === 'delete') {
        videoDeleted = (await deps.deleteVideo(hold.stream_uid!)) === 'deleted'
        if (!videoDeleted) problem = 'Cloudflare did not delete the video'
      }
    } else if (hold.release_result === 'delete') {
      problem = (await deps.remove(HELD_BUCKET, hold.id)).error?.message
    } else {
      problem = (await deps.move(HELD_BUCKET, hold.id, hold.object_path!, hold.bucket_id!)).error?.message
    }
    const done = await deps.rpc('file_hold_release_finish', { p_hold_id: hold.id, p_video_deleted: videoDeleted })
    if (done.error) return { status: 500, body: { ok: false, hold_id: hold.id, state: 'releasing', error: done.error.message } }
    const ok = done.data === (hold.release_result === 'delete' ? 'deleted' : 'returned')
    return { status: ok ? 200 : 500, body: { ok, hold_id: hold.id, state: done.data, ...(ok ? {} : { error: problem ?? 'The file is not where it should be' }) } }
  }

  return refuse('Unknown action')
}

// ── The founder's reminder ──────────────────────────────────────────────

export interface FileHoldReminderPayload {
  kind: 'file_hold_reminder'
  report_id: string | null
  held_since: string
  files: number
}

const MESES_ES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

// Spanish: only the founder reads it. It never says what the file is.
export function fileHoldReminderLines(p: FileHoldReminderPayload): { subject: string; lines: string[] } {
  const d = new Date(p.held_since)
  const desde = `${d.getUTCDate()} de ${MESES_ES[d.getUTCMonth()]} de ${d.getUTCFullYear()}`
  const uno = p.files === 1
  return {
    subject: uno ? 'Hay un archivo retenido: vuelve a preguntar a la autoridad' : `Hay ${p.files} archivos retenidos: vuelve a preguntar a la autoridad`,
    lines: [
      `${uno ? 'El archivo sigue retenido' : 'Los archivos siguen retenidos'} desde el ${desde}. Nadie puede verlo${uno ? '' : 's'} y no se borra${uno ? '' : 'n'} solo${uno ? '' : 's'}.`,
      p.report_id ? `Reporte: ${p.report_id}` : 'No tiene un reporte asociado.',
      'Si la autoridad ya respondió por escrito, avísale a ingeniería. Si no respondió, vuelve a preguntarle.',
      'Te lo recordamos cada 30 días.',
    ],
  }
}
