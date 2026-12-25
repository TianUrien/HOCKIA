// deno-lint-ignore-file no-explicit-any
/**
 * Deno test for email-sender.ts Sentry integration.
 *
 * Verifies captureException fires on every error path:
 *   - Resend API errors (non-retryable)
 *   - Retry exhaustion (individual + batch)
 *   - Database recording failures
 *   - No Sentry on success
 *
 * Run:  deno test supabase/functions/_shared/email-sender.test.ts --no-check --allow-env --allow-net
 */

// ---------------------------------------------------------------------------
// Environment setup — must happen BEFORE importing email-sender/sentry
// ---------------------------------------------------------------------------

Deno.env.set('SENTRY_DSN', 'https://abc123@o123.ingest.sentry.io/456')
Deno.env.set('PUBLIC_SITE_URL', 'https://staging.inhockia.com')

// ---------------------------------------------------------------------------
// Intercept global fetch — captures both Resend and Sentry calls
// ---------------------------------------------------------------------------

const _originalFetch = globalThis.fetch
let fetchStub: ((input: string | URL | Request, init?: RequestInit) => Promise<Response>) | null = null

globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
  if (fetchStub) return fetchStub(input, init)
  return _originalFetch(input, init)
}) as typeof fetch

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

let sentryFetchCalls: string[] = []

function resetState() {
  sentryFetchCalls = []
  fetchStub = null
}

function createMockSupabase(
  insertError: { message: string } | null = null,
  suppressedEmails: string[] = [],
) {
  return {
    rpc: (_fn: string, args: { p_emails: string[] }) => Promise.resolve({ data: suppressedEmails.filter((e) => args.p_emails?.some((a) => a.toLowerCase() === e.toLowerCase())), error: null }),
    from: (_table: string) => ({
      insert: (_rows: any) => Promise.resolve({
        error: insertError,
        data: null,
      }),
    }),
  } as any
}

function createMockLogger() {
  const logs: Array<{ level: string; message: string; meta?: any }> = []
  return {
    logger: {
      info: (msg: string, meta?: any) => logs.push({ level: 'info', message: msg, meta }),
      warn: (msg: string, meta?: any) => logs.push({ level: 'warn', message: msg, meta }),
      error: (msg: string, meta?: any) => logs.push({ level: 'error', message: msg, meta }),
    },
    logs,
  }
}

function getUrl(input: string | URL | Request): string {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.href
  return input.url
}

function makeFetchStub(resendStatus: number, resendBody: any) {
  return async (input: string | URL | Request, _init?: RequestInit) => {
    const url = getUrl(input)
    if (url.includes('sentry.io')) {
      sentryFetchCalls.push(url)
      return new Response('ok', { status: 200 })
    }
    return new Response(JSON.stringify(resendBody), { status: resendStatus })
  }
}

// ---------------------------------------------------------------------------
// Import email-sender (after env is configured)
// ---------------------------------------------------------------------------

const { sendTrackedEmail, sendTrackedBatch } = await import('./email-sender.ts')

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

Deno.test('sendTrackedEmail — Resend API 400 triggers Sentry', async () => {
  resetState()
  fetchStub = makeFetchStub(400, { message: 'Invalid email' })
  const { logger } = createMockLogger()

  const result = await sendTrackedEmail({
    supabase: createMockSupabase(),
    resendApiKey: 'test-key',
    to: 'bad@test.com',
    subject: 'Test',
    html: '<p>Test</p>',
    text: 'Test',
    templateKey: 'test_api_error',
    logger,
  })

  if (result.success) throw new Error('Expected failure')
  if (!result.error?.includes('400')) throw new Error(`Unexpected error: ${result.error}`)
  if (sentryFetchCalls.length === 0) throw new Error('Expected Sentry envelope')
  console.log(`  ✓ Sentry fired (${sentryFetchCalls.length} call(s))`)
})

