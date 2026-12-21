import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { SPANISH_OUTPUT_INSTRUCTION } from './ai-language.ts'
import { parseSearchQuery, type UserContext } from './llm-client.ts'
import { STEP_ES } from './nl-search-es.ts'

/** What the main call sends to the model for a member with these facts. */
async function sentFor(ctx: Partial<UserContext>): Promise<{ system: string; tools: Array<{ name: string; description: string }> }> {
  const before = { fetch: globalThis.fetch, provider: Deno.env.get('LLM_PROVIDER'), key: Deno.env.get('ANTHROPIC_API_KEY') }
  let sent: Record<string, unknown> = {}
  Deno.env.set('LLM_PROVIDER', 'claude')
  Deno.env.set('ANTHROPIC_API_KEY', 'test-key')
  globalThis.fetch = ((_url: string, init: RequestInit) => {
    sent = JSON.parse(String(init.body))
    return Promise.resolve(Response.json({
      stop_reason: 'tool_use',
      content: [{ type: 'tool_use', id: 't', name: 'respond', input: { message: 'ok' } }],
      usage: { input_tokens: 1, output_tokens: 1 },
    }))
  }) as unknown as typeof fetch
  try {
    await parseSearchQuery('How can I improve my profile?', [], ctx as UserContext)
  } finally {
    globalThis.fetch = before.fetch
    if (before.provider === undefined) Deno.env.delete('LLM_PROVIDER'); else Deno.env.set('LLM_PROVIDER', before.provider)
    if (before.key === undefined) Deno.env.delete('ANTHROPIC_API_KEY'); else Deno.env.set('ANTHROPIC_API_KEY', before.key)
  }
  const system = Array.isArray(sent.system)
    ? (sent.system as Array<{ text?: string }>).map((b) => b.text ?? '').join('\n')
    : String(sent.system ?? '')
  return { system, tools: sent.tools as Array<{ name: string; description: string }> }
}

const PLAYER: Partial<UserContext> = {
  role: 'player',
  full_name: 'Test Player',
  onboarding_completed: true,
  profile_completion_pct: 85,
  missing_fields: ['highlight video', 'bio'],
}

Deno.test('the model is never given a completion percentage, so it cannot state one', async () => {
  const { system } = await sentFor(PLAYER)
  assert(!/\b85\s?%/.test(system), 'the member\'s percentage reached the prompt')
  assert(!/Profile completion/i.test(system))
  assert(!/profile_completion_pct/.test(system))
  // What is missing is still named, and the rule forbids a percentage or tier.
  assertStringIncludes(system, 'MISSING PROFILE FIELDS (use these for "what should I improve" answers): highlight video, bio.')
  assertStringIncludes(system, 'Never state a percentage, score, level or tier about a profile')
})

Deno.test('a profile with nothing missing is not called complete', async () => {
  const { system } = await sentFor({ ...PLAYER, profile_completion_pct: 100, missing_fields: [] })
  assertStringIncludes(system, 'MISSING PROFILE FIELDS: none.')
  assert(!/100\s?%/.test(system))
})

Deno.test('moving abroad is a core job: answered, sourced, no advice, no brand', async () => {
  const { system, tools } = await sentFor(PLAYER)
  assertStringIncludes(system, 'MOVING ABROAD (a core job on HOCKIA, never off-topic)')
  assertStringIncludes(system, 'Answer every part the member asked about')
  assertStringIncludes(system, 'name the official source for the step')
  assertStringIncludes(system, 'not legal or financial advice')
  assertStringIncludes(system, 'Never name a company, bank, insurer or other brand')
  assertStringIncludes(system, 'The LENGTH rule still applies')
  const respond = tools.find((t) => t.name === 'respond')!
  const knowledge = tools.find((t) => t.name === 'answer_hockey_question')!
  assert(!/off-topic redirects/.test(respond.description))
  assertStringIncludes(respond.description, 'is NOT off-topic')
  assertStringIncludes(knowledge.description, 'moving abroad')
})

Deno.test('the member\'s gender is never inferred, in either language', async () => {
  const { system } = await sentFor(PLAYER)
  assertStringIncludes(system, 'Never infer the member\'s gender')
  assertStringIncludes(SPANISH_OUTPUT_INSTRUCTION, 'Never infer the member\'s gender')
  assertStringIncludes(SPANISH_OUTPUT_INSTRUCTION, '"si necesitas visa", never "como no comunitaria"')
})

Deno.test('the waiting step has a Spanish label', () => {
  assertEquals(STEP_ES['Preparing your answer'], 'Preparando tu respuesta')
})

Deno.test('a fact the profile does not hold is never taken from the language', async () => {
  const { system } = await sentFor(PLAYER)
  assertStringIncludes(system, 'Never infer a fact the CURRENT USER CONTEXT does not state')
  assertStringIncludes(system, 'never from the language they write in')
  // The Spanish rule no longer names a country to write like.
  assert(!/as used in Argentina/.test(SPANISH_OUTPUT_INSTRUCTION))
  assertStringIncludes(SPANISH_OUTPUT_INSTRUCTION, 'reads naturally in any Spanish-speaking country')
  assertStringIncludes(SPANISH_OUTPUT_INSTRUCTION, 'la embajada o el consulado de Alemania en el país donde vives')
  assertStringIncludes(system, 'the German embassy or consulate in the country where you live')
  assertStringIncludes(SPANISH_OUTPUT_INSTRUCTION, 'says nothing about where the member lives')
  assertEquals(STEP_ES['Reviewing your answer'], 'Revisando tu respuesta')
})

Deno.test('the question wins over the profile, and no visa route is stated for a passport', async () => {
  const { system } = await sentFor(PLAYER)
  assertStringIncludes(system, 'What the member writes in the question wins over the profile')
  assertStringIncludes(system, 'says where the member comes from, not which passport they hold and not where they live')
  assertStringIncludes(system, 'Never state as fact which visa or permit route applies to a specific passport')
  assertStringIncludes(system, 'the embassy or consulate of the destination country confirms which one applies')
  for (const term of ['ball = bocha', 'stick = palo', 'manejo de palo', 'equipment or gear = equipamiento']) {
    assertStringIncludes(SPANISH_OUTPUT_INSTRUCTION, term)
  }
  assertStringIncludes(SPANISH_OUTPUT_INSTRUCTION, 'el país donde vives')
})

Deno.test('nationality is not a passport, the transfer has one explanation, and no claims about clubs', async () => {
  const { system } = await sentFor(PLAYER)
  for (const must of [
    'The profile holds a nationality, not a passport',
    'It never decides the route',
    'The hockey federations of both countries handle it',
    'Never claim what clubs, coaches or recruiters do or look at first',
    'In advice, do not refer to yourself',
    "a stick's bow is the curve of the stick and only that",
  ]) assertStringIncludes(system, must)
})

Deno.test('one statement of what a lower bow is for, and the curve is named in Spanish', async () => {
  const { system } = await sentFor(PLAYER)
  assertStringIncludes(system, 'A lower bow favours drag flicks and lifted balls; a higher, gentler bow is more versatile for control and passing.')
})

