import { assert, assertEquals, assertFalse, assertRejects } from 'https://deno.land/std@0.208.0/assert/mod.ts'
import { buildContentRemovedEmail, contentRemovedInApp, sendRemovalNotice, type RemovalNotice, type RemovalNoticeDeps } from './content-removed-email.ts'
import { readOnly } from '../storage-cleanup/request.ts'

const S = '\u00A0'
const notice = (over: Partial<RemovalNotice> = {}): RemovalNotice => ({ content: 'post', reason_key: 'sexual', terms_section: 5, member_text: null, language: 'es', delete_on: '2027-01-24', ...over })

Deno.test('account open: the approved words, in both languages', () => {
  const es = buildContentRemovedEmail(notice(), false)
  assertEquals(es.subject, 'Quitamos tu publicación')
  assertEquals(es.text, `Quitamos tu publicación\n\nYa no se ve en Hockia.\n\nPor qué: Tiene contenido sexual explícito. Eso no está permitido en nuestros Términos, sección${S}5.\n\nSi crees que es un error: Escríbenos antes del 24 de enero de 2027. Ese día borramos sus archivos y ya no se podrá recuperar.\nteam@inhockia.com\n`)
  const en = buildContentRemovedEmail(notice({ language: 'en' }), false)
  assertEquals(en.subject, 'We removed your post')
  assertEquals(en.text, `We removed your post\n\nIt's no longer visible on Hockia.\n\nWhy: It has sexually explicit content. Our Terms don't allow this (section${S}5).\n\nIf you think this is a mistake: Write to us before January 24, 2027. That day we delete its files and it can't be recovered.\nteam@inhockia.com\n`)
  assert(es.html.includes('Escribir a Hockia') && en.html.includes('Write to Hockia') && es.html.includes('prefers-color-scheme: dark'))
})

Deno.test('account closed: one email about both, and the reason is about the content', () => {
  const t = (over: Partial<RemovalNotice>) => buildContentRemovedEmail(notice(over), true)
  const es = t({})
  assertEquals(es.subject, 'Cerramos tu cuenta de Hockia')
  assert(es.text.includes('También quitamos tu publicación. Tu perfil ya no se ve y no puedes iniciar sesión.'))
  assert(es.text.includes('La publicación tiene contenido sexual explícito.'))
  assert(es.text.includes('Escríbenos y volvemos a revisarlo. Los archivos de la publicación se borran el 24 de enero de 2027.'))
  const video = t({ content: 'video', reason_key: 'harassment' }).text
  assert(video.includes('El video acosa o amenaza a otra persona.') && video.includes('Los archivos del video se borran'))
  const en = t({ language: 'en', content: 'cover', reason_key: 'hate' }).text
  assert(en.includes("We also removed your cover photo. Your profile is no longer visible and you can't sign in."))
  assert(en.includes('The cover photo promotes hatred.') && en.includes("Write to us and we'll look at it again. The files of the cover photo are deleted on January 24, 2027."))
})

Deno.test('every reason and every kind of content reads as a sentence, and nothing says who reported it', () => {
  for (const language of ['es', 'en'] as const) for (const content of ['post', 'photo', 'video', 'cover'] as const) for (const reason_key of ['sexual', 'violence', 'hate', 'harassment', 'offensive'] as const) for (const both of [false, true]) {
    const { text, html } = buildContentRemovedEmail(notice({ language, content, reason_key }), both)
    assertFalse(/undefined|null|\.\.|report|denunci|autoridad|authority|—/i.test(text), text)
    assert(html.length > 500)
  }
})

Deno.test('another reason: its own words, with a full stop, escaped', () => {
  const m = buildContentRemovedEmail(notice({ reason_key: 'other', terms_section: 4, member_text: 'Es una foto de otra persona <b>sin permiso</b>' }), true)
  assert(m.text.includes(`Es una foto de otra persona <b>sin permiso</b>. Eso no está permitido en nuestros Términos, sección${S}4.`))
  assertFalse(m.html.includes('<b>sin permiso'))
})

Deno.test('Activity: the same words, with the address in the sentence because there is no button', () => {
  assertEquals(contentRemovedInApp(notice()), {
    title: 'Quitamos tu publicación',
    summary: `Ya no se ve en Hockia. Tiene contenido sexual explícito. Eso no está permitido en nuestros Términos, sección${S}5. Si crees que es un error, escríbenos a team@inhockia.com antes del 24 de enero de 2027. Ese día borramos sus archivos y ya no se podrá recuperar.`,
  })
})

