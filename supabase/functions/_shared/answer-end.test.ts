import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { ANSWER_CUT_MESSAGE, ANSWER_EMPTY_MESSAGE, ANSWER_MAX_TOKENS, ANSWER_TIMEOUT_MS, completePart } from './answer-end.ts'
import { claudeReplyToResult, parseSearchQuery } from './llm-client.ts'
import { getAnswerFailedActions } from './suggested-actions.ts'
import { localizeNlBody } from './nl-search-es.ts'

const INTRO = 'Moving abroad to play takes some planning, and most of it is paperwork you can start months ahead of the season. '
const LIST = `${INTRO}Here is what to sort out first:
1. Visa and work permit. Ask the club which one they sponsor.
2. Health insurance that covers sport injuries.
3. Housing for the first month.`

Deno.test('a cut answer keeps everything up to its last complete sentence', () => {
  assertEquals(completePart(`${INTRO}Start with the visa. I can search for clubs in`), `${INTRO}Start with the visa.`)
})

Deno.test('a cut answer keeps complete list items and drops the one that was being written', () => {
  assertEquals(completePart(`${LIST}\n4. A bank account in the new`), LIST)
})

Deno.test('a list marker with no item, and a lead-in line with no list, are not left hanging', () => {
  assertEquals(completePart(`${LIST}\n4.`), LIST)
  assertEquals(completePart(`${LIST}\n4. `), LIST)
  assertEquals(completePart(`${INTRO}You will need to sort out:\n1. Visa and`), INTRO.trim())
})

Deno.test('the kept part never ends on an abbreviation or an initial', () => {
  assertEquals(completePart(`${INTRO}Pick a league that fits your level, e.g. the second`), INTRO.trim())
  assertEquals(completePart(`${INTRO}Ask for J. Smith at the`), INTRO.trim())
})

Deno.test('closing quotes and brackets stay with their sentence', () => {
  assertEquals(completePart(`${INTRO}Clubs call this a "trial period." After that you`), `${INTRO}Clubs call this a "trial period."`)
  assertEquals(completePart(`${INTRO}(Most clubs help with this.) You should also`), `${INTRO}(Most clubs help with this.)`)
})

Deno.test('Spanish answers are cut the same way', () => {
  const es = 'Mudarte a otro país para jugar lleva tiempo y casi todo es papeleo que puedes empezar con meses de anticipación. ¿Ya tienes club?'
  assertEquals(completePart(`${es} Si todavía no, puedo buscar clubes en`), es)
})

Deno.test('a fragment is not an answer', () => {
  assertEquals(completePart('Moving abroad is a big step. I can search for clubs in'), null)
  assertEquals(completePart('I can search for clubs in'), null)
  assertEquals(completePart(''), null)
  assertEquals(completePart('   \n '), null)
  assertEquals(completePart(undefined), null)
  assertEquals(completePart({ message: 'x' }), null)
})

Deno.test('a full-length answer fits inside the wait', () => {
  // 53 output tokens a second in production, plus 4 s before the first one.
  assert(ANSWER_MAX_TOKENS / 53 * 1000 + 4000 < ANSWER_TIMEOUT_MS)
})

/** Untyped on purpose: the tests compare whole results, extra fields included. */
const read = (reply: unknown): unknown => claudeReplyToResult(reply)
const tool = (name: string, input: Record<string, unknown>) => ({ type: 'tool_use', name, input })

