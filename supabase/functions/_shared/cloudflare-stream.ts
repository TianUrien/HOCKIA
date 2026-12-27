/**
 * Cloudflare Stream asset deletion, shared by video-delete, delete-account
 * and admin-actions. Best-effort: a 404 counts as deleted (already gone);
 * any other failure is logged as an orphan for reconciliation and never
 * throws, so a Cloudflare outage can't block a user-facing delete.
 */

import { getServiceClient } from './supabase-client.ts'

export type StreamDeleteResult = 'deleted' | 'skipped' | 'failed'

const UID_RE = /^[0-9a-f]{32}$/i

/**
 * Which of these videos are held (migration 20261227100000). A held video is
 * neither played nor deleted. Throws when the list cannot be read, so the
 * caller keeps the video rather than guess. Holds are rare, so this reads
 * them all and can run next to the caller's own reads.
 */
export async function heldStreamUids(): Promise<Set<string>> {
  const { data, error } = await getServiceClient()
    .from('file_hold_files' as never).select('stream_uid').eq('active' as never, true as never).not('stream_uid' as never, 'is', null)
  if (error) throw new Error(`file_hold_files: ${error.message}`)
  return new Set(((data ?? []) as unknown as { stream_uid: string }[]).map((r) => r.stream_uid))
}

export async function deleteStreamAsset(
  uid: string | null | undefined,
  logPrefix = '[cloudflare-stream]',
  // Only file-hold passes this, when the founder ends a hold with "delete".
  { releasingHold = false, held = heldStreamUids }: { releasingHold?: boolean; held?: typeof heldStreamUids } = {},
): Promise<StreamDeleteResult> {
  const accountId = Deno.env.get('CF_ACCOUNT_ID')
  const apiToken = Deno.env.get('CF_STREAM_API_TOKEN')
  if (!uid || !accountId || !apiToken) return 'skipped'
  if (!UID_RE.test(uid)) {
    console.error(`${logPrefix} unexpected Stream uid format, not deleting: ${uid.slice(0, 40)}`)
    return 'failed'
  }
  if (!releasingHold) {
    try {
      if ((await held()).has(uid)) {
        console.log(`${logPrefix} video kept: it is held`)
        return 'skipped'
      }
    } catch (err) {
      console.error(`${logPrefix} ORPHANED Cloudflare asset cf_uid=${uid}: could not check holds`, err)
      return 'failed'
    }
  }
  try {
    const res = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/stream/${uid}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${apiToken}` }, signal: AbortSignal.timeout(10_000) },
    )
    if (res.ok || res.status === 404) return 'deleted'
    const detail = await res.text().catch(() => '')
    console.error(`${logPrefix} ORPHANED Cloudflare asset cf_uid=${uid} status=${res.status} ${detail.slice(0, 300)}`)
    return 'failed'
  } catch (err) {
    console.error(`${logPrefix} ORPHANED Cloudflare asset cf_uid=${uid}`, err)
    return 'failed'
  }
}

/**
 * Every Stream uid an account still has: its videos, and the reported ones it
 * deleted that wait for their report (migration 20261228120000). Deleting the
 * account does not wait for anything.
 */
export async function streamUidsOfAccount(userId: string, client = getServiceClient()): Promise<string[]> {
  const [own, kept] = await Promise.all([
    client.from('player_videos').select('cf_uid').eq('user_id', userId).not('cf_uid', 'is', null),
    client.from('kept_videos' as never).select('stream_uid').eq('owner_id' as never, userId as never).is('deleted_at' as never, null),
  ])
  if (own.error) throw new Error(own.error.message)
  // The nightly job would still delete these; do not lose the others over it.
  if (kept.error) console.error('[cloudflare-stream] kept_videos could not be read', kept.error.message)
  return [
    ...(own.data as { cf_uid: string }[]).map((v) => v.cf_uid),
    ...((kept.data ?? []) as unknown as { stream_uid: string }[]).map((v) => v.stream_uid),
  ]
}

/** Delete many assets with a small concurrency cap; returns per-outcome counts. */
export async function deleteStreamAssets(
  uids: Array<string | null | undefined>,
  logPrefix = '[cloudflare-stream]',
  concurrency = 4,
): Promise<Record<StreamDeleteResult, number>> {
  const unique = [...new Set(uids.filter((u): u is string => typeof u === 'string' && u.length > 0))]
  const counts: Record<StreamDeleteResult, number> = { deleted: 0, skipped: 0, failed: 0 }
  for (let i = 0; i < unique.length; i += concurrency) {
    const batch = unique.slice(i, i + concurrency)
    const results = await Promise.all(batch.map((uid) => deleteStreamAsset(uid, logPrefix)))
    for (const r of results) counts[r]++
  }
  return counts
}
