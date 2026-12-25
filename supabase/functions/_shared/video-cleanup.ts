import { deleteStreamAsset, type StreamDeleteResult } from './cloudflare-stream.ts'

/**
 * The nightly deletion of videos from Cloudflare: the ones we took down 30 days
 * ago, and the reported ones their owner deleted. The database decides which
 * (public.video_cleanup_eligible); if it cannot be read, nothing is deleted.
 */
export interface VideoCleanupDeps {
  // deno-lint-ignore no-explicit-any
  rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: any; error: { message: string } | null }>
  remove?: (uid: string) => Promise<StreamDeleteResult>
}
export interface VideoCleanupCounts { eligible: number; removed: number; failed: number; skipped: number; error?: string }

export async function cleanUpVideos({ rpc, remove = (uid) => deleteStreamAsset(uid, '[storage-cleanup]') }: VideoCleanupDeps): Promise<VideoCleanupCounts> {
  const counts: VideoCleanupCounts = { eligible: 0, removed: 0, failed: 0, skipped: 0 }
  const { data, error } = await rpc('video_cleanup_eligible', {})
  if (error) return { ...counts, error: `video_cleanup_eligible: ${error.message}` }
  const rows = (data ?? []) as { stream_uid: string; video_id: string }[]
  counts.eligible = rows.length
  for (const row of rows) {
    const result = await remove(row.stream_uid)
    // Held since it was listed, or no Cloudflare keys here: nothing happened, so nothing is written.
    if (result === 'skipped') { counts.skipped++; continue }
    const gone = result === 'deleted'
    const { error: writeError } = await rpc('video_cleanup_result', {
      p_stream_uid: row.stream_uid, p_video_id: row.video_id, p_error: gone ? null : 'Cloudflare did not delete it',
    })
    if (writeError) counts.error = `video_cleanup_result: ${writeError.message}`
    if (gone) counts.removed++
    else counts.failed++
  }
  return counts
}
