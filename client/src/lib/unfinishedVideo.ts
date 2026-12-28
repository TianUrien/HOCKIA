/** No upload link lasts longer (functions/_shared/stream-upload-plan.ts; a test compares them). */
const LONGEST_LINK_HOURS = 6

/** Its file never arrived and no longer can: not shown, and removed at night two days after it was started. */
export function neverArrived(video: { status: string | null; created_at?: string | null }, now = Date.now()): boolean {
  if (video.status !== 'pending_upload' || !video.created_at) return false
  return now - Date.parse(video.created_at) > LONGEST_LINK_HOURS * 3_600_000
}
