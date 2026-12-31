/**
 * The longest upload link lasts six hours (functions/_shared/stream-upload-plan.ts;
 * a test compares them). Two more, because a video that did arrive also says
 * `pending_upload` until Cloudflare has prepared it.
 */
const HIDDEN_AFTER_HOURS = 8

/** Its file never arrived and no longer can: not shown, and removed at night two days after it was started. */
export function neverArrived(video: { status: string | null; created_at?: string | null }, now = Date.now()): boolean {
  if (video.status !== 'pending_upload' || !video.created_at) return false
  return now - Date.parse(video.created_at) > HIDDEN_AFTER_HOURS * 3_600_000
}
