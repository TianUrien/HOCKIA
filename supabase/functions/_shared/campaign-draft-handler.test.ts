import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { CAMPAIGN_DRAFT_LIMIT_PER_DAY, campaignDraftRequest, handleCampaignDraft, type CampaignDraftDeps } from './campaign-draft-handler.ts'
import { SHORT_ANSWER_MAX_TOKENS } from './role-ask.ts'

const SENTENCE = 'I want players to write to us with questions about choosing a stick'
const TOOL_INPUT = { objective: 'ask', title: 'Questions about choosing a stick?', body: 'Write to us about sizes and materials.', need: 'gear', roles: ['player'], place: null, perk: null }
const reply = (over: Record<string, unknown> = {}) => ({
  stop_reason: 'tool_use',
  content: [{ type: 'thinking', thinking: '' }, { type: 'tool_use', name: 'fill_campaign', input: TOOL_INPUT }],
  usage: { input_tokens: 900, output_tokens: 120, cache_read_input_tokens: 700 },
  ...over,
})

/** A world where a brand calls and the model answers with a usable tool call; each test changes one thing. */
function world(over: Partial<CampaignDraftDeps> & { answer?: () => Response | Promise<Response> } = {}) {
  const seen = { calls: [] as string[], modelBodies: [] as Record<string, unknown>[], usage: [] as Record<string, unknown>[], logs: [] as string[] }
  const { answer, ...rest } = over
  const deps: CampaignDraftDeps = {
    cors: {},
    apiKey: 'test-key',
    model: 'test-model',
    userIdFromToken: (jwt) => { seen.calls.push('token'); return Promise.resolve(jwt === 'good' ? 'brand-user' : null) },
    profile: () => { seen.calls.push('profile'); return Promise.resolve({ role: 'brand', is_blocked: false }) },
    takeSlot: () => { seen.calls.push('limit'); return Promise.resolve({ allowed: true, retryAfter: null, error: null }) },
    recordUsage: (row) => { seen.usage.push(row as unknown as Record<string, unknown>); return Promise.resolve(true) },
    fetch: ((_url: string, init: RequestInit) => {
      seen.calls.push('model')
      seen.modelBodies.push(JSON.parse(String(init.body)))
      return Promise.resolve(answer ? answer() : Response.json(reply()))
    }) as unknown as typeof fetch,
    log: (m) => { seen.logs.push(m) },
    ...rest,
  }
  const call = (body: unknown = { text: SENTENCE }, token: string | null = 'good', method = 'POST') =>
    handleCampaignDraft(new Request('https://x.test/campaign-draft', {
      method,
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
    }), deps)
  return { seen, call }
}

Deno.test('no token or an unknown token: 401, and nothing else happens', async () => {
  for (const token of [null, 'bad']) {
    const w = world()
    const res = await w.call(undefined, token)
    assertEquals(res.status, 401)
    assertEquals(w.seen.calls.filter((c) => c !== 'token'), [])
  }
})

Deno.test('a member who is not a brand, a blocked brand, or no profile: 403 before the limit and the model', async () => {
  for (const profile of [{ role: 'player', is_blocked: false }, { role: 'club', is_blocked: false }, { role: 'brand', is_blocked: true }, null]) {
    const w = world({ profile: () => Promise.resolve(profile) })
    const res = await w.call()
    assertEquals(res.status, 403)
    assertEquals(w.seen.calls, ['token'])
    assertEquals(w.seen.usage, [])
  }
})

Deno.test('the brand is the holder of the token: a body that names someone else changes nothing', async () => {
  const asked: string[] = []
  const w = world({ profile: (id) => { asked.push(id); return Promise.resolve({ role: 'brand' }) }, takeSlot: (id) => { asked.push(id); return Promise.resolve({ allowed: true, retryAfter: null, error: null }) } })
  await w.call({ text: SENTENCE, user_id: 'someone-else', brand_id: 'other-brand', profile_id: 'someone-else' })
  assertEquals(asked, ['brand-user', 'brand-user'])
  assertEquals(w.seen.usage[0].user_id, 'brand-user')
  assertEquals(JSON.stringify(w.seen.modelBodies[0]).includes('someone-else'), false)
})

