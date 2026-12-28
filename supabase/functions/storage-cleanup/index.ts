/**
 * storage-cleanup — drains public.storage_cleanup_queue through the Storage
 * API.
 *
 * WHY THIS EXISTS (audit 2026-08-27): the original drain,
 * public.process_storage_cleanup_queue(), ran `DELETE FROM storage.objects`
 * from pg_cron. Supabase forbids direct deletes on the storage tables
 * ("Direct deletion from storage tables is not allowed. Use the storage
 * API"), so every row failed, every night, forever — 68 rows on prod at 158
 * attempts each. Orphaned avatars, gallery photos and hard-deleted post
 * images were never removed: storage cost, and deleted content stayed
 * reachable by URL.
 *
 * Contract (mirrors the SQL function it replaces):
 *  - only rows queued for at least GRACE_DAYS are eligible (time to catch a
 *    wrong enqueue before a file is gone for good);
 *  - the database decides which rows are eligible
 *    (public.storage_cleanup_eligible): a photo of a post is kept back while
 *    the post is live, while an admin takedown of it can still be undone, and
 *    while a report about it is open. If that function cannot be read, this
 *    run deletes nothing;
 *  - rows that failed MAX_ATTEMPTS times are left alone for a human;
 *  - each object is removed via storage.from(bucket).remove([path]);
 *    "not found" counts as success (the goal is "gone", not "deleted by us");
 *  - videos live in Cloudflare, not in Storage: they are drained apart
 *    (_shared/video-cleanup.ts) and counted under `videos`;
 *  - held files whose 30 days are over (not illegal, but against our rules) are
 *    deleted last and counted under `holds` (_shared/file-hold.ts);
 *  - videos whose file never arrived are removed two days after they were
 *    started, once Cloudflare says it has nothing (_shared/unfinished-uploads.ts),
 *    and counted under `uploads`;
 *  - `{"only":"holds"}` or `{"only":"uploads"}` runs just that part; any
 *    other `only`, or a body that is not a JSON object, is refused, never read
 *    as "everything". An empty body, or `{}`, is everything (the nightly job);
 *  - before that, whoever is still to be told that their content came down gets
 *    the email (content-removed-email.ts), counted under `holds.told`;
 *  - success → processed_at set, last_error cleared; failure → attempts+1,
 *    last_error set. Never throws for a single bad row.
 *
 * Invoked daily by pg_cron (net.http_post, service_role bearer) and
 * manually with the same bearer. Any other caller gets 401.
 */
import { getServiceClient } from '../_shared/supabase-client.ts'
import { corsHeaders } from '../_shared/cors.ts'
import { assertServiceRole } from '../_shared/webhook-auth.ts'
import { captureException, captureMessage } from '../_shared/sentry.ts'
import { cleanUpVideos } from '../_shared/video-cleanup.ts'
import { removeUnfinishedUploads } from '../_shared/unfinished-uploads.ts'
import { deleteDueHolds } from '../_shared/file-hold.ts'
import { tellAuthorWith } from '../_shared/removal-notice-server.ts'
import { readOnly } from './request.ts'
import { deleteStreamAsset } from '../_shared/cloudflare-stream.ts'

const GRACE_DAYS = 7
const MAX_ATTEMPTS = 200
const BATCH = 200

type QueueRow = {
  id: string
  bucket_id: string
  object_path: string
  attempts: number
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  const unauthorized = assertServiceRole(req)
  if (unauthorized) return unauthorized

  const asked = readOnly(await req.text())
  if ('error' in asked) return json(asked, 400)

  const supabase = getServiceClient()
  if (asked.only === 'holds') return json({ holds: await endDueHolds(supabase) })
  if (asked.only === 'uploads') return json({ uploads: await endUnfinishedUploads(supabase) })
  const nowIso = new Date().toISOString()

  const { data: rows, error: selectError } = await supabase.rpc('storage_cleanup_eligible', {
    p_grace: `${GRACE_DAYS} days`,
    p_max_attempts: MAX_ATTEMPTS,
    p_limit: BATCH,
  })

  if (selectError) {
    captureException(selectError, { tags: { fn: 'storage-cleanup', step: 'select' } })
    return json({ error: 'select failed' }, 500)
  }

  let removed = 0
  let failed = 0
  for (const row of (rows ?? []) as QueueRow[]) {
    const { error: removeError } = await supabase.storage.from(row.bucket_id).remove([row.object_path])
    // Storage returns no error for missing objects in most cases; when it
    // does surface one, "not found" still means the goal state is reached.
    const notFound = removeError && /not found|does not exist/i.test(removeError.message)
    if (!removeError || notFound) {
      await supabase
        .from('storage_cleanup_queue')
        .update({ processed_at: nowIso, updated_at: nowIso, last_error: null })
        .eq('id', row.id)
      removed++
    } else {
      await supabase
        .from('storage_cleanup_queue')
        .update({ attempts: row.attempts + 1, last_error: removeError.message.slice(0, 500), updated_at: nowIso })
        .eq('id', row.id)
      failed++
    }
  }

  // deno-lint-ignore no-explicit-any
  const videos = await cleanUpVideos({ rpc: (name, args) => (supabase.rpc as any)(name, args) })
  if (videos.error) captureException(new Error(videos.error), { tags: { fn: 'storage-cleanup', step: 'videos' } })

  const holds = await endDueHolds(supabase)

  const uploads = await endUnfinishedUploads(supabase)

  return json({ eligible: rows?.length ?? 0, removed, failed, videos, holds, uploads })
})

async function endUnfinishedUploads(supabase: ReturnType<typeof getServiceClient>) {
  // deno-lint-ignore no-explicit-any
  const uploads = await removeUnfinishedUploads({ rpc: (name, args) => (supabase.rpc as any)(name, args) })
  if (uploads.error) captureException(new Error(uploads.error), { tags: { fn: 'storage-cleanup', step: 'uploads' } })
  // All of them failed: Cloudflare is down, or its answer is not the one we read.
  if (uploads.due > 0 && uploads.failed === uploads.due) captureMessage('No unfinished upload could be removed', 'warning', { functionName: 'storage-cleanup', extra: { videos: uploads.due } })
  // A real video its owner cannot see: its notice was lost. Repair it the same day.
  if (uploads.arrived > 0) captureMessage('Videos arrived at Cloudflare and their owners cannot see them', 'warning', { functionName: 'storage-cleanup', extra: { videos: uploads.arrived } })
  return uploads
}

async function endDueHolds(supabase: ReturnType<typeof getServiceClient>) {
  const holds = await deleteDueHolds({
    // deno-lint-ignore no-explicit-any
    rpc: (name, args) => (supabase.rpc as any)(name, args),
    remove: async (bucket, paths) => ({ error: (await supabase.storage.from(bucket).remove(paths)).error }),
    deleteVideo: (uid) => deleteStreamAsset(uid, '[storage-cleanup]', { releasingHold: true }),
    tellAuthor: tellAuthorWith(supabase, 'storage-cleanup'),
  })
  if (holds.error) captureException(new Error(holds.error), { tags: { fn: 'storage-cleanup', step: 'holds' } })
  return holds
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}