Deno.test('sendTrackedEmail — retry exhaustion triggers Sentry', async () => {
  resetState()
  fetchStub = makeFetchStub(500, 'Internal Server Error')
  const { logger } = createMockLogger()

  const result = await sendTrackedEmail({
    supabase: createMockSupabase(),
    resendApiKey: 'test-key',
    to: 'retry@test.com',
    subject: 'Test',
    html: '<p>Test</p>',
    text: 'Test',
    templateKey: 'test_retry_exhaust',
    logger,
  })

  if (result.success) throw new Error('Expected failure')
  if (sentryFetchCalls.length === 0) throw new Error('Expected Sentry after retry exhaustion')
  console.log(`  ✓ Sentry fired after retries (${sentryFetchCalls.length} call(s))`)
})

Deno.test('sendTrackedEmail — DB recording failure triggers Sentry', async () => {
  resetState()
  fetchStub = makeFetchStub(200, { id: 'resend-123' })
  const { logger } = createMockLogger()

  const result = await sendTrackedEmail({
    supabase: createMockSupabase({ message: 'unique constraint violation' }),
    resendApiKey: 'test-key',
    to: 'user@test.com',
    subject: 'Test',
    html: '<p>Test</p>',
    text: 'Test',
    templateKey: 'test_db_fail',
    logger,
  })

  // Email itself succeeds
  if (!result.success) throw new Error('Expected send success')
  // DB failure should trigger Sentry
  if (sentryFetchCalls.length === 0) throw new Error('Expected Sentry for DB failure')
  console.log(`  ✓ Sentry fired for DB failure (${sentryFetchCalls.length} call(s))`)
})

Deno.test('sendTrackedBatch — batch API error triggers Sentry', async () => {
  resetState()
  fetchStub = makeFetchStub(403, { message: 'Forbidden' })
  const { logger } = createMockLogger()

  const result = await sendTrackedBatch({
    supabase: createMockSupabase(),
    resendApiKey: 'test-key',
    recipients: [
      { email: 'a@test.com', recipientRole: 'player' },
      { email: 'b@test.com', recipientRole: 'coach' },
    ],
    subject: 'Batch Test',
    html: '<p>Test</p>',
    text: 'Test',
    templateKey: 'test_batch_error',
    logger,
  })

  if (result.stats.failed === 0) throw new Error('Expected failures')
  if (sentryFetchCalls.length === 0) throw new Error('Expected Sentry for batch API error')
  console.log(`  ✓ Sentry fired for batch error (${sentryFetchCalls.length} call(s))`)
})

