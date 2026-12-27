/**
 * file-hold: hide what was reported without deleting it, ask whether any copy
 * still opens, or end that hold.
 *
 * Called only by engineering, from the database (public.run_file_hold), with
 * the server's own key; any other caller gets 401. The body names the admin
 * who decided, and the database refuses an id that is not an admin.
 * Rules and steps: docs/engineering/operations.md, "Hold one file".
 *
 * No file is read, downloaded or signed here: the copies are asked for with
 * HEAD, whose answer has no body. The log line carries ids only.
 */
import { getServiceClient } from '../_shared/supabase-client.ts'
import { corsHeaders } from '../_shared/cors.ts'
import { assertServiceRole } from '../_shared/webhook-auth.ts'
import { captureException } from '../_shared/sentry.ts'
import { deleteStreamAsset } from '../_shared/cloudflare-stream.ts'
import { handleFileHold } from '../_shared/file-hold.ts'
import { tellAuthorWith } from '../_shared/removal-notice-server.ts'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  const unauthorized = assertServiceRole(req)
  if (unauthorized) return unauthorized
  if (req.method !== 'POST') return json({ ok: false, error: 'Method not allowed' }, 405)

  let input: Record<string, unknown>
  try {
    input = await req.json()
  } catch {
    return json({ ok: false, error: 'Invalid body' }, 400)
  }

  try {
    const supabase = getServiceClient()
    const answer = await handleFileHold(input ?? {}, {
      rpc: async (name, args) => {
        const { data, error } = await supabase.rpc(name as never, args as never)
        return { data, error }
      },
      move: async (bucket, from, to, destinationBucket) => ({ error: (await supabase.storage.from(bucket).move(from, to, { destinationBucket })).error }),
      remove: async (bucket, paths) => ({ error: (await supabase.storage.from(bucket).remove(paths)).error }),
      deleteVideo: (uid) => deleteStreamAsset(uid, '[file-hold]', { releasingHold: true }),
      tellAuthor: tellAuthorWith(supabase, 'file-hold'),
      purge: async (bucket, path) => {
        try {
          const file = supabase.storage.from(bucket)
          const done = await Promise.all([file.purgeCache(path), file.purgeCache(path, { transformations: true })])
          for (const { error } of done) if (error) console.error('[file-hold] purge failed', error.message)
          return done.every(({ error }) => !error)
        } catch (err) {
          console.error('[file-hold] purge failed', err instanceof Error ? err.message : 'unknown')
          return false
        }
      },
      head: async (path) => {
        try {
          // No key: exactly what a visitor would get.
          const res = await fetch(`${Deno.env.get('SUPABASE_URL')}/storage/v1/${path}`, { method: 'HEAD', signal: AbortSignal.timeout(8_000) })
          return res.status
        } catch {
          return null
        }
      },
    })
    console.log('[file-hold]', JSON.stringify({ action: input?.action, hold_id: answer.body.hold_id ?? null, state: answer.body.state ?? null, status: answer.status }))
    return json(answer.body, answer.status)
  } catch (err) {
    captureException(err, { functionName: 'file-hold' })
    return json({ ok: false, error: 'Unexpected error. Read file_holds before trying again.' }, 500)
  }
})
