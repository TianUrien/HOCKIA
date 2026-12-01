// deno-lint-ignore-file no-explicit-any
/**
 * photo-variants — stores member photos at the sizes the app shows.
 *
 * WHY (founder request 2026-12-01, measured in production): the first request
 * for a photo at a size is resized on demand (1.9 to 3.0 s for the
 * full-screen size); a stored file needs no resize. See migration
 * 20261202100000_photo_variants.sql for the layout.
 *
 * Two callers:
 *  - service_role (pg_cron every 10 minutes, or by hand): `{}` works through
 *    public.photo_variants_pending and removes public.photo_variants_orphans.
 *    Optional `{ limit }`.
 *  - a signed-in member right after an upload: `{ bucket, path }` for a file
 *    in their own folder, so their new photo is ready within seconds.
 *
 * Idempotent: an existing variant is overwritten with the same bytes. A
 * failed render is recorded in photo_variant_failures and retried up to three
 * times by the cron.
 *
 * verify_jwt = true (config.toml): the gateway validates the token; the role
 * and subject are read from it here.
 */
import { getServiceClient } from '../_shared/supabase-client.ts'
import { getCorsHeaders } from '../_shared/cors.ts'
import { captureException } from '../_shared/sentry.ts'
import { isPhotoName, isSourceBucket, ownsObject, renderUrl, VARIANT_BUCKET, variantPath, VARIANTS } from '../_shared/photo-variants.ts'

const BATCH_DEFAULT = 24
const CONCURRENCY = 4
const RENDER_TIMEOUT_MS = 25_000

function claims(req: Request): { role?: string; sub?: string } | null {
  try {
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
    const part = token.split('.')[1]
    if (!part) return null
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/')
    return JSON.parse(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)))
  } catch {
    return null
  }
}

async function generate(supabase: any, baseUrl: string, bucket: string, name: string): Promise<void> {
  for (const v of VARIANTS) {
    const res = await fetch(renderUrl(baseUrl, bucket, name, v), { signal: AbortSignal.timeout(RENDER_TIMEOUT_MS) })
    if (!res.ok) throw new Error(`render ${v.key} ${res.status}`)
    const contentType = res.headers.get('content-type') ?? 'image/webp'
    if (!contentType.startsWith('image/')) throw new Error(`render ${v.key} returned ${contentType}`)
    const bytes = new Uint8Array(await res.arrayBuffer())
    if (bytes.byteLength === 0) throw new Error(`render ${v.key} empty`)
    const { error } = await supabase.storage
      .from(VARIANT_BUCKET)
      .upload(variantPath(bucket, name, v.key), bytes, { contentType, cacheControl: '31536000', upsert: true })
    if (error) throw new Error(`upload ${v.key}: ${error.message}`)
  }
}

async function recordFailure(supabase: any, bucket: string, name: string, message: string): Promise<void> {
  const { data } = await supabase
    .from('photo_variant_failures')
    .select('attempts')
    .eq('bucket_id', bucket)
    .eq('object_name', name)
    .maybeSingle()
  await supabase.from('photo_variant_failures').upsert({
    bucket_id: bucket,
    object_name: name,
    attempts: (data?.attempts ?? 0) + 1,
    last_error: message.slice(0, 500),
    updated_at: new Date().toISOString(),
  })
}

Deno.serve(async (req: Request) => {
  const cors = getCorsHeaders(req.headers.get('origin'))
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })

  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const who = claims(req)
  const baseUrl = Deno.env.get('SUPABASE_URL')!
  const supabase = getServiceClient() as any
  const body = await req.json().catch(() => ({})) as { bucket?: unknown; path?: unknown; limit?: unknown }

  try {
    // ── A member, for a file they just uploaded ──
    if (who?.role === 'authenticated') {
      const bucket = body.bucket
      const path = typeof body.path === 'string' ? body.path : ''
      if (!isSourceBucket(bucket) || !isPhotoName(path) || !ownsObject(who.sub, path)) return json({ error: 'Bad request' }, 400)
      try {
        await generate(supabase, baseUrl, bucket, path)
        return json({ ok: true })
      } catch (error) {
        await recordFailure(supabase, bucket, path, String((error as Error)?.message ?? error))
        return json({ ok: false })
      }
    }

    if (who?.role !== 'service_role') return json({ error: 'Unauthorized' }, 401)

    // ── The scheduler: backfill, store builds' uploads, retries, orphans ──
    const limit = Math.min(Math.max(Number(body.limit) || BATCH_DEFAULT, 1), 60)
    const { data: pending, error: pendingError } = await supabase.rpc('photo_variants_pending', { p_limit: limit })
    if (pendingError) throw pendingError

    const queue = [...(pending ?? [])] as { bucket_id: string; name: string }[]
    let done = 0
    let failed = 0
    await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
      for (let row = queue.shift(); row; row = queue.shift()) {
        try {
          await generate(supabase, baseUrl, row.bucket_id, row.name)
          done++
        } catch (error) {
          failed++
          await recordFailure(supabase, row.bucket_id, row.name, String((error as Error)?.message ?? error))
        }
      }
    }))

    const { data: orphans, error: orphanError } = await supabase.rpc('photo_variants_orphans', { p_limit: 100 })
    if (orphanError) throw orphanError
    const names = ((orphans ?? []) as { name: string }[]).map((o) => o.name)
    let removed = 0
    if (names.length > 0) {
      const { error } = await supabase.storage.from(VARIANT_BUCKET).remove(names)
      if (!error) removed = names.length
    }

    return json({ pending: pending?.length ?? 0, done, failed, removed })
  } catch (error) {
    captureException(error, { functionName: 'photo-variants' })
    return json({ error: 'Internal error' }, 500)
  }
})
