// deno-lint-ignore-file no-explicit-any
// Run: deno test --allow-env --allow-read supabase/functions/_shared/block-email.test.ts
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { blockReasonSentence, buildAccountClosedEmail, buildAccountReopenedEmail, sendBlockEmail } from './block-email.ts'

Deno.test('closed: the Spanish email reads as approved', () => {
  const mail = buildAccountClosedEmail({ language: 'es', reasonKey: 'impersonation', section: 5, memberText: 'El perfil se hace pasar por otra persona.' })
  assertEquals(mail.subject, 'Cerramos tu cuenta de Hockia')
  assertStringIncludes(mail.html, 'El perfil se hace pasar por otra persona. Eso no está permitido en nuestros Términos, sección\u00A05.')
  assertStringIncludes(mail.html, 'Tu perfil ya no se ve y no puedes iniciar sesión.')
  assertStringIncludes(mail.html, 'mailto:team@inhockia.com')
  assertStringIncludes(mail.html, 'prefers-color-scheme: dark')
  assertStringIncludes(mail.text, 'Por qué: El perfil se hace pasar')
})

Deno.test('closed: the English email reads as approved', () => {
  const mail = buildAccountClosedEmail({ language: 'en', reasonKey: 'spam', section: 5, memberText: 'The account sends advertising' })
  assertEquals(mail.subject, "We've closed your Hockia account")
  assertStringIncludes(mail.text, "The account sends advertising. Our Terms don't allow this (section\u00A05).")
})

Deno.test('danger and risk to a minor: the sentence is fixed, whatever was stored', () => {
  for (const key of ['fraud_danger', 'minor_risk']) {
    assertEquals(blockReasonSentence(key, 'A club reported you', 'en'), 'We found activity that puts other people at risk.')
    const mail = buildAccountClosedEmail({ language: 'es', reasonKey: key, section: 9, memberText: 'Te reportó un club' })
    assert(!mail.html.includes('reportó') && !mail.text.includes('reportó'))
  }
})

Deno.test('the text is escaped', () => {
  const mail = buildAccountClosedEmail({ language: 'en', reasonKey: 'other', section: 5, memberText: '<img src=x onerror=alert(1)>' })
  assert(!mail.html.includes('<img src=x'))
})

Deno.test('reopened: both languages', () => {
  assertEquals(buildAccountReopenedEmail('en').subject, 'Your account is open again')
  assertEquals(buildAccountReopenedEmail('es').subject, 'Tu cuenta está activa otra vez')
})

function fake(row: unknown, email: string | null = 'person@test.com') {
  const calls: Array<{ fn: string; args: any }> = []
  return {
    calls,
    client: {
      rpc: (fn: string, args: any) => { calls.push({ fn, args }); return Promise.resolve({ data: fn === 'claim_block_email' ? row : null, error: null }) },
      auth: { admin: { getUserById: () => Promise.resolve({ data: { user: email ? { email } : null }, error: null }) } },
    } as any,
  }
}
const ROW = { notice_id: 'n1', reason_key: 'spam', terms_section: 5, member_text: 'Envía publicidad.', language: 'es', role: 'brand' }
const finished = (calls: Array<{ fn: string; args: any }>) => calls.find((c) => c.fn === 'finish_block_email')?.args

Deno.test('sending: the row is closed as sent', async () => {
  const f = fake(ROW)
  let sentTo = ''
  const out = await sendBlockEmail({ client: f.client, profileId: 'p1', kind: 'closed', send: (m) => { sentTo = m.to; assertEquals(m.templateKey, 'account_closed'); return Promise.resolve({ success: true, resendEmailId: 'r1' }) } })
  assertEquals(out, { state: 'sent' })
  assertEquals(sentTo, 'person@test.com')
  assertEquals(finished(f.calls), { p_notice_id: 'n1', p_kind: 'closed', p_sent: true, p_error: null, p_error_at: null })
})

Deno.test('sending: a skipped or refused email is never written down as sent', async () => {
  const cases: Array<[any, string, string?]> = [
    [{ success: true, skipped: 'whitelist' }, 'test_list'],
    [{ success: true, skipped: 'suppressed', refusal: { cause: 'bounced', at: '2026-12-01T00:00:00Z' } }, 'bounced', '2026-12-01T00:00:00Z'],
    [{ success: true, skipped: 'suppressed', refusal: { cause: 'complained', at: null } }, 'complained'],
    [{ success: false }, 'provider'],
    [{ success: false, uncertain: true }, 'unknown'],
  ]
  for (const [result, error, at] of cases) {
    const f = fake(ROW)
    assertEquals(await sendBlockEmail({ client: f.client, profileId: 'p1', kind: 'closed', send: () => Promise.resolve(result) }), { state: 'failed', error, error_at: at ?? null })
    assertEquals(finished(f.calls).p_sent, false)
  }
  const thrown = fake(ROW)
  assertEquals((await sendBlockEmail({ client: thrown.client, profileId: 'p1', kind: 'closed', send: () => Promise.reject(new Error('x')) })).error, 'unknown')
  const nobody = fake(ROW, null)
  assertEquals((await sendBlockEmail({ client: nobody.client, profileId: 'p1', kind: 'closed', send: () => { throw new Error('must not send') } })).error, 'no_address')
})

Deno.test('sending: nothing to send when the row is taken or already sent', async () => {
  const f = fake(null)
  assertEquals(await sendBlockEmail({ client: f.client, profileId: 'p1', kind: 'reopened', send: () => { throw new Error('must not send') } }), { state: 'nothing_to_send' })
})

Deno.test('sending: the same text keeps its key, another text gets another one', async () => {
  const keyOf = async (text: string) => {
    let key = ''
    await sendBlockEmail({ client: fake({ ...ROW, member_text: text }).client, profileId: 'p1', kind: 'closed', send: (m) => { key = m.idempotencyKey; return Promise.resolve({ success: true }) } })
    return key
  }
  const first = await keyOf('Envía publicidad.')
  assertEquals(await keyOf('Envía publicidad.'), first)
  assert(await keyOf('Otro texto.') !== first)
  // An earlier one left and bounced: the retry is a new email.
  let again = ''
  await sendBlockEmail({ client: fake({ ...ROW, sent_at: '2026-12-25T10:00:00Z' }).client, profileId: 'p1', kind: 'closed', send: (m) => { again = m.idempotencyKey; return Promise.resolve({ success: true }) } })
  assert(again !== first)
  assert(first.length <= 256 && first.startsWith('account-closed-n1-'))
})

Deno.test('the reopened email promises only what is always true', () => {
  assertStringIncludes(buildAccountReopenedEmail('es').text, 'Ya puedes iniciar sesión como siempre.')
  assertStringIncludes(buildAccountReopenedEmail('en').text, 'You can sign in as usual.')
})

Deno.test('sending: an address we could not read is not the same as no address', async () => {
  const f = fake(ROW)
  f.client.auth.admin.getUserById = (() => Promise.resolve({ data: { user: null }, error: { message: 'timeout' } })) as any
  assertEquals((await sendBlockEmail({ client: f.client, profileId: 'p1', kind: 'closed', send: () => { throw new Error('must not send') } })).error, 'not_sent')
})
