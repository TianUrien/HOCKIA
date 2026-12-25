/**
 * file-hold: hide one stored file without deleting it, or end that hold.
 *
 * Called only by engineering, from the database (public.run_file_hold), with
 * the server's own key; any other caller gets 401. The body names the admin
 * who decided, and the database refuses an id that is not an admin.
 * Rules and steps: docs/engineering/operations.md, "Hold one file".
 *
 * The file is never read, downloaded or signed here, and the log line carries
 * ids only.
 */
import { getServiceClient } from '../_shared/supabase-client.ts'
import { corsHeaders } from '../_shared/cors.ts'
import { assertServiceRole } from '../_shared/webhook-auth.ts'
import { captureException } from '../_shared/sentry.ts'
import { deleteStreamAsset } from '../_shared/cloudflare-stream.ts'
import { handleFileHold } from '../_shared/file-hold.ts'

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
      remove: async (bucket, path) => ({ error: (await supabase.storage.from(bucket).remove([path])).error }),
      deleteVideo: (uid) => deleteStreamAsset(uid, '[file-hold]', { releasingHold: true }),
    })
    console.log('[file-hold]', JSON.stringify({ action: input?.action, hold_id: answer.body.hold_id ?? null, state: answer.body.state ?? null, status: answer.status }))
    return json(answer.body, answer.status)
  } catch (err) {
    captureException(err, { functionName: 'file-hold' })
    return json({ ok: false, error: 'Unexpected error. Read file_holds before trying again.' }, 500)
  }
})
