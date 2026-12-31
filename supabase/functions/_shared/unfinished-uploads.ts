import { deleteStreamAsset, type StreamDeleteResult } from './cloudflare-stream.ts'

/**
 * The nightly removal of videos whose file never arrived. The database says
 * which rows waited too long (public.unfinished_uploads_due) and Cloudflare
 * says whether the file is there: a video that did arrive, and only its notice
 * was lost, is never removed.
 */
export interface UnfinishedUploadsDeps {
  // deno-lint-ignore no-explicit-any
  rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: any; error: { message: string } | null }>
  state?: (uid: string) => Promise<StreamState>
  remove?: (uid: string) => Promise<StreamDeleteResult>
}
/** `arrived`: Cloudflare has the file. `failed`: not known, so nothing was done. */
export interface UnfinishedUploadsCounts { due: number; removed: number; arrived: number; failed: number; error?: string }
/** 'unknown' is any answer that is not one of the other three. */
export type StreamState = 'waiting' | 'gone' | 'arrived' | 'unknown'

export async function removeUnfinishedUploads(
  { rpc, state = streamState, remove = (uid) => deleteStreamAsset(uid, '[storage-cleanup]') }: UnfinishedUploadsDeps,
): Promise<UnfinishedUploadsCounts> {
  const counts: UnfinishedUploadsCounts = { due: 0, removed: 0, arrived: 0, failed: 0 }
  const { data, error } = await rpc('unfinished_uploads_due', {})
  if (error) return { ...counts, error: `unfinished_uploads_due: ${error.message}` }
  const rows = (data ?? []) as { video_id: string; stream_uid: string | null }[]
  counts.due = rows.length
  for (const row of rows) {
    // No id: Cloudflare never made a link for it.
    const now = row.stream_uid ? await state(row.stream_uid) : 'gone'
    if (now === 'arrived') { counts.arrived++; continue }
    if (now === 'unknown') { counts.failed++; continue }
    if (now === 'waiting' && (await remove(row.stream_uid!)) !== 'deleted') { counts.failed++; continue }
    const { data: done, error: rowError } = await rpc('remove_unfinished_upload', { p_video_id: row.video_id })
    if (rowError) counts.error = `remove_unfinished_upload: ${rowError.message}`
    if (done === true) counts.removed++
    else counts.failed++
  }
  return counts
}

/** What Cloudflare has for a video. */
export async function streamState(uid: string, request: typeof fetch = fetch): Promise<StreamState> {
  const accountId = Deno.env.get('CF_ACCOUNT_ID')
  const apiToken = Deno.env.get('CF_STREAM_API_TOKEN')
  if (!accountId || !apiToken || !/^[0-9a-f]{32}$/i.test(uid)) return 'unknown'
  try {
    const res = await request(`https://api.cloudflare.com/client/v4/accounts/${accountId}/stream/${uid}`, {
      headers: { Authorization: `Bearer ${apiToken}` }, signal: AbortSignal.timeout(10_000),
    })
    const body = await res.text()
    if (res.status === 404) return 'gone'
    return res.ok ? readStreamState(body, Date.now()) : 'unknown'
  } catch {
    return 'unknown'
  }
}

/**
 * Waiting only when it says so and its link has ended. `uploaded` says nothing:
 * Cloudflare sets it when the link is made (all 701 videos of 28 December 2026,
 * arrived or not).
 */
export function readStreamState(body: string, now: number): StreamState {
  try {
    const video = (JSON.parse(body) as { result?: { status?: { state?: string }; uploadExpiry?: string | null } }).result
    const state = video?.status?.state
    if (state === 'pendingupload') return Date.parse(video?.uploadExpiry ?? '') < now ? 'waiting' : 'unknown'
    return state ? 'arrived' : 'unknown'
  } catch {
    return 'unknown'
  }
}