Deno.test('a body that is not JSON or has no sentence: 400, and no slot is used', async () => {
  const bad = world()
  assertEquals((await bad.call('not json')).status, 400)
  const empty = world()
  assertEquals((await empty.call({ text: '  a ' })).status, 400)
  assertEquals([...bad.seen.calls, ...empty.seen.calls].includes('limit'), false)
})

Deno.test('the day\'s allowance is checked before the model: when it is used up, the model is never called', async () => {
  const w = world({ takeSlot: () => Promise.resolve({ allowed: false, retryAfter: 3600, error: null }) })
  const res = await w.call()
  assertEquals(await res.json(), { draft: null, reason: 'limit' })
  assertEquals(w.seen.calls.includes('model'), false)
  assertEquals(w.seen.usage, [])
  assertEquals(CAMPAIGN_DRAFT_LIMIT_PER_DAY, 15)
})

Deno.test('a limiter that cannot answer refuses the call (fail closed), as unavailable, not as a used-up day', async () => {
  const w = world({ takeSlot: () => Promise.resolve({ allowed: false, retryAfter: null, error: 'connection lost' }) })
  assertEquals(await (await w.call()).json(), { draft: null, reason: 'unavailable' })
  assertEquals(w.seen.calls.includes('model'), false)
})

Deno.test('no key configured: unavailable, without using a slot', async () => {
  const w = world({ apiKey: undefined })
  assertEquals(await (await w.call()).json(), { draft: null, reason: 'unavailable' })
  assertEquals(w.seen.calls.includes('limit'), false)
})

Deno.test('a usable reply becomes a validated draft, and the spend is logged without any text', async () => {
  const w = world()
  const res = await w.call()
  assertEquals(res.status, 200)
  const out = await res.json()
  assertEquals(out.draft.objective, 'ask')
  assertEquals(out.draft.title, 'Questions about choosing a stick?')
  assertEquals(w.seen.calls, ['token', 'profile', 'limit', 'model'])
  assertEquals(w.seen.usage, [{ user_id: 'brand-user', function: 'campaign-draft', provider: 'claude', model: 'test-model', input_tokens: 900, output_tokens: 120, cached_tokens: 700 }])
  assertEquals(w.seen.logs, [])
})

Deno.test('the request leaves room for reasoning, asks for low effort and never forces the tool', () => {
  const body = campaignDraftRequest('m', SENTENCE)
  assertEquals(body.max_tokens, SHORT_ANSWER_MAX_TOKENS)
  assertEquals(body.max_tokens >= 2000, true)
  assertEquals(body.output_config, { effort: 'low' })
  assertEquals(body.tool_choice, { type: 'auto' })
  assertEquals(body.messages[0].content, `<brand_sentence>\n${SENTENCE}\n</brand_sentence>`)
})