Deno.test('a complete reply is passed through untouched', () => {
  assertEquals(
    read({ stop_reason: 'tool_use', content: [tool('answer_hockey_question', { message: 'A drag flick is a scoring technique.' })] }),
    { type: 'knowledge', message: 'A drag flick is a scoring technique.' },
  )
  assertEquals(
    read({ stop_reason: 'tool_use', content: [tool('respond', { message: 'Hi there.' })] }),
    { type: 'conversation', message: 'Hi there.' },
  )
  assertEquals(read({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Plain text.' }] }), { type: 'conversation', message: 'Plain text.' })
})

Deno.test('an answer cut at the limit keeps its complete part and says it was cut', () => {
  assertEquals(
    read({ stop_reason: 'max_tokens', content: [tool('answer_hockey_question', { message: `${LIST}\n4. A bank account in the new` })] }),
    { type: 'knowledge', message: LIST, cut: true },
  )
  assertEquals(
    read({ stop_reason: 'max_tokens', content: [tool('respond', { message: `${INTRO}I can search for clubs in` })] }),
    { type: 'conversation', message: INTRO.trim(), cut: true },
  )
  assertEquals(
    read({ stop_reason: 'max_tokens', content: [{ type: 'text', text: `${INTRO}I can search for clubs in` }] }),
    { type: 'conversation', message: INTRO.trim(), cut: true },
  )
})

Deno.test('an answer cut with nothing complete to keep is a failure, never a finished answer', () => {
  const failed: Record<string, unknown> = { type: 'knowledge', message: ANSWER_CUT_MESSAGE, cut: true, failed: true }
  assertEquals(read({ stop_reason: 'max_tokens', content: [tool('answer_hockey_question', {})] }), failed)
  assertEquals(read({ stop_reason: 'max_tokens', content: [tool('answer_hockey_question', { message: 'I can search for clubs in' })] }), failed)
  assertEquals(read({ stop_reason: 'max_tokens', content: [] }), { ...failed, type: 'conversation' })
  assertEquals(read({ stop_reason: 'max_tokens' }), { ...failed, type: 'conversation' })
})

Deno.test('a search cut at the limit never runs on half its filters', () => {
  for (const name of ['search_profiles', 'search_world_clubs_directory']) {
    const r = read({ stop_reason: 'max_tokens', content: [tool(name, { roles: ['player'], message: `${INTRO}Here are the players.` })] })
    assertEquals(r, { type: 'conversation', message: ANSWER_CUT_MESSAGE, cut: true, failed: true })
  }
})

Deno.test('an empty knowledge answer is a failure too', () => {
  assertEquals(
    read({ stop_reason: 'tool_use', content: [tool('answer_hockey_question', {})] }),
    { type: 'knowledge', message: ANSWER_EMPTY_MESSAGE, failed: true },
  )
})

Deno.test('the failure has Retry, no search chips, and reads in Spanish', () => {
  assertEquals(getAnswerFailedActions().map((a) => a.intent.type), ['retry', 'clear'])
  const body = { ai_message: ANSWER_CUT_MESSAGE, suggested_actions: getAnswerFailedActions() }
  const es = localizeNlBody(body) as typeof body
  assertEquals(es.ai_message, 'La respuesta quedó demasiado larga para terminarla. Intenta de nuevo o pregunta por una sola parte.')
  assertEquals(es.suggested_actions.map((a) => a.label), ['Reintentar', 'Empezar de nuevo'])
})

Deno.test('the main call keeps the model\'s own reasoning and gives it room', async () => {
  const before = { fetch: globalThis.fetch, provider: Deno.env.get('LLM_PROVIDER'), key: Deno.env.get('ANTHROPIC_API_KEY') }
  let sent: Record<string, unknown> = {}
  Deno.env.set('LLM_PROVIDER', 'claude')
  Deno.env.set('ANTHROPIC_API_KEY', 'test-key')
  globalThis.fetch = ((_url: string, init: RequestInit) => {
    sent = JSON.parse(String(init.body))
    return Promise.resolve(Response.json({
      stop_reason: 'tool_use',
      // A reasoning block comes first on the newer models and is never the answer.
      content: [{ type: 'thinking', thinking: '' }, tool('respond', { message: 'Hi there.' })],
      usage: { input_tokens: 10, output_tokens: 20 },
    }))
  }) as unknown as typeof fetch
  try {
    const { result, meta } = await parseSearchQuery('hello')
    // Reasoning is kept on purpose (founder, 2026-12-20): no setting that turns it down.
    assertEquals(sent.output_config, undefined)
    assertEquals(sent.thinking, undefined)
    // More than twice the longest answer measured with its reasoning (1,106 tokens).
    assert(ANSWER_MAX_TOKENS >= 2 * 1106)
    assertEquals(sent.max_tokens, ANSWER_MAX_TOKENS)
    assertEquals(result as unknown, { type: 'conversation', message: 'Hi there.' })
    assertEquals(meta.usage?.completion_tokens, 20)
  } finally {
    globalThis.fetch = before.fetch
    if (before.provider === undefined) Deno.env.delete('LLM_PROVIDER'); else Deno.env.set('LLM_PROVIDER', before.provider)
    if (before.key === undefined) Deno.env.delete('ANTHROPIC_API_KEY'); else Deno.env.set('ANTHROPIC_API_KEY', before.key)
  }
})
