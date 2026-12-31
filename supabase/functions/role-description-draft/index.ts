// =========================================================================
// role-description-draft — "Draft it with Hockia AI" (Figma 04 Club 330:596)
// =========================================================================
// Drafts the "About the role" text from the answers to steps 1–2 of Post a
// role. The club edits it before posting; nothing is saved here. Club or
// coach callers only. If the model is unavailable (or the caller is over the
// hourly draft limit), a plain template built from the same answers is
// returned, so the button always fills the field. Model spend is logged to
// ai_usage_log.
//
// mode 'from_text' (Club speed CS1–CS2, Figma 05 204:892): { mode, text } →
// { draft } — one sentence becomes the structured fields of steps 1–3 via a
// forced tool call, validated against the form's vocabularies
// (_shared/role-draft-from-text.ts). Clubs and coaches, its own daily limit
// (role_draft_text); it never uses the member's Hockia AI questions (those
// count nl-search only). No template fallback: { draft: null, reason } and
// the client starts from scratch with the sentence kept.
//
// mode 'revise' (Create with Hockia AI slice 6, 2026-12-12): { mode, draft,
// instruction } → { draft } | { draft: null, reason }. The draft being checked
// plus the club's change returns a whole new draft, same shape and checks as
// from_text (_shared/role-draft-revise.ts). Clubs and coaches, its own daily limit
// (role_draft_revise).
// =========================================================================

import { getCorsHeaders } from '../_shared/cors.ts'
import { getServiceClient } from '../_shared/supabase-client.ts'
import { type Answers, clean, facts, leagueForTeam, roleDescriptionSystem, sanitizeAnswers, stripPlaceholders, templateFor } from '../_shared/role-description-copy.ts'
import { resolveAiLanguage, withOutputLanguage, type MemberLanguage } from '../_shared/ai-language.ts'
import { checkUserRateLimit } from '../_shared/rate-limit.ts'
import { recordAiUsage } from '../_shared/aiUsage.ts'
import { captureException, setSentryUser } from '../_shared/sentry.ts'
import { cleanRoleText, ROLE_DRAFT_SYSTEM, ROLE_DRAFT_TOOL, validateRoleDraft } from '../_shared/role-draft-from-text.ts'
import { keepTheirWords, sameFacts } from '../_shared/keep-their-words.ts'
import { ROLE_REVISE_LIMIT_PER_DAY, cleanRoleInstruction, currentRoleDraft, keepSetFields, roleReviseMessage, roleReviseSystem } from '../_shared/role-draft-revise.ts'

const MODEL = Deno.env.get('CLAUDE_MODEL') || 'claude-sonnet-4-6'
const MAX_CHARS = 700
const DRAFT_LIMIT_PER_HOUR = 20
const ANTHROPIC_TIMEOUT_MS = 20_000
const FROM_TEXT_LIMIT_PER_DAY = 15

Deno.serve(async (req) => {
  const cors = getCorsHeaders(req.headers.get('Origin'))
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  try {
    const supabase = getServiceClient()
    const jwt = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? ''
    const { data: userData } = jwt ? await supabase.auth.getUser(jwt) : { data: { user: null } }
    const userId = userData?.user?.id
    if (!userId) return json({ error: 'auth_required' }, 401)
    setSentryUser(userId)
    const { data: prof } = await supabase
      .from('profiles')
      .select('role, full_name, mens_league_division, womens_league_division')
      .eq('id', userId)
      .maybeSingle()
    const p = prof as { role?: string; full_name?: string | null; mens_league_division?: string | null; womens_league_division?: string | null } | null
    if (!p || (p.role !== 'club' && p.role !== 'coach')) return json({ error: 'forbidden' }, 403)

    let body: { answers?: unknown; mode?: unknown; text?: unknown; locale?: unknown; draft?: unknown; instruction?: unknown; keepWords?: unknown }
    try {
      body = (await req.json()) as typeof body
    } catch {
      return json({ error: 'invalid_body' }, 400)
    }
    const lang = await resolveAiLanguage(supabase, userId, body)
    if (body?.mode === 'from_text') {
      return await draftFromText(supabase, userId, cleanRoleText(body.text), json, lang)
    }
    if (body?.mode === 'revise') {
      return await reviseDraft(supabase, userId, body.draft, cleanRoleInstruction(body.instruction), json, lang, body.keepWords === true)
    }
    const answers: Answers = sanitizeAnswers(body?.answers)
    // A coach's profile name is the person's, never the club's.
    const clubName = (p.role === 'club' ? clean(p.full_name) : '') || (lang === 'es' ? 'Nuestro club' : 'Our club')
    // The client sends the pill label ("Women's"), so normalise before choosing the league.
    const league = leagueForTeam(answers.team, p.mens_league_division, p.womens_league_division)

    const apiKey = Deno.env.get('ANTHROPIC_API_KEY')
    if (!apiKey) return json({ description: templateFor(answers, clubName, lang), source: 'template' })

    const limit = await checkUserRateLimit(supabase, userId, 'role_draft', DRAFT_LIMIT_PER_HOUR, 3600)
    if (limit.error) console.warn('[role-description-draft] rate limit check failed', limit.error)
    if (!limit.allowed) return json({ description: templateFor(answers, clubName, lang), source: 'template' })

    let usage: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number } | null = null
    try {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({
          model: MODEL,
          max_tokens: 400,
          system: [{
            type: 'text',
            cache_control: { type: 'ephemeral' },
            text: roleDescriptionSystem(lang),
          }],
          messages: [{ role: 'user', content: facts(answers, clubName, league).join('\n') }],
        }),
        signal: AbortSignal.timeout(ANTHROPIC_TIMEOUT_MS),
      })
      if (!res.ok) throw new Error(`anthropic ${res.status}`)
      const data = await res.json() as {
        content: Array<{ type: string; text?: string }>
        usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number }
      }
      usage = data.usage ?? null
      const text = stripPlaceholders(data.content.filter((c) => c.type === 'text').map((c) => c.text ?? '').join('').trim())
      if (!text || text.length > MAX_CHARS) throw new Error('empty or too long')
      return json({ description: text, source: 'ai' })
    } catch (err) {
      console.error('[role-description-draft]', String(err))
      return json({ description: templateFor(answers, clubName, lang), source: 'template' })
    } finally {
      if (usage) {
        await recordAiUsage(supabase, {
          user_id: userId,
          function: 'role-description-draft',
          provider: 'claude',
          model: MODEL,
          input_tokens: usage.input_tokens ?? null,
          output_tokens: usage.output_tokens ?? null,
          cached_tokens: usage.cache_read_input_tokens ?? null,
        })
      }
    }
  } catch (err) {
    console.error('[role-description-draft] unhandled', err)
    captureException(err, { functionName: 'role-description-draft' })
    return json({ error: 'internal_error' }, 500)
  }
})