const ROW = { ...notice(), notice_id: 'n1', profile_id: 'p1', role: 'player', with_account: false, sent_at: null }
function fake(row: unknown, finish: string, over: Partial<RemovalNoticeDeps> = {}) {
  const calls: { name: string; args: Record<string, unknown> }[] = []
  const deps: RemovalNoticeDeps = {
    rpc: (name, args) => {
      calls.push({ name, args })
      const data = name === 'file_hold_notice_claim' ? row : name === 'file_hold_notice_finish' ? finish : name === 'file_hold_notice_words' ? notice() : true
      return Promise.resolve({ data, error: null })
    },
    address: () => Promise.resolve({ email: 'person@test.com', error: false }),
    send: () => Promise.resolve({ success: true, resendEmailId: 'r1' }),
    ...over,
  }
  return { calls, deps, finished: () => calls.find((c) => c.name === 'file_hold_notice_finish')?.args }
}

Deno.test('sending: once, to the account\'s address, and written down', async () => {
  let key = ''
  const f = fake(ROW, 'sent', { send: (m) => { key = m.idempotencyKey; assertEquals([m.to, m.templateKey, m.subject], ['person@test.com', 'content_removed', 'Quitamos tu publicación']); return Promise.resolve({ success: true, resendEmailId: 'r1' }) } })
  assertEquals(await sendRemovalNotice('h1', f.deps), 'sent')
  assertEquals(f.finished(), { p_notice_id: 'n1', p_sent: true, p_error: null, p_error_at: null, p_resend_email_id: 'r1' })
  const again = fake(ROW, 'sent', { send: (m) => { assertEquals(m.idempotencyKey, key); return Promise.resolve({ success: true }) } })
  await sendRemovalNotice('h1', again.deps)
  assertEquals(await sendRemovalNotice('h1', fake(null, '').deps), 'nothing_to_send')
})

Deno.test('sending: what did not arrive is never written down as sent', async () => {
  const cases = [
    [{ success: true, skipped: 'whitelist' }, 'test_list'],
    [{ success: true, skipped: 'suppressed', refusal: { cause: 'complained', at: null } }, 'complained'],
    [{ success: false }, 'provider'],
    [{ success: false, uncertain: true }, 'unknown'],
  ] as const
  for (const [result, error] of cases) {
    const f = fake(ROW, 'failed', { send: () => Promise.resolve(result) })
    assertEquals(await sendRemovalNotice('h1', f.deps), 'failed')
    assertEquals([f.finished()?.p_sent, f.finished()?.p_error], [false, error])
  }
  assertEquals((await (async () => { const f = fake(ROW, 'failed', { send: () => Promise.reject(new Error('x')) }); await sendRemovalNotice('h1', f.deps); return f.finished() })())?.p_error, 'unknown')
  const unread = fake(ROW, 'failed', { address: () => Promise.resolve({ email: null, error: true }), send: () => { throw new Error('must not send') } })
  await sendRemovalNotice('h1', unread.deps)
  assertEquals(unread.finished()?.p_error, 'not_sent')
})

Deno.test('sending: when it can never arrive, the same words go to Activity', async () => {
  const f = fake({ ...ROW, profile_id: null }, 'refused')
  assertEquals(await sendRemovalNotice('h1', f.deps), 'refused')
  assertEquals(f.finished()?.p_error, 'no_address')
  const told = f.calls.find((c) => c.name === 'file_hold_notice_in_app')?.args
  assertEquals([told?.p_notice_id, told?.p_title], ['n1', 'Quitamos tu publicación'])
  await assertRejects(() => sendRemovalNotice('h1', { ...f.deps, rpc: () => Promise.resolve({ data: null, error: { message: 'down' } }) }))
})

Deno.test('storage-cleanup: a request it cannot read is refused, never everything', () => {
  assertEquals([readOnly(''), readOnly(' \n'), readOnly('{}')], [{ only: null }, { only: null }, { only: null }])
  assertEquals(readOnly('{"only":"holds"}'), { only: 'holds' })
  assertEquals(readOnly('{"only":"uploads"}'), { only: 'uploads' })
  for (const bad of ['{only:holds}', "'{}'", 'null', '[]', '"holds"', '1', '{"only":"test"}', '{"only":null}', '{"onyl":"holds"}']) assert('error' in readOnly(bad), bad)
  const code = Deno.readTextFileSync(new URL('../storage-cleanup/index.ts', import.meta.url))
  assert(code.indexOf('readOnly(') < code.indexOf("rpc('storage_cleanup_eligible'"))
})
