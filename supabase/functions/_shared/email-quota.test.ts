// Run: deno test --allow-env --allow-read supabase/functions/_shared/email-quota.test.ts
import { BULK_TEMPLATES, ESSENTIAL_TEMPLATES, emailClass, isHeldByQuota, readQuotaStatus, resetQuotaCache } from './email-quota.ts'
import { sendTrackedBatch, sendTrackedEmail } from './email-sender.ts'

const logger = { info: () => {}, warn: () => {}, error: () => {} }
const eq = (got: unknown, want: unknown, what: string) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${what}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`)
}

/** A client that answers email_quota_status() and counts everything else it is asked. */
function client(state: 'ok' | 'warn' | 'hold' | 'error' | 'garbage') {
  const calls = { rpc: 0, tables: [] as string[] }
  const c = {
    rpc: (_name: string) => {
      calls.rpc++
      if (state === 'error') return Promise.resolve({ data: null, error: { message: 'boom' } })
      if (state === 'garbage') return Promise.resolve({ data: { state: 'maybe' }, error: null })
      return Promise.resolve({ data: { state, used: 47600, limit: 50000, pct: 95.2 }, error: null })
    },
    from: (table: string) => {
      calls.tables.push(table)
      const chain: any = {
        in: () => chain, order: () => chain,
        range: () => Promise.resolve({ data: [], error: null }),
        limit: () => Promise.resolve({ data: [], error: null }),
        then: (ok: any, no: any) => Promise.resolve({ data: [], error: null }).then(ok, no),
      }
      return { select: () => chain, insert: () => Promise.resolve({ data: null, error: null }) }
    },
  } as any
  return { c, calls }
}

// Every template the functions send today. A new one must be added here and
// placed in one of the two lists, or this test fails.
const TEMPLATES_IN_USE = [
  'vacancy_notification', 'application_notification', 'reference_request', 'reference_reminder',
  'reference_accepted', 'profile_view_digest', 'opportunity_renewal', 'onboarding_reminder',
  'message_digest', 'friend_request', 'club_reminder', 'club_new_applications', 'application_status',
  'account_closed', 'account_reopened', 'content_removed', 'application_expiry', 'application_digest', 'admin_market_digest', 'admin_ai_spend_alert',
  'admin_email_quota_alert', 'admin_file_hold_reminder',
]

Deno.test('every template in use is placed, and in one list only', () => {
  for (const t of TEMPLATES_IN_USE) {
    const places = Number(BULK_TEMPLATES.has(t)) + Number(ESSENTIAL_TEMPLATES.has(t))
    if (places !== 1) throw new Error(`${t} is in ${places} lists`)
  }
})

Deno.test('what is bulk and what always goes', () => {
  for (const t of ['vacancy_notification', 'profile_view_digest', 'application_digest', 'admin_market_digest', 'onboarding_reminder', 'reference_reminder', 'club_reminder']) {
    eq(emailClass(t, false), 'bulk', t)
  }
  for (const t of ['message_digest', 'application_notification', 'application_status', 'application_expiry', 'club_new_applications', 'friend_request', 'reference_request', 'reference_accepted', 'opportunity_renewal', 'admin_email_quota_alert', 'admin_file_hold_reminder', 'age_gate_dob_request', 'age_gate_goodbye']) {
    eq(emailClass(t, false), 'essential', t)
  }
  eq(emailClass('something_new', false), 'essential', 'an unplaced template is never dropped')
  eq(emailClass('any_campaign', true), 'bulk', 'a batch is always bulk')
})

Deno.test('bulk is held only at the hold level', async () => {
  for (const [state, held] of [['ok', false], ['warn', false], ['hold', true]] as const) {
    resetQuotaCache()
    eq(await isHeldByQuota(client(state).c, 'vacancy_notification', true, logger), held, state)
  }
})

Deno.test('an essential email never asks for the status', async () => {
  resetQuotaCache()
  const { c, calls } = client('hold')
  eq(await isHeldByQuota(c, 'message_digest', false, logger), false, 'not held')
  eq(calls.rpc, 0, 'no status read')
})

Deno.test('a status that cannot be read holds nothing', async () => {
  for (const state of ['error', 'garbage'] as const) {
    resetQuotaCache()
    eq(await isHeldByQuota(client(state).c, 'vacancy_notification', true, logger), false, state)
  }
})

Deno.test('the status is read once a minute, not once per email', async () => {
  resetQuotaCache()
  const { c, calls } = client('hold')
  await readQuotaStatus(c, logger, 1_000)
  await readQuotaStatus(c, logger, 30_000)
  eq(calls.rpc, 1, 'cached within the minute')
  await readQuotaStatus(c, logger, 62_000)
  eq(calls.rpc, 2, 'read again after a minute')
})

Deno.test('sender: at the hold level a batch is dropped whole, before any lookup or send', async () => {
  resetQuotaCache()
  const realFetch = globalThis.fetch
  let fetched = 0
  globalThis.fetch = (() => { fetched++; return Promise.resolve(new Response('{}', { status: 200 })) }) as typeof fetch
  try {
    const { c, calls } = client('hold')
    const result = await sendTrackedBatch({
      supabase: c, resendApiKey: 'k', recipients: [{ email: 'a@test.com' }, { email: 'b@test.com' }],
      subject: 'S', html: '<p>h</p>', text: 't', templateKey: 'vacancy_notification', logger,
    })
    eq(result.held, true, 'held')
    eq(result.sent.length, 0, 'nothing sent')
    eq(result.failed.length, 2, 'both reported as not sent')
    eq(calls.tables.length, 0, 'no table touched')
    eq(fetched, 0, 'nothing sent to the provider')
  } finally { globalThis.fetch = realFetch }
})

Deno.test('sender: at the hold level a reminder is dropped and a message email still goes', async () => {
  resetQuotaCache()
  const realFetch = globalThis.fetch
  const sentTo: string[] = []
  globalThis.fetch = ((_url: unknown, init?: RequestInit) => {
    sentTo.push(JSON.parse(String(init?.body)).to)
    return Promise.resolve(new Response(JSON.stringify({ id: 'r1' }), { status: 200 }))
  }) as typeof fetch
  try {
    const { c } = client('hold')
    const base = { supabase: c, resendApiKey: 'k', subject: 'S', html: '<p>h</p>', text: 't', logger }
    const reminder = await sendTrackedEmail({ ...base, to: 'new@test.com', templateKey: 'onboarding_reminder' })
    eq([reminder.success, reminder.held], [false, true], 'reminder held')
    const message = await sendTrackedEmail({ ...base, to: 'member@test.com', templateKey: 'message_digest' })
    eq([message.success, message.held], [true, undefined], 'message sent')
    eq(sentTo, ['member@test.com'], 'only the message reached the provider')
  } finally { globalThis.fetch = realFetch }
})
