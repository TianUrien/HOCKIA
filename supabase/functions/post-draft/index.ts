// =========================================================================
// post-draft — Hockia AI "Write a post with me" on Home (2026-12-11)
// =========================================================================
// POST { note, locale? } → { post } or { post: null, reason }. The member says
// what happened; one Home post is written from their words and their own
// profile facts (_shared/post-draft.ts). Nothing is posted here: the draft
// opens in the post composer, where the member edits it and taps Post.
// Every role that can post on Home; its own daily limit (post_draft, 10/day);
// usage in ai_usage_log. It never uses the member's Hockia AI questions.
// =========================================================================

import { getCorsHeaders } from '../_shared/cors.ts'
import { getServiceClient } from '../_shared/supabase-client.ts'
import { checkUserRateLimit } from '../_shared/rate-limit.ts'
import { recordAiUsage } from '../_shared/aiUsage.ts'
import { captureException, setSentryUser } from '../_shared/sentry.ts'
import { resolveAiLanguage } from '../_shared/ai-language.ts'
import { cleanNote, NOTE_MIN, POST_DRAFT_TOOL, postDraftSystem, postFactLines, validatePostDraft } from '../_shared/post-draft.ts'

const MODEL = Deno.env.get('CLAUDE_MODEL') || 'claude-sonnet-4-6'
const LIMIT_PER_DAY = 10
const TIMEOUT_MS = 30_000
const ROLES = ['player', 'coach', 'umpire', 'club', 'brand']

Deno.serve(async (req) => {
  const cors = getCorsHeaders(req.headers.get('Origin'))
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  try {
    const supabase = getServiceClient()
    const jwt = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? ''
    const { data: userData } = jwt ? await supabase.auth.getUser(jwt) : { data: { user: null } }
    const userId = userData?.user?.id
    if (!userId) return json({ error: 'auth_required' }, 401)
    setSentryUser(userId)

    let body: { note?: unknown; locale?: unknown }
    try { body = await req.json() } catch { return json({ error: 'invalid_body' }, 400) }
    const note = cleanNote(body.note)
    if (note.length < NOTE_MIN) return json({ error: 'note_required' }, 400)
    const lang = await resolveAiLanguage(supabase, userId, body)

    const { data: prof } = await supabase
      .from('profiles')
      .select('role, full_name, position, current_club, base_location, is_blocked, frozen_minor_at')
      .eq('id', userId)
      .maybeSingle()
    const p = prof as { role?: string; full_name?: string | null; position?: string | null; current_club?: string | null; base_location?: string | null; is_blocked?: boolean; frozen_minor_at?: string | null } | null
    // Hidden members (blocked, frozen minors) cannot post, so they get no drafts either.
    if (!p || !p.role || !ROLES.includes(p.role) || p.is_blocked || p.frozen_minor_at) return json({ error: 'forbidden' }, 403)

    const apiKey = Deno.env.get('ANTHROPIC_API_KEY')
    if (!apiKey) return json({ post: null, reason: 'unavailable' })
    const limit = await checkUserRateLimit(supabase, userId, 'post_draft', LIMIT_PER_DAY, 86_400)
    if (limit.error) console.warn('[post-draft] rate limit check failed', limit.error)
    if (!limit.allowed) return json({ post: null, reason: 'limit' })

    // People get their first name only; clubs and brands their name.
    const name = p.full_name?.trim() ? (p.role === 'club' || p.role === 'brand' ? p.full_name.trim() : p.full_name.trim().split(/\s+/)[0]) : null
    const facts = postFactLines({ role: p.role, name, position: p.position, current_club: p.current_club, base_location: p.base_location })
    const prompt = `What happened, in the member's words: """${note}"""\n\nProfile facts:\n${facts}`

    type Usage = { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number }
    let usage: Usage | null = null
    let raw: unknown
    try {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({
          model: MODEL,
          max_tokens: 700,
          system: [{ type: 'text', cache_control: { type: 'ephemeral' }, text: postDraftSystem(lang) }],
          tools: [POST_DRAFT_TOOL],
          tool_choice: { type: 'tool', name: POST_DRAFT_TOOL.name },
          messages: [{ role: 'user', content: prompt }],
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      if (!res.ok) throw new Error(`anthropic ${res.status}: ${(await res.text()).slice(0, 300)}`)
      const data = await res.json() as { content: Array<{ type: string; name?: string; input?: unknown }>; usage?: Usage }
      usage = data.usage ?? null
      raw = data.content.find((c) => c.type === 'tool_use' && c.name === POST_DRAFT_TOOL.name)?.input
      if (!raw) throw new Error('no tool call')
    } catch (err) {
      console.error('[post-draft] model', String(err))
      return json({ post: null, reason: 'unavailable' })
    } finally {
      if (usage) await recordAiUsage(supabase, { user_id: userId, function: 'post-draft', provider: 'claude', model: MODEL, input_tokens: usage.input_tokens ?? null, output_tokens: usage.output_tokens ?? null, cached_tokens: usage.cache_read_input_tokens ?? null })
    }

    const post = validatePostDraft(raw, lang)
    // Lengths only, never the text: what a member wrote stays out of the logs.
    if (!post) console.warn('[post-draft] the draft broke a rule', { noteLength: note.length })
    return json(post ? { post } : { post: null, reason: 'unavailable' })
  } catch (err) {
    captureException(err, { functionName: 'post-draft' })
    console.error('[post-draft]', String(err))
    return json({ error: 'internal' }, 500)
  }
})
