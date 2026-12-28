/**
 * How much of the prepaid Stream storage one upload holds, and for how long.
 *
 * Cloudflare sets `maxDurationSeconds` aside from the moment an upload link is
 * made until it completes or the link expires, and refuses every new upload
 * once the storage is full. Each full match held 120 minutes, whatever its
 * real length, so a few open uploads stopped everyone's (25 to 27 December
 * 2026, SUPABASE-EDGE-FUNCTIONS-Q).
 *
 * Hold what the file needs: its length when the app sends it, otherwise the
 * most that fits in its size at a very low video quality (the installed apps
 * send only the size). Never more than the kind's own limit.
 */
const LOWEST_BITS_PER_SECOND = 300_000
const MIN_HOLD_SECONDS = 60
/** A slow phone, or one that stops for a while: 0.25 Mbit/s up. */
const SLOW_UPLOAD_BITS_PER_SECOND = 250_000
const MIN_LINK_SECONDS = 7200
/** Six hours. Unfinished uploads are hidden and removed counting on it (unfinished-uploads.test.ts). */
const MAX_LINK_SECONDS = 21600

export interface UploadPlan { maxDurationSeconds: number; expiry: string }

export function planStreamUpload(
  { limitSeconds, fileSize, durationSeconds, now = Date.now() }:
  { limitSeconds: number; fileSize: number; durationSeconds?: unknown; now?: number },
): UploadPlan {
  const known = typeof durationSeconds === 'number' && Number.isFinite(durationSeconds) && durationSeconds > 0
  // A margin over the length: phones and Cloudflare do not round it alike.
  const needed = known ? durationSeconds * 1.05 + 10 : (fileSize * 8) / LOWEST_BITS_PER_SECOND
  const linkSeconds = Math.min(MAX_LINK_SECONDS, Math.max(MIN_LINK_SECONDS, Math.ceil((fileSize * 8) / SLOW_UPLOAD_BITS_PER_SECOND)))
  return {
    maxDurationSeconds: Math.min(limitSeconds, Math.max(MIN_HOLD_SECONDS, Math.ceil(needed))),
    // Without milliseconds, as in Cloudflare's own example.
    expiry: new Date(now + linkSeconds * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z'),
  }
}

/** Cloudflare's error codes and short messages, for Sentry. Nothing else of the answer. */
export function cloudflareErrors(body: string): string {
  try {
    const errors = (JSON.parse(body) as { errors?: { code?: unknown; message?: unknown }[] }).errors ?? []
    return errors.map((e) => `${e.code ?? '?'} ${String(e.message ?? '').slice(0, 120)}`).join('; ') || 'no error listed'
  } catch {
    return body.trim().slice(0, 120) || 'empty answer'
  }
}
