import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import {
  REVIEW_MAX_TOKENS,
  REVIEW_TIMEOUT_MS,
  SPANISH_REVIEW_SYSTEM,
  countSpanishIssues,
  extractReviewedAnswer,
  reviewRejection,
  reviewSpanishAnswer,
} from './spanish-review.ts'

// ── The counter ──────────────────────────────────────────────────────────

Deno.test('counts the voseo found in the staging run', () => {
  // The forms the UX lead found in the five Spanish answers of 2026-12-20.
  assertEquals(countSpanishIssues('Si podés invertir, probalo antes.').voseo, 2)
  assertEquals(countSpanishIssues('Si querés, te muestro opciones.').voseo, 1)
  assertEquals(countSpanishIssues('Tenés que contratarlo vos misma.').voseo, 2)
  assertEquals(countSpanishIssues('Fijate en la curva y contame qué buscás.').voseo, 3)
  assertEquals(countSpanishIssues('Mirá los videos, tené paciencia y decime cómo te fue.').voseo, 3)
})

Deno.test('tú forms and look-alikes are not voseo', () => {
  const clean = [
    'Puedes revisar tu perfil y, si quieres, te aviso.',
    'Además, después de llegar podrás abrir una cuenta. Estás a tiempo.',
    'Pruébalo, fíjate en la curva y cuéntame qué buscas.',
    'Encontré 3 volantes y contacté al club. Pedí la ficha y elegí dos.',
    'Jugarás en un país con otro estilo: inglés, francés o alemán. Quizás más rápido.',
    'Los vosotros no se usa aquí.',
  ]
  for (const text of clean) assertEquals(countSpanishIssues(text), { voseo: 0, gendered: 0 }, text)
})

Deno.test('counts words that state the member\'s gender, not role doublets or the category', () => {
  assertEquals(countSpanishIssues('Como ciudadano australiano puedes entrar sin visa.').gendered, 1)
  assertEquals(countSpanishIssues('Como no comunitaria, necesitas un permiso.').gendered, 1)
  assertEquals(countSpanishIssues('Tendrás que contratarlo tú misma.').gendered, 1)
  assertEquals(countSpanishIssues('Si estás interesada, te muestro más. ¡Bienvenida!').gendered, 2)
  assertEquals(countSpanishIssues('Llega a la cadera cuando lo apoyas parado.').gendered, 1)
  assertEquals(countSpanishIssues('Antes de que puedas estar habilitado para jugar.').gendered, 1)
  assertEquals(countSpanishIssues('Una bocha parada. El pase queda habilitado cuando llega el certificado.').gendered, 0)
  assertEquals(countSpanishIssues('Como Jugador/a puedes postularte. ¿Busco clubes de Damas?').gendered, 0)
  assertEquals(countSpanishIssues('Como deportista, conviene tener video. Sin pasaporte de la UE necesitas visa.').gendered, 0)
})

// ── The safety check ─────────────────────────────────────────────────────

const DRAFT = '1. Visa: podés entrar sin visa por 90 días.\n2. Seguro: tenés que contratarlo vos misma antes del 2 de octubre.\n\n¿Querés que busque clubes en Alemania?'
const GOOD = '1. Visa: puedes entrar sin visa por 90 días.\n2. Seguro: tienes que contratarlo por tu cuenta antes del 2 de octubre.\n\n¿Quieres que busque clubes en Alemania?'

Deno.test('a rewording with the same numbers and about the same length is accepted', () => {
  assertEquals(reviewRejection(DRAFT, GOOD), null)
  assertEquals(reviewRejection(DRAFT, DRAFT), null)
})

Deno.test('a review that changes, drops or adds a number is rejected', () => {
  assertEquals(reviewRejection(DRAFT, GOOD.replace('90 días', '180 días')), 'numbers')
  assertEquals(reviewRejection(DRAFT, GOOD.replace(' antes del 2 de octubre', ' cuanto antes, sin esperar')), 'numbers')
  assertEquals(reviewRejection(DRAFT, GOOD.replace('por 90 días', 'por 90 días (unos 3 meses)')), 'numbers')
})

Deno.test('a review that is empty, cut short or padded is rejected', () => {
  assertEquals(reviewRejection(DRAFT, '   '), 'empty')
  assertEquals(reviewRejection(DRAFT, '1. Visa: 90 días.\n2. Seguro: 2 de octubre.'), 'length')
  assertEquals(reviewRejection(DRAFT, GOOD + ' Recuerda además que cada caso es distinto y que conviene confirmar todo con tiempo en la fuente oficial.'), 'length')
})

// ── The call ─────────────────────────────────────────────────────────────

/** A raw model reply, exactly as given. */
const rawReply = (text: string, extra: Record<string, unknown> = {}) =>
  Response.json({ stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text }], usage: { input_tokens: 900, output_tokens: 300, cache_read_input_tokens: 800 }, ...extra })
