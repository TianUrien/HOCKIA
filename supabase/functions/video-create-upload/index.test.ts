// deno-lint-ignore-file no-explicit-any
// Runs the real function against an invented database and Cloudflare: what it
// asks Cloudflare to hold, and what happens when Cloudflare refuses.
import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'

Deno.test({ name: 'a short match holds its own length for a while; a refusal is a 502 and leaves no row', sanitizeOps: false, sanitizeResources: false }, async () => {
  const realFetch = globalThis.fetch
  const realServe = Deno.serve
  let handler!: (req: Request) => Promise<Response>
  let full = false
  let asked: Record<string, string> = {}
  const deleted: string[] = []
  for (const [k, v] of Object.entries({ SUPABASE_URL: 'http://invented.test', SUPABASE_SERVICE_ROLE_KEY: 'invented', CF_ACCOUNT_ID: 'invented', CF_STREAM_API_TOKEN: 'invented' })) Deno.env.set(k, v)
  Deno.env.delete('SENTRY_DSN')
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
  globalThis.fetch = (async (input: any, init?: any) => {
    const req = input instanceof Request ? input : new Request(input, init)
    const url = new URL(req.url)
    if (url.hostname === 'api.cloudflare.com') {
      asked = Object.fromEntries(req.headers.get('Upload-Metadata')!.split(',').map((p) => { const [k, v] = p.split(' '); return [k, v ? atob(v) : ''] }))
      return full
        ? reply({ errors: [{ code: 10011, message: 'invented: storage is full' }] }, 413)
        : new Response(null, { status: 201, headers: { Location: 'https://upload.invented.test/1', 'stream-media-id': 'a'.repeat(32) } })
    }
    if (url.pathname.endsWith('/auth/v1/user')) return reply({ id: 'member', aud: 'authenticated' })
    if (url.pathname.endsWith('/profiles')) return reply({ role: 'player' })
    if (url.pathname.includes('/rpc/')) return reply({ allowed: true })
    if (url.pathname.endsWith('/player_videos')) {
      if (req.method === 'DELETE') deleted.push(url.searchParams.get('id')!)
      return req.method === 'POST' ? reply({ id: 'video-1' }, 201) : new Response(null, { status: 204 })
    }
    return reply([])
  }) as typeof fetch
  ;(Deno as any).serve = (h: typeof handler) => { handler = h }
  const upload = (body: Record<string, unknown>) => handler(new Request('http://localhost', {
    method: 'POST', headers: { authorization: 'Bearer invented' }, body: JSON.stringify({ title: 'Match', kind: 'full_match', fileSize: 80_000_000, ...body }),
  }))
  try {
    await import('./index.ts')
    const before = Date.now()
    const ok = await upload({ durationSeconds: 50 })
    assertEquals([ok.status, (await ok.json()).videoId], [200, 'video-1'])
    assertEquals(asked.maxdurationseconds, '63')
    const minutes = (Date.parse(asked.expiry) - before) / 60_000
    assertEquals(minutes > 118 && minutes < 122, true, asked.expiry)
    assertEquals('requiresignedurls' in asked && asked.hockiavideoid === 'video-1', true)

    await (await upload({})).body?.cancel()
    assertEquals(asked.maxdurationseconds, '2134') // an installed app: by size

    full = true
    const refused = await upload({ durationSeconds: 50 })
    assertEquals([refused.status, (await refused.json()).error], [502, 'cloudflare_upload_init_failed'])
    assertEquals(deleted, ['eq.video-1'])
  } finally {
    globalThis.fetch = realFetch
    ;(Deno as any).serve = realServe
  }
})