Deno.test('a refusal, a reply cut at max_tokens, no tool call, a model error and an unusable draft are all "unavailable"', async () => {
  const cases: Array<() => Response> = [
    () => Response.json(reply({ stop_reason: 'refusal', content: [] })),
    () => Response.json(reply({ stop_reason: 'max_tokens' })),
    () => Response.json(reply({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Here is a campaign.' }] })),
    () => new Response('overloaded', { status: 529 }),
    () => new Response('not json', { status: 200 }),
    () => Response.json(reply({ content: [{ type: 'tool_use', name: 'fill_campaign', input: { ...TOOL_INPUT, title: 'The #1 sticks', body: 'You will play better.' } }] })),
  ]
  for (const answer of cases) {
    const w = world({ answer })
    assertEquals(await (await w.call()).json(), { draft: null, reason: 'unavailable' })
  }
})

Deno.test('spend is logged whenever the reply could be read, even when no draft came of it; never the sentence', async () => {
  const cut = world({ answer: () => Response.json(reply({ stop_reason: 'max_tokens' })) })
  await cut.call()
  assertEquals(cut.seen.usage.length, 1)
  const failed = world({ answer: () => new Response('overloaded', { status: 529 }) })
  await failed.call()
  // Known limit: with no readable reply there is no usage to log.
  assertEquals(failed.seen.usage, [])
  for (const w of [cut, failed]) {
    assertEquals(w.seen.logs.length, 1)
    assertEquals(w.seen.logs.join(' ').includes('stick'), false)
    assertEquals(JSON.stringify(w.seen.usage).includes('stick'), false)
  }
})

Deno.test('other methods: OPTIONS answers the preflight, GET is refused', async () => {
  const w = world()
  assertEquals((await w.call(undefined, 'good', 'OPTIONS')).status, 200)
  assertEquals((await w.call(undefined, 'good', 'GET')).status, 405)
})

Deno.test('a draft that loses a line, or all of them, logs which check did it and none of the words', async () => {
  const input = { ...TOOL_INPUT, title: 'The best sticks, 50% off', body: 'Write to us about sizes and materials.' }
  const partial = world({ answer: () => Response.json(reply({ content: [{ type: 'tool_use', name: 'fill_campaign', input }] })) })
  assertEquals((await (await partial.call()).json()).draft.title, '')
  assertEquals(partial.seen.logs, ['[campaign-draft] dropped: title:unprovable, title:number, title:statement:discount'])

  const nothing = world({ answer: () => Response.json(reply({ content: [{ type: 'tool_use', name: 'fill_campaign', input: { ...input, body: 'Guaranteed results.' } }] })) })
  assertEquals(await (await nothing.call()).json(), { draft: null, reason: 'unavailable' })
  assertEquals(nothing.seen.logs.length, 1)
  assertEquals(nothing.seen.logs[0].startsWith('[campaign-draft] no draft: title:unprovable'), true)
  assertEquals(/sticks|results|stick\b/i.test(nothing.seen.logs[0]), false)

  const silent = world({ answer: () => Response.json(reply({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Which product do you mean?' }] })) })
  assertEquals(await (await silent.call()).json(), { draft: null, reason: 'unavailable' })
  assertEquals(silent.seen.logs, ['[campaign-draft] no tool call (stop_reason end_turn, blocks text)'])
})

// ── mode 'need' (slice 3): the three-step editor asks where members find the campaign ──
const needReply = (need: unknown) => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'pick_need', input: { need } }], usage: { input_tokens: 300, output_tokens: 20 } })
const needWorld = (answer: () => Response, over: Partial<CampaignDraftDeps> = {}) => {
  const limits: string[] = []
  const w = world({
    answer,
    takeSlot: () => { limits.push('draft'); return Promise.resolve({ allowed: true, retryAfter: null, error: null }) },
    takeNeedSlot: () => { limits.push('need'); return Promise.resolve({ allowed: true, retryAfter: null, error: null }) },
    ...over,
  })
  return { ...w, limits }
}
const NEED_BODY = { mode: 'need', title: '15% off sticks for players', body: 'Composite sticks, all sizes.' }

Deno.test('need: returns one of the four needs, uses its own allowance and logs as campaign-need', async () => {
  const w = needWorld(() => Response.json(needReply('gear')))
  const res = await w.call(NEED_BODY)
  assertEquals(await res.json(), { need: 'gear', source: 'ai' })
  assertEquals(w.limits, ['need'])
  assertEquals(w.seen.usage[0].function, 'campaign-need')
  const sent = JSON.stringify(w.seen.modelBodies[0])
  assertEquals(sent.includes('pick_need'), true)
  assertEquals(sent.includes('fill_campaign'), false)
})

Deno.test('need: a value outside the four, or null, is no need', async () => {
  for (const need of ['shoes', null, 42]) {
    const w = needWorld(() => Response.json(needReply(need)))
    assertEquals(await (await w.call(NEED_BODY)).json(), { need: null, reason: 'none' })
  }
})

Deno.test('need: nothing to sort is 400 before the allowance; limit and failures never throw', async () => {
  const empty = needWorld(() => Response.json(needReply('gear')))
  assertEquals((await empty.call({ mode: 'need', title: ' ', body: '' })).status, 400)
  assertEquals(empty.limits, [])
  const limited = needWorld(() => Response.json(needReply('gear')), { takeNeedSlot: () => Promise.resolve({ allowed: false, retryAfter: 60, error: null }) })
  assertEquals(await (await limited.call(NEED_BODY)).json(), { need: null, reason: 'limit' })
  assertEquals(limited.seen.calls.includes('model'), false)
  const down = needWorld(() => new Response('x', { status: 529 }))
  assertEquals(await (await down.call(NEED_BODY)).json(), { need: null, reason: 'unavailable' })
  const noLimiter = needWorld(() => Response.json(needReply('gear')), { takeNeedSlot: undefined })
  assertEquals(await (await noLimiter.call(NEED_BODY)).json(), { need: null, reason: 'unavailable' })
})

Deno.test('need: a non-brand is refused exactly as for a draft', async () => {
  const w = needWorld(() => Response.json(needReply('gear')), { profile: () => Promise.resolve({ role: 'player' }) })
  assertEquals((await w.call(NEED_BODY)).status, 403)
  assertEquals(w.limits, [])
})

Deno.test('without mode the call is today\'s sentence draft (installed apps unchanged)', async () => {
  const w = needWorld(() => Response.json(reply()))
  const res = await w.call({ text: SENTENCE })
  assertEquals(((await res.json()) as { draft: unknown }).draft !== null, true)
  assertEquals(w.limits, ['draft'])
})

// ── mode 'revise' (slice 6): "Tell Hockia AI what to change" on Check your campaign ──
const CURRENT = { objective: 'offer', title: '15% off sticks for players', body: '15% off any stick, for two weeks.', need: 'gear', roles: ['player'], place: 'everywhere', perk: '15% off', promo_code: 'HOCKIA15' }
const reviseWorld = (input: Record<string, unknown>, over: Partial<CampaignDraftDeps> = {}) => {
  const limits: string[] = []
  const w = world({
    answer: () => Response.json({ stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'fill_campaign', input }], usage: { input_tokens: 800, output_tokens: 90 } }),
    takeSlot: () => { limits.push('draft'); return Promise.resolve({ allowed: true, retryAfter: null, error: null }) },
    takeReviseSlot: () => { limits.push('revise'); return Promise.resolve({ allowed: true, retryAfter: null, error: null }) },
    ...over,
  })
  return { ...w, limits }
}

Deno.test('revise: the change comes back as a whole draft, on its own allowance, logged as campaign-revise', async () => {
  const w = reviseWorld({ ...CURRENT, roles: ['player', 'coach'] })
  const res = await w.call({ mode: 'revise', draft: CURRENT, instruction: 'Also for coaches' })
  const out = (await res.json()) as { draft: { roles: string[]; promo_code: string } }
  assertEquals(out.draft.roles, ['player', 'coach'])
  assertEquals(out.draft.promo_code, 'HOCKIA15')
  assertEquals(w.limits, ['revise'])
  assertEquals(w.seen.usage[0].function, 'campaign-revise')
  const sent = JSON.stringify(w.seen.modelBodies[0])
  assertEquals(sent.includes('Also for coaches'), true)
  assertEquals(sent.includes('HOCKIA15'), true)
})

Deno.test('revise: a number or code the brand never wrote is still dropped', async () => {
  const w = reviseWorld({ ...CURRENT, perk: '30% off', promo_code: 'FREE30' })
  const out = (await (await w.call({ mode: 'revise', draft: CURRENT, instruction: 'Make it shorter' })).json()) as { draft: { perk: string | null; promo_code: string | null } }
  assertEquals(out.draft.perk, null)
  assertEquals(out.draft.promo_code, null)
})

Deno.test('revise: no goal or no change is 400 before the allowance; limit answers limit', async () => {
  const a = reviseWorld(CURRENT)
  assertEquals((await a.call({ mode: 'revise', draft: { title: 'x' }, instruction: 'shorter' })).status, 400)
  assertEquals((await a.call({ mode: 'revise', draft: CURRENT, instruction: ' ' })).status, 400)
  assertEquals(a.limits, [])
  const b = reviseWorld(CURRENT, { takeReviseSlot: () => Promise.resolve({ allowed: false, retryAfter: 60, error: null }) })
  assertEquals(await (await b.call({ mode: 'revise', draft: CURRENT, instruction: 'shorter' })).json(), { draft: null, reason: 'limit' })
  assertEquals(b.seen.calls.includes('model'), false)
})