/** A well-formed reply: the text between the answer tags. */
const reply = (text: string, extra: Record<string, unknown> = {}) => rawReply(`<answer>\n${text}\n</answer>`, extra)
const opts = (fetchImpl: typeof fetch) => ({ apiKey: 'test-key', model: 'claude-test', fetchImpl })

Deno.test('a good review replaces the draft and reports its tokens', async () => {
  let sent: Record<string, unknown> = {}
  const r = await reviewSpanishAnswer(DRAFT, opts(((_u: string, init: RequestInit) => { sent = JSON.parse(String(init.body)); return Promise.resolve(reply(GOOD)) }) as unknown as typeof fetch))
  assertEquals(r.text, GOOD)
  assertEquals(r.outcome, 'applied')
  assertEquals(r.usage, { input_tokens: 900, output_tokens: 300, cached_tokens: 800 })
  assertEquals(countSpanishIssues(r.text), { voseo: 0, gendered: 0 })
  // The draft travels as data; the job and the rules are the system prompt.
  assertEquals(sent.max_tokens, REVIEW_MAX_TOKENS)
  // Low effort for the rewrite only (measured twice on staging; see the constant).
  assertEquals(sent.output_config, { effort: 'low' })
  assert(REVIEW_MAX_TOKENS >= 2560)
  assertStringIncludes(JSON.stringify(sent.messages), '<draft>')
  assertStringIncludes(JSON.stringify(sent.system), 'You are not answering the member')
})

Deno.test('a draft that needs nothing comes back as it was', async () => {
  const r = await reviewSpanishAnswer(GOOD, opts((() => Promise.resolve(reply(GOOD + '\n'))) as unknown as typeof fetch))
  assertEquals(r.text, GOOD)
  assertEquals(r.outcome, 'unchanged')
})

Deno.test('every failure shows the draft, with the reason', async () => {
  const cases: Array<[string, typeof fetch, string]> = [
    ['http error', (() => Promise.resolve(new Response('overloaded', { status: 529 }))) as unknown as typeof fetch, 'kept_draft:error'],
    ['network', (() => Promise.reject(new TypeError('connection reset'))) as unknown as typeof fetch, 'kept_draft:error'],
    ['timeout', (() => Promise.reject(new DOMException('timed out', 'TimeoutError'))) as unknown as typeof fetch, 'kept_draft:timeout'],
    ['not json', (() => Promise.resolve(new Response('<html>', { status: 200 }))) as unknown as typeof fetch, 'kept_draft:error'],
    ['cut at the limit', (() => Promise.resolve(reply(GOOD.slice(0, 60), { stop_reason: 'max_tokens' }))) as unknown as typeof fetch, 'kept_draft:cut'],
    ['no text', (() => Promise.resolve(reply(''))) as unknown as typeof fetch, 'kept_draft:empty'],
    ['no tags', (() => Promise.resolve(rawReply(GOOD))) as unknown as typeof fetch, 'kept_draft:format'],
    ['an unclosed tag', (() => Promise.resolve(rawReply('<answer>\n' + GOOD))) as unknown as typeof fetch, 'kept_draft:format'],
    ['two pairs', (() => Promise.resolve(rawReply(`<answer>${GOOD}</answer>\n<answer>${GOOD}</answer>`))) as unknown as typeof fetch, 'kept_draft:format'],
    ['the closing tag first', (() => Promise.resolve(rawReply(`</answer>${GOOD}<answer>`))) as unknown as typeof fetch, 'kept_draft:format'],
    ['a tag left inside the text', (() => Promise.resolve(reply(GOOD.replace('1. Visa', '<draft>1. Visa')))) as unknown as typeof fetch, 'kept_draft:format'],
    ['a note inside the tags, on its own line', (() => Promise.resolve(reply('Aquí está la versión corregida:\n\n' + GOOD))) as unknown as typeof fetch, 'kept_draft:note'],
    ['a note inside the tags, after the answer', (() => Promise.resolve(reply(GOOD + '\n\nCambié el voseo por tú.'))) as unknown as typeof fetch, 'kept_draft:note'],
    ['a note inside the tags, on the first line', (() => Promise.resolve(reply(GOOD.replace('1. Visa:', 'Texto corregido. 1. Visa:')))) as unknown as typeof fetch, 'kept_draft:note'],
    ['a changed number', (() => Promise.resolve(reply(GOOD.replace('90', '60')))) as unknown as typeof fetch, 'kept_draft:numbers'],
    ['a different answer', (() => Promise.resolve(reply('No puedo ayudarte: 1, 90, 2, 2.'))) as unknown as typeof fetch, 'kept_draft:length'],
  ]
  for (const [name, fetchImpl, outcome] of cases) {
    const r = await reviewSpanishAnswer(DRAFT, opts(fetchImpl))
    assertEquals(r.text, DRAFT, name)
    assertEquals(r.outcome, outcome, name)
  }
})

