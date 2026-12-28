// deno-lint-ignore-file no-explicit-any
// Runs the real function against an invented database and email service
// (fault 87): a frozen or a blocked account never gets the sign-up reminder.
import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'

const ACCOUNTS: Record<string, Record<string, unknown>> = {
  normal: { is_blocked: false, frozen_minor_at: null },
  frozen: { is_blocked: false, frozen_minor_at: '2026-12-25T10:00:00Z' },
  blocked: { is_blocked: true, frozen_minor_at: null },
}

Deno.test({ name: 'only the normal account gets the reminder; every row is closed', sanitizeOps: false, sanitizeResources: false }, async () => {
  const sentTo: string[] = []
  const closed: string[] = []
  const realFetch = globalThis.fetch
  const realServe = Deno.serve
  let handler!: (req: Request) => Promise<Response>
  Deno.env.set('SUPABASE_URL', 'http://invented.test')
  Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'invented')
  Deno.env.set('RESEND_API_KEY', 'invented')
  Deno.env.delete('EMAIL_ALLOWED_RECIPIENTS')
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
  globalThis.fetch = (async (input: any, init?: any) => {
    const req = input instanceof Request ? input : new Request(input, init)
    const url = new URL(req.url)
    if (url.hostname === 'api.resend.com') {
      sentTo.push(...[(await req.json()).to].flat())
      return reply({ id: 'invented' })
    }
    const id = (url.searchParams.get('id') ?? '').replace('eq.', '')
    if (url.pathname.endsWith('/onboarding_reminder_queue') && req.method === 'PATCH') {
      closed.push(id)
      return new Response(null, { status: 204 })
    }
    if (url.pathname.endsWith('/profiles') && (url.searchParams.get('select') ?? '').includes('onboarding_completed')) {
      const row: Record<string, unknown> = { id, email: `${id}@example.test`, full_name: null, is_test_account: false, onboarding_completed: false, ...ACCOUNTS[id] }
      // As the database does: only the columns the function asked for.
      return reply(Object.fromEntries(url.searchParams.get('select')!.split(',').map((c) => [c.trim(), row[c.trim()]])))
    }
    // No stored template: the function writes the email itself.
    if (url.pathname.endsWith('/email_templates')) return reply({ code: 'PGRST116', message: 'no rows' }, 406)
    if (url.pathname.endsWith('/profiles')) return reply({ ui_language: 'en' })
    return reply([])
  }) as typeof fetch
  ;(Deno as any).serve = (h: typeof handler) => { handler = h }
  try {
    await import('./index.ts')
    const token = `x.${btoa(JSON.stringify({ role: 'service_role' }))}.x`
    for (const id of Object.keys(ACCOUNTS)) {
      const res = await handler(new Request('http://localhost', {
        method: 'POST', headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ type: 'INSERT', table: 'onboarding_reminder_queue', record: { id: `row-${id}`, recipient_id: id, reminder_number: 1 } }),
      }))
      assertEquals(res.status, 200, id)
      await res.body?.cancel()
    }
  } finally {
    globalThis.fetch = realFetch
    ;(Deno as any).serve = realServe
  }
  assertEquals(sentTo, ['normal@example.test'])
  assertEquals(closed, ['row-normal', 'row-frozen', 'row-blocked'])
})