type Json = (body: unknown, status?: number) => Response

async function draftFromText(supabase: ReturnType<typeof getServiceClient>, userId: string, text: string, json: Json, lang: MemberLanguage = 'en', revise?: { current: Record<string, unknown>; keepWords?: boolean }): Promise<Response> {
  if (text.length < (revise ? 2 : 3)) return json({ error: revise ? 'instruction_required' : 'text_required' }, 400)
  const apiKey = Deno.env.get('ANTHROPIC_API_KEY')
  if (!apiKey) return json({ draft: null, reason: 'unavailable' })
  const limit = revise
    ? await checkUserRateLimit(supabase, userId, 'role_draft_revise', ROLE_REVISE_LIMIT_PER_DAY, 86_400)
    : await checkUserRateLimit(supabase, userId, 'role_draft_text', FROM_TEXT_LIMIT_PER_DAY, 86_400)
  if (limit.error) console.warn('[role-description-draft] from_text rate limit check failed', limit.error)
  if (!limit.allowed) return json({ draft: null, reason: 'limit' })

  const today = new Date()
  let usage: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number } | null = null
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 2000,
        system: [{ type: 'text', cache_control: { type: 'ephemeral' }, text: revise ? roleReviseSystem(lang) : withOutputLanguage(ROLE_DRAFT_SYSTEM, lang) }],
        tools: [ROLE_DRAFT_TOOL],
        tool_choice: { type: 'tool', name: ROLE_DRAFT_TOOL.name },
        messages: [{ role: 'user', content: revise ? roleReviseMessage(revise.current, text, today) : `Today is ${today.toISOString().slice(0, 10)}.\nThe club wrote:\n"""${text}"""` }],
      }),
      signal: AbortSignal.timeout(ANTHROPIC_TIMEOUT_MS),
    })
    if (!res.ok) throw new Error(`anthropic ${res.status}`)
    const data = await res.json() as {
      content: Array<{ type: string; name?: string; input?: unknown }>
      usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number }
    }
    usage = data.usage ?? null
    const call = data.content.find((c) => c.type === 'tool_use' && c.name === ROLE_DRAFT_TOOL.name)
    if (!call) throw new Error('no tool call')
    const draft = validateRoleDraft(call.input, today, revise ? `${text}\n${String(revise.current.description ?? '')}` : text)
    const out = revise ? keepSetFields(draft, revise.current) : draft
    // "Improve my text": the club's own words come back wherever another word took their place.
    if (revise?.keepWords && typeof revise.current.description === 'string') {
      out.description = keepTheirWords(revise.current.description, out.description)
      // A number or a "no" that changed is not an improvement: no draft, and the app says it did not work.
      if (!sameFacts(revise.current.description, out.description)) {
        console.warn('[role-description-draft] improve: facts differ, answer dropped')
        return json({ draft: null, reason: 'unavailable' })
      }
    }
    return json({ draft: out, source: 'ai' })
  } catch (err) {
    console.error('[role-description-draft] from_text', String(err))
    return json({ draft: null, reason: 'unavailable' })
  } finally {
    if (usage) {
      await recordAiUsage(supabase, {
        user_id: userId,
        function: 'role-description-draft',
        provider: 'claude',
        model: MODEL,
        input_tokens: usage.input_tokens ?? null,
        output_tokens: usage.output_tokens ?? null,
        cached_tokens: usage.cache_read_input_tokens ?? null,
      })
    }
  }
}

/** mode 'revise': the from_text path with the draft being checked and the club's change. */
function reviseDraft(supabase: ReturnType<typeof getServiceClient>, userId: string, rawDraft: unknown, instruction: string, json: Json, lang: MemberLanguage, keepWords = false): Promise<Response> {
  const current = currentRoleDraft(rawDraft, new Date())
  if (!current) return Promise.resolve(json({ error: 'draft_required' }, 400))
  return draftFromText(supabase, userId, instruction, json, lang, { current, keepWords })
}