Deno.test('sendTrackedBatch — a recipient without an address is left out, the rest still go', async () => {
  resetState()
  const bodies: string[] = []
  fetchStub = (_url, init?: RequestInit) => {
    bodies.push(String(init?.body ?? ''))
    return Promise.resolve(new Response(JSON.stringify({ data: [{ id: 'r1' }] }), { status: 200 }))
  }
  const { logger } = createMockLogger()
  const result = await sendTrackedBatch({
    supabase: createMockSupabase(),
    resendApiKey: 'test-key',
    recipients: [{ email: '', recipientRole: 'player' }, { email: 'a@test.com', recipientRole: 'player' }],
    subject: 'Batch', html: '<p>Test</p>', text: 'Test', templateKey: 'test_batch_blank', logger,
  })
  if (result.stats.failed !== 0) throw new Error('Expected no failures')
  if (!bodies.some((b) => b.includes('a@test.com'))) throw new Error('Expected the real address to be mailed')
  if (bodies.some((b) => /"to":\s*(\[\s*)?""/.test(b))) throw new Error('An empty address reached Resend')
})

Deno.test('sendTrackedBatch — DB batch recording failure triggers Sentry', async () => {
  resetState()
  fetchStub = makeFetchStub(200, { data: [{ id: 'b-1' }, { id: 'b-2' }] })
  const { logger } = createMockLogger()

  const result = await sendTrackedBatch({
    supabase: createMockSupabase({ message: 'connection timeout' }),
    resendApiKey: 'test-key',
    recipients: [
      { email: 'a@test.com', recipientRole: 'player' },
      { email: 'b@test.com', recipientRole: 'coach' },
    ],
    subject: 'Batch Test',
    html: '<p>Test</p>',
    text: 'Test',
    templateKey: 'test_batch_db',
    logger,
  })

  if (result.stats.sent === 0) throw new Error('Expected some sends')
  if (sentryFetchCalls.length === 0) throw new Error('Expected Sentry for DB batch recording failure')
  console.log(`  ✓ Sentry fired for batch DB failure (${sentryFetchCalls.length} call(s))`)
})

Deno.test('sendTrackedEmail — success does NOT trigger Sentry', async () => {
  resetState()
  fetchStub = makeFetchStub(200, { id: 'resend-ok' })
  const { logger } = createMockLogger()

  const result = await sendTrackedEmail({
    supabase: createMockSupabase(),
    resendApiKey: 'test-key',
    to: 'happy@test.com',
    subject: 'Test',
    html: '<p>Test</p>',
    text: 'Test',
    templateKey: 'test_success',
    logger,
  })

  if (!result.success) throw new Error('Expected success')
  if (sentryFetchCalls.length > 0) throw new Error(`Sentry should NOT fire on success (got ${sentryFetchCalls.length})`)
  console.log('  ✓ No Sentry on success')
})

/** A client that answers the suppression question; `failWhenAsked` makes any chunk with that address fail. */
function createLookupSupabase(stopped: string[], failWhenAsked?: string) {
  const client = {
    rpc: (_fn: string, args: { p_emails: string[] }) => failWhenAsked && args.p_emails.includes(failWhenAsked)
      ? Promise.resolve({ data: null, error: { message: 'error sending request' } })
      : Promise.resolve({ data: stopped.filter((e) => args.p_emails.includes(e)), error: null }),
    from: () => ({ insert: () => Promise.resolve({ error: null, data: null }) }),
  } as any
  return { client }
}

/** Sends to the given addresses with Resend stubbed; returns who was mailed. */
async function batchTo(client: any, emails: string[]): Promise<string[]> {
  fetchStub = async (input, init) => {
    // Compare the host itself: a substring test would also match other hosts.
    const host = new URL(getUrl(input)).hostname
    if (host === 'sentry.io' || host.endsWith('.sentry.io')) {
      sentryFetchCalls.push(getUrl(input))
      return new Response('ok', { status: 200 })
    }
    const payload = JSON.parse(String(init?.body)) as unknown[]
    return new Response(JSON.stringify({ data: payload.map((_, i) => ({ id: `r-${i}` })) }), { status: 200 })
  }
  const { logger } = createMockLogger()
  const result = await sendTrackedBatch({
    supabase: client,
    resendApiKey: 'test-key',
    recipients: emails.map((email) => ({ email })),
    subject: 'T', html: '<p>T</p>', text: 'T',
    templateKey: 'test_suppression',
    logger,
  })
  return result.sent
}

Deno.test('sendTrackedBatch: a bounced address is left out of a large audience', async () => {
  resetState()
  const emails = Array.from({ length: 260 }, (_, i) => `member-with-a-long-address-${i}@privaterelay.example.com`)
  const { client } = createLookupSupabase([emails[3], emails[255]])
  const sent = await batchTo(client, emails)
  if (sent.length !== 258) throw new Error(`Expected 258 sends, got ${sent.length}`)
  if (sent.includes(emails[3]) || sent.includes(emails[255])) throw new Error('A bounced address was mailed')
  if (sentryFetchCalls.length > 0) throw new Error('No Sentry expected')
})

Deno.test('sendTrackedBatch: a failed lookup opens its own chunk only and is reported', async () => {
  resetState()
  const emails = Array.from({ length: 600 }, (_, i) => `m${i}@test.com`)
  const { client } = createLookupSupabase([emails[0], emails[599]], emails[0])
  const sent = await batchTo(client, emails)
  if (!sent.includes(emails[0])) throw new Error('The failed chunk fails open')
  if (sent.includes(emails[599])) throw new Error('The other chunk must still be checked')
  if (sentryFetchCalls.length !== 1) throw new Error(`Expected 1 Sentry call, got ${sentryFetchCalls.length}`)
})