Deno.test('a real slow reply is abandoned at the timeout and the draft is shown', async () => {
  const slow = ((_u: string, init: RequestInit) => new Promise<Response>((_res, rej) => {
    init.signal?.addEventListener('abort', () => rej(init.signal?.reason))
  })) as unknown as typeof fetch
  const t = Date.now()
  const r = await reviewSpanishAnswer(DRAFT, { ...opts(slow), timeoutMs: 40 })
  assertEquals(r.text, DRAFT)
  assertEquals(r.outcome, 'kept_draft:timeout')
  assert(Date.now() - t < 2000)
})

Deno.test('the review prompt holds the rules it is there for', () => {
  for (const must of ['Voseo, always', 'assumes the member\'s gender', 'Slash doublets, role names included', 'takes from the language it is written in', 'English words in the middle of Spanish text', 'Do not add information', 'return it unchanged, word for word', 'between <answer> and </answer>', 'Never voseo']) {
    assertStringIncludes(SPANISH_REVIEW_SYSTEM, must)
  }
  assert(REVIEW_TIMEOUT_MS <= 12_000, 'the review may not hold an answer longer than this')
  for (const must of ['no slash in any sentence', 'transferencia internacional', 'box-to-box']) assertStringIncludes(SPANISH_REVIEW_SYSTEM, must)
  for (const must of ['"bocha"', '"palo"', 'manejo de palo', 'says nothing or contradicts itself: rewrite it only if']) assertStringIncludes(SPANISH_REVIEW_SYSTEM, must)
})

// ── The review's own voice never reaches the member ──────────────────────

// The text shown to a member on staging on 2026-12-21, as it came back.
const NOTE = 'El draft ya sigue las reglas. Lo devuelvo sin cambios:'

Deno.test('the staging fault: a note and then the unchanged draft shows the draft alone', async () => {
  for (const [name, text] of [
    ['inside the tags', `<answer>\n${NOTE}\n\n${GOOD}\n</answer>`],
    ['before the tags', `${NOTE}\n\n<answer>\n${GOOD}\n</answer>`],
    ['after the tags', `<answer>\n${GOOD}\n</answer>\n\n${NOTE}`],
    ['with no tags at all, as on staging', `${NOTE}\n\n${GOOD}`],
  ]) {
    const r = await reviewSpanishAnswer(GOOD, opts((() => Promise.resolve(rawReply(text))) as unknown as typeof fetch))
    assertEquals(r.text, GOOD, name)
    assert(!r.text.includes('draft') && !r.text.includes('sin cambios'), name)
    assert(r.outcome === 'unchanged' || r.outcome.startsWith('kept_draft'), `${name}: ${r.outcome}`)
  }
})

Deno.test('a note outside the tags is dropped and the correction is still applied', async () => {
  for (const text of [`${NOTE}\n\n<answer>\n${GOOD}\n</answer>`, `<answer>${GOOD}</answer>\nCambié tres formas de voseo.`]) {
    const r = await reviewSpanishAnswer(DRAFT, opts((() => Promise.resolve(rawReply(text))) as unknown as typeof fetch))
    assertEquals(r.text, GOOD)
    assertEquals(r.outcome, 'applied')
  }
})

Deno.test('no path lets a tag or a review note into the shown text', async () => {
  const replies = [
    GOOD, `<answer>${GOOD}`, `${GOOD}</answer>`, `<answer></answer>`, `<answer>${NOTE}\n\n${GOOD}</answer>`,
    `<answer>${NOTE} ${GOOD}</answer>`, `<answer><answer>${GOOD}</answer></answer>`, `<answer><draft>${GOOD}</draft></answer>`,
    `<answer>${GOOD}\n\nNo hice cambios: el borrador ya estaba bien.</answer>`, '', NOTE,
  ]
  for (const draft of [DRAFT, GOOD]) {
    for (const text of replies) {
      const r = await reviewSpanishAnswer(draft, opts((() => Promise.resolve(rawReply(text))) as unknown as typeof fetch))
      assert(!/<\/?(?:answer|draft)/.test(r.text), text)
      assert(!/draft|borrador|sin cambios|Lo devuelvo/.test(r.text), text)
      assert(r.text === draft || r.text === GOOD, text)
    }
  }
})

Deno.test('extractReviewedAnswer takes one pair and nothing else', () => {
  assertEquals(extractReviewedAnswer('<answer>\nHola.\n</answer>'), 'Hola.')
  assertEquals(extractReviewedAnswer('Nota.\n<answer>Hola.</answer>\nFin.'), 'Hola.')
  for (const bad of ['Hola.', '<answer>Hola.', 'Hola.</answer>', '</answer>Hola.<answer>', '<answer>a</answer><answer>b</answer>']) {
    assertEquals(extractReviewedAnswer(bad), null, bad)
  }
})

