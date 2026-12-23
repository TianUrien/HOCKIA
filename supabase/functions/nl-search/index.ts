// deno-lint-ignore-file no-explicit-any
/**
 * Natural Language Search edge function.
 *
 * Accepts a natural language query, parses it into structured filters via an
 * LLM (Gemini by default, swappable via LLM_PROVIDER env var), resolves text
 * values to database IDs, and calls the discover_profiles RPC.
 *
 * POST /functions/v1/nl-search
 * Body: { query: string, history?: { role: 'user'|'assistant', content: string }[] }
 * Auth: Bearer token (authenticated users only)
 *
 * Response contract additions (2026-10-03, Hockia AI v2):
 *   - `kind: 'cap_reached'` — HTTP 200, `data: []`, `ai_message` carries the
 *     limit copy; sent before any LLM call once the member has asked
 *     AI_DAILY_QUESTION_CAP questions since UTC midnight (ai_questions_today).
 *   - `open_roles_total` on candidate role answers (opportunity_results /
 *     no_results with opportunity_filters): the size of the open-role pool
 *     the answer was drawn from, for the "From N open roles" caption.
 *   - Every answered question writes one ai_usage_log row (see
 *     _shared/aiUsage.ts); deploy with `--no-verify-jwt` (config.toml pins it).
 *
 * D5.2 (2026-10-04): body `{ mode: 'role_suggestions_refine', opportunity_id,
 * query, history? }` refines the role's stored suggestions (see
 * handleRoleSuggestionsRefine). Response: `kind: 'role_suggestions_refine'`,
 * `ai_message`, `match_ids` (subset of the stored suggestions, best first),
 * `chips`; `kind: 'soft_error'` on failure; 403 for anyone but the publisher;
 * `kind: 'cap_reached'` like every other question.
 */

import { goalSummary } from '../_shared/member-goal.ts'
import { parseScreenKind } from '../_shared/screen-context.ts'
import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { AsyncLocalStorage } from 'node:async_hooks'
import { currentAiLanguage, inCurrentLanguage, resolveAiLanguage, runWithAiLanguage, setCurrentAiLanguage, type AiLanguageHolder } from '../_shared/ai-language.ts'
import { spanishPlaceName } from '../_shared/country-names-es.ts'
import { slowStep } from '../_shared/slow-step.ts'
import { countSpanishIssues, reviewSpanishAnswer, type SpanishReview } from '../_shared/spanish-review.ts'
import { buildRoleSummaryEs, canonicalQuery, countryNameEs, entityPluralEs, entitySingularEs, localizeNlBody, positionPluralEs, positionSingularEs, stepLabelEs } from '../_shared/nl-search-es.ts'
import { getServiceClient } from '../_shared/supabase-client.ts'
import type { Database } from '../_shared/database.types.ts'
import { getCorsHeaders } from '../_shared/cors.ts'
import { captureException } from '../_shared/sentry.ts'
import { parseSearchQuery, synthesizeQualitativeInsights, composeNoResults, answerPlatformHelp, refineRoleSuggestions, PROMPT_VERSION, type LLMCallMeta, type ParsedFilters, type SearchIntent, type HistoryTurn, type ProfileQualitativeData, type UserContext } from '../_shared/llm-client.ts'
import { classifyEntityType, entityTypeToRole, hasRecruitingIntent, routeForViewer, type RoutedIntent } from '../_shared/intent-router.ts'
import {
  runOpportunitySearch,
  toOpportunityResult,
  describeRoleNoun,
  buildOpportunityMessage,
  buildAlreadyAppliedMessage,
  buildIneligibleMessage,
  buildNoOpportunitiesMessage,
  includeTestPublisherRoles,
  isStagingProject,
  mergeOpportunityRows,
  testPublisherRowsToOpportunityRows,
  withoutAppliedRoles,
  withoutOwnRoles,
  type CountryRef,
  type OpportunityRow,
  type TestPublisherRoleRow,
  type Viewer as CandidateViewer,
} from '../_shared/opportunity-search.ts'
import { labelFor, labelForInline, positionLabel, scrubInternalValues } from '../_shared/display-labels.ts'
import { AI_DAILY_QUESTION_CAP, aiQuestionCapReached, recordAiUsage } from '../_shared/aiUsage.ts'
import { boundHistory, CONTINUATION_WINDOW_MINUTES } from '../_shared/history-limits.ts'
import { REFINE_EMPTY_POOL, REFINE_MODE, buildRefineCandidates, isUuid, type CountryName } from '../_shared/role-suggestions-refine.ts'
import { detectInternationalIntent, countryMentionedOutsideSpans, tournamentAliasPatterns, tournamentIncludesDomestic, rowTextLevel, rowTextMatchesCountry, BIO_NT_MARKERS, hasNationalTeamIntent, LOOSE_INTL_HINT } from '../_shared/international-taxonomy.ts'
import { resolveFeatureCta } from '../_shared/hockia-features.ts'
import {
  type AppliedSearch,
  buildRoleSummary,
  type ClarifyingOption,
  getAnswerFailedActions,
  getGreetingActions,
  getNoResultsActions,
  getRecoveryActions,
  getRepeatedSoftErrorActions,
  getSelfAdviceActions,
  getSoftErrorActions,
  type ResponseKind,
  type SuggestedAction,
} from '../_shared/suggested-actions.ts'
import { detectRecoveryQuery } from '../_shared/recovery.ts'
import { ROLE_ASK_MODE, ROLE_ASK_SYSTEM, SHORT_ANSWER_MAX_TOKENS, SHORT_ANSWER_OUTPUT, readShortAnswer } from '../_shared/role-ask.ts'
import { SUMMARY_MODE, SUMMARY_SYSTEM, sanitizeApplicants, summaryFacts } from '../_shared/applicants-summary.ts'
import { loadMemberRoleFacts } from '../_shared/member-role-facts.ts'
import { factLines } from '../_shared/apply-note.ts'
import { detectClarifyingNeed } from '../_shared/clarifying.ts'
import { scopeFiltersToRoles } from '../_shared/role-filter-scope.ts'
import { allOfHockiaQuery, ANY_POSITION_TITLE, applicantCriteria, hasApplicantCriteria, openingNameFromTitle, outsideSearchQuery, shouldScopeToApplicants, type ApplicantCriteria } from '../_shared/applicant-criteria.ts'
import { buildSofteningLadder, describeSoftening, type GeoSofteningStep } from '../_shared/geo-softening.ts'

// EU passport country code list — single source of truth for eu_passport
// derivation. discover_profiles uses the same set internally to filter, but
// it does NOT project an eu_passport column, so we mirror the derivation
// here for both UserContext (caller's own EU status) and the Phase 4 MVP-A
// shortlist builder (per-row EU status).
const EU_PASSPORT_CODES = new Set([
  'AT','BE','BG','HR','CY','CZ','DK','EE','FI','FR','DE','GR','HU','IE','IT',
  'LV','LT','LU','MT','NL','PL','PT','RO','SK','SI','ES','SE',
])

// Map raw coach_specialization enum values to human-readable labels for the
// shortlist prompt. Mirrors the client-side label map in
// client/src/lib/coachSpecializations.ts so the LLM sees natural prose
// regardless of provider — defends against future model swaps that might
// echo enum strings back to users.
const COACH_SPECIALIZATION_LABEL: Record<string, string> = {
  head_coach: 'head coach',
  assistant_coach: 'assistant coach',
  goalkeeper_coach: 'goalkeeper coach',
  youth_coach: 'youth coach',
  strength_conditioning: 'strength & conditioning coach',
  performance_analyst: 'performance analyst',
  sports_scientist: 'sports scientist',
  other: 'other',
}

interface DiscoveryEventParams {
  user_id: string
  role: string | null
  query_text: string
  intent: string
  parsed_filters: ParsedFilters | null
  result_count: number
  has_qualitative: boolean
  llm_provider: string
  response_time_ms: number
  error_message: string | null
  prompt_tokens: number | null
  completion_tokens: number | null
  cached_tokens: number | null
  prompt_version: string
  fallback_used: boolean
  retry_count: number
}

/** Insert a discovery event row. Called via fireAndForget so it never blocks
 *  the response; swallows any insert error to stay analytics-only.
 *
 *  Also writes the AI cost log (ai_usage_log, founder ruling 2026-10-03):
 *  one row per answered question with the request's summed LLM tokens (parse +
 *  synth + shortlist + no-results passes) priced per model. The daily cap
 *  (ai_questions_today) counts these rows, so a question that needed no LLM
 *  call (recovery short-circuit, canned redirect) still counts as asked. */
async function logDiscoveryEvent(
  // deno-lint-ignore no-explicit-any
  client: any,
  params: DiscoveryEventParams
): Promise<void> {
  await recordAiUsage(client, {
    user_id: params.user_id,
    function: 'nl-search',
    provider: params.llm_provider,
    input_tokens: params.prompt_tokens,
    output_tokens: params.completion_tokens,
    cached_tokens: params.cached_tokens,
  })
  try {
    await client.from('discovery_events').insert({
      user_id: params.user_id,
      role: params.role,
      query_text: params.query_text,
      intent: params.intent,
      parsed_filters: params.parsed_filters,
      result_count: params.result_count,
      has_qualitative: params.has_qualitative,
      llm_provider: params.llm_provider,
      response_time_ms: params.response_time_ms,
      error_message: params.error_message,
      prompt_tokens: params.prompt_tokens,
      completion_tokens: params.completion_tokens,
      cached_tokens: params.cached_tokens,
      prompt_version: params.prompt_version,
      fallback_used: params.fallback_used,
      retry_count: params.retry_count,
    })
  } catch {
    // Never fail the response over analytics logging
  }
}

/** Run a promise detached from the response lifecycle. Uses EdgeRuntime.waitUntil
 *  when available (keeps the runtime alive until the promise settles) and falls
 *  back to a plain catch in local dev. */
function fireAndForget(promise: Promise<unknown>): void {
  // deno-lint-ignore no-explicit-any
  const edgeRuntime = (globalThis as any).EdgeRuntime
  const tracked = promise.catch(() => null)
  if (edgeRuntime && typeof edgeRuntime.waitUntil === 'function') {
    edgeRuntime.waitUntil(tracked)
  }
}

function sumNullable(a: number | null, b: number | null): number | null {
  if (a === null && b === null) return null
  return (a ?? 0) + (b ?? 0)
}

/** Result-count limits for Hockia AI search (Phase 1a). */
const DEFAULT_RESULT_LIMIT = 5
const MAX_RESULT_LIMIT = 25

/** English number words Hockia AI understands as result counts. */
const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
  nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14,
  fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fifty: 50,
}
const NUMBER_WORD_KEYS = Object.keys(NUMBER_WORDS).join('|')
// A count token is a 1–3 digit number OR an English number word.
const NUMBER_TOKEN = `\\d{1,3}|${NUMBER_WORD_KEYS}`
// Up to 3 filler words may sit between the count and the result noun
// ("2 [great young] players") — but never a number word or "and", which
// mark the *next* count in a compound query and must not be swallowed.
const COUNT_FILLER = `(?:(?!(?:${NUMBER_WORD_KEYS}|and)\\b)[a-z'’-]+\\s+){0,3}`

/**
 * Normalise colloquial English count phrases ("a couple of players",
 * "a few clubs") into digit form so tryExtractCount / extractRoleCounts
 * see them as ordinary counts. Production audit B10: "a couple of"
 * silently became the default 5 instead of 2.
 */
function normalizeColloquialCounts(q: string): string {
  return q
    .replace(/\ba couple of\b/gi, '2 ')
    .replace(/\ba couple\b/gi, '2 ')
    .replace(/\ba pair of\b/gi, '2 ')
    .replace(/\ba few\b/gi, '3 ')
    .replace(/\ba handful of\b/gi, '5 ')
}

/** Parse a count token (digits or a number word) → positive integer | null. */
function parseCountToken(token: string): number | null {
  const t = token.toLowerCase()
  if (/^\d+$/.test(t)) {
    const n = parseInt(t, 10)
    return Number.isFinite(n) && n > 0 ? n : null
  }
  return NUMBER_WORDS[t] ?? null
}

/** Hockey position nouns Hockia AI counts by ("10 defenders") — a
 *  defender is a player, but the user names them by position. Singular
 *  and plural both accepted. */
const POSITION_NOUNS =
  'goalkeepers?|defenders?|midfielders?|forwards?|strikers?|attackers?' +
  // Spanish position vocabulary (Argentine + general) — same canonical positions.
  '|arquer[oa]s?|porter[oa]s?|guardavallas|defensor(?:es|as?)?|zaguer[oa]s?|mediocampistas?|volantes?|delanter[oa]s?|atacantes?'

/**
 * Try to extract an explicit result count from the raw query.
 *
 * Returns the parsed number (clamped to MAX_RESULT_LIMIT) when the user
 * named one — digits or number words, sitting next to a recognised role
 * *or* position noun ("show me 10 defenders", "find five clubs", "top 3
 * coaches"). Returns null when no count was given so the caller can apply
 * its own default (general searches default to 5; the world-club path
 * keeps a larger directory window).
 *
 * A number immediately followed by an age word is ignored — so "25 year
 * old players", "U25 defenders" and "2+ references" never read as a count.
 */
function tryExtractCount(rawQuery: string): number | null {
  const q = normalizeColloquialCounts(rawQuery)
  const noun = `players?|coaches?|clubs?|brands?|umpires?|profiles?|results?|people|users?|options?|matches|${POSITION_NOUNS}`
  const m =
    q.match(
      new RegExp(`\\b(${NUMBER_TOKEN})\\s+(?!years?\\b|yo\\b|yr\\b)${COUNT_FILLER}(?:${noun})\\b`, 'i'),
    ) ||
    q.match(new RegExp(`\\b(?:top|best|first)\\s+(${NUMBER_TOKEN})\\b`, 'i'))
  if (m) {
    const n = parseCountToken(m[1])
    if (n != null && n > 0) return Math.min(n, MAX_RESULT_LIMIT)
  }
  return null
}

/** Resolve how many results a search should return — explicit count when
 *  named, otherwise DEFAULT_RESULT_LIMIT ("the best 5 first"). The world-
 *  club path uses tryExtractCount directly with its own default. */
function resolveResultLimit(rawQuery: string): number {
  return tryExtractCount(rawQuery) ?? DEFAULT_RESULT_LIMIT
}

/** Result-noun → canonical role. Drives compound multi-role detection. */
const ROLE_NOUNS: Record<string, string> = {
  player: 'player', players: 'player',
  coach: 'coach', coaches: 'coach',
  club: 'club', clubs: 'club',
  brand: 'brand', brands: 'brand',
  umpire: 'umpire', umpires: 'umpire',
}

/** Position noun → canonical lowercase position (matches the values
 *  stored in profiles.position / secondary_position). Positions always
 *  belong to the 'player' role, so a compound entry with a position
 *  becomes role='player' + a position filter on that sub-search. */
const POSITION_TO_ROLE: Record<string, string> = {
  goalkeeper: 'goalkeeper', goalkeepers: 'goalkeeper',
  defender: 'defender', defenders: 'defender',
  midfielder: 'midfielder', midfielders: 'midfielder',
  forward: 'forward', forwards: 'forward',
  striker: 'striker', strikers: 'striker',
  attacker: 'attacker', attackers: 'attacker',
  // Spanish synonyms (Argentine + general) → canonical English position.
  arquero: 'goalkeeper', arquera: 'goalkeeper', arqueros: 'goalkeeper', arqueras: 'goalkeeper',
  portero: 'goalkeeper', portera: 'goalkeeper', porteros: 'goalkeeper', porteras: 'goalkeeper',
  guardavallas: 'goalkeeper',
  defensor: 'defender', defensora: 'defender', defensores: 'defender', defensoras: 'defender',
  zaguero: 'defender', zaguera: 'defender', zagueros: 'defender', zagueras: 'defender',
  mediocampista: 'midfielder', mediocampistas: 'midfielder', volante: 'midfielder', volantes: 'midfielder',
  delantero: 'forward', delantera: 'forward', delanteros: 'forward', delanteras: 'forward',
  atacante: 'forward', atacantes: 'forward',
}

/** Canonical role → [singular, plural] label. */
const ROLE_LABELS: Record<string, [string, string]> = {
  player: ['player', 'players'],
  coach: ['coach', 'coaches'],
  club: ['club', 'clubs'],
  brand: ['brand', 'brands'],
  umpire: ['umpire', 'umpires'],
}

function roleLabel(role: string, n: number): string {
  const pair = ROLE_LABELS[role]
  return pair ? pair[n === 1 ? 0 : 1] : role
}

/** Join ["2 players","1 coach"] → "2 players and 1 coach". */
function joinList(parts: string[]): string {
  if (parts.length <= 1) return parts[0] ?? ''
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
}

/**
 * Phase 1c (+ audit round 3) — extract every explicit "<count> <noun>" pair
 * from a query, in order, de-duped by (role, position):
 *   "Find me 2 players and 1 coach"
 *     → [{role:'player',count:2},{role:'coach',count:1}]
 *   "Find me 1 goalkeeper and 1 midfielder"
 *     → [{role:'player',position:'goalkeeper',count:1},
 *        {role:'player',position:'midfielder',count:1}]
 * Two or more pairs makes it a compound multi-role/position search. Age
 * phrases ("25 year old players") are excluded the same way
 * resolveResultLimit does.
 */
function extractRoleCounts(rawQuery: string): { role: string; position?: string; count: number }[] {
  const q = normalizeColloquialCounts(rawQuery)
  const nouns = [...Object.keys(ROLE_NOUNS), ...Object.keys(POSITION_TO_ROLE)].join('|')
  const re = new RegExp(
    `\\b(${NUMBER_TOKEN})\\s+(?!years?\\b|yo\\b|yr\\b)${COUNT_FILLER}(${nouns})\\b`,
    'gi',
  )
  const out: { role: string; position?: string; count: number }[] = []
  const seen = new Set<string>()
  let m: RegExpExecArray | null
  while ((m = re.exec(q)) !== null) {
    const count = parseCountToken(m[1])
    const noun = m[2].toLowerCase()
    const position = POSITION_TO_ROLE[noun]
    const role = position ? 'player' : ROLE_NOUNS[noun]
    if (!role || count == null || count <= 0) continue
    const key = position ? `${role}:${position}` : role
    if (seen.has(key)) continue
    seen.add(key)
    const entry: { role: string; position?: string; count: number } = {
      role,
      count: Math.min(count, MAX_RESULT_LIMIT),
    }
    if (position) entry.position = position
    out.push(entry)
  }
  return out
}

/**
 * Compose the response message for a compound multi-role search from the
 * rows actually returned — "Here are 2 players and 1 coach." A requested
 * role that yielded nothing is called out honestly rather than silently
 * dropped.
 */
function buildCompoundMessage(
  roleCounts: { role: string; position?: string; count: number }[],
  rows: { role?: string; position?: string; secondary_position?: string }[],
): string {
  // Position-aware label: a position entry counts in its own units
  // ("1 goalkeeper and 1 midfielder"), not just by role ("2 players").
  const entryLabel = (rc: { role: string; position?: string }, n: number) =>
    rc.position ? (n === 1 ? rc.position : `${rc.position}s`) : roleLabel(rc.role, n)
  const present: string[] = []
  const absent: string[] = []
  for (const rc of roleCounts) {
    const matches = rc.position
      ? rows.filter(r =>
          r.role === rc.role &&
          (r.position?.toLowerCase() === rc.position ||
            r.secondary_position?.toLowerCase() === rc.position))
      : rows.filter(r => r.role === rc.role)
    const got = matches.length
    if (got > 0) present.push(`${got} ${entryLabel(rc, got)}`)
    else absent.push(entryLabel(rc, 2))
  }
  let msg = ''
  if (present.length > 0) {
    const verb = present.length === 1 && present[0].startsWith('1 ') ? 'is' : 'are'
    msg = `Here ${verb} ${joinList(present)}, ranked by profile completeness.`
  }
  if (absent.length > 0) {
    msg += `${msg ? ' ' : ''}I couldn't find any ${joinList(absent)} matching that.`
  }
  return msg || 'No matching profiles found.'
}

// ─────────────────────────────────────────────────────────────────────────
// Bio credentials — keyword scan of about-me prose (Phase 6, B14)
// ─────────────────────────────────────────────────────────────────────────
//
// The ranker historically only read structured fields (Journey, references,
// current_club, media) — so a Marcia LaPlante with World Cup / Pan Am /
// NCAA credentials in her bio prose ranked as "Good match" with thin
// bullets while less-decorated profiles outscored her. Scan the bio for
// high-signal terms and treat each hit as a strength signal AND a card
// bullet. Cheap (regex) and zero LLM cost.

const BIO_CREDENTIAL_PATTERNS: { pattern: RegExp; label: string }[] = [
  { pattern: /\bworld cup\b/i, label: 'World Cup experience' },
  { pattern: /\bolympic[s]?\b/i, label: 'Olympic experience' },
  { pattern: /\bcommonwealth games?\b/i, label: 'Commonwealth Games' },
  { pattern: /\bpan ?am(?:erican)?(?:\s+games?)?\b/i, label: 'Pan American competition' },
  { pattern: /\bchampions trophy\b/i, label: 'Champions Trophy' },
  { pattern: /\bfih (?:level|world|pro|champion|hockey)/i, label: 'FIH credential' },
  { pattern: /\bnational team\b/i, label: 'National team' },
  { pattern: /\bncaa( division)?\b/i, label: 'NCAA experience' },
  { pattern: /\bpremier(?:ship| league)\b/i, label: 'Premier League / Premiership' },
  { pattern: /\beuro(?:pean| ?hockey) (?:league|cup)\b/i, label: 'European hockey competition' },
  { pattern: /\beuro hockey league\b/i, label: 'Euro Hockey League' },
  { pattern: /\bcaptain(?:ed)?\b/i, label: 'Captain' },
  { pattern: /\bgold medal\b/i, label: 'Gold medal' },
  { pattern: /\bsilver medal\b/i, label: 'Silver medal' },
  { pattern: /\bbronze medal\b/i, label: 'Bronze medal' },
]

/** Returns the de-duped credential labels found in the bio. Order matches
 *  the BIO_CREDENTIAL_PATTERNS list (so World Cup beats Pan Am beats NCAA). */
function detectBioCredentials(bio: string | null | undefined): string[] {
  if (!bio) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const { pattern, label } of BIO_CREDENTIAL_PATTERNS) {
    if (pattern.test(bio) && !seen.has(label)) {
      out.push(label)
      seen.add(label)
    }
  }
  return out
}

/** Free-text Journey-entry highlights ("Top Scorer 2025 top max high") are
 *  user-entered and can be noisy — filter the obvious junk before promoting
 *  to a recruiter-facing bullet (Phase 6, B19). */
function isCleanHighlightText(s: string): boolean {
  const t = s.trim()
  if (t.length < 4 || t.length > 70) return false
  const words = t.split(/\s+/)
  // Any single word > 18 chars likely a typo or run-on string.
  if (words.some(w => w.length > 18)) return false
  // Three consecutive identical words = repetition glitch ("top top top").
  for (let i = 0; i < words.length - 2; i++) {
    const w = words[i].toLowerCase()
    if (w === words[i + 1].toLowerCase() && w === words[i + 2].toLowerCase()) return false
  }
  return true
}

/** Rule-based fit_level for a discover result. All returned rows already
 *  match the search criteria (hard filters in discover_profiles), so this
 *  reflects PROFILE STRENGTH — the deterministic replacement for the LLM
 *  composeShortlist pass that used to produce non-deterministic tiers. */
function fitLevelForDiscoverResult(
  r: { accepted_reference_count?: number; current_club?: string | null; career_entry_count?: number; highlight_video_url?: string | null; profile_completeness_pct?: number | null },
  career: { entry_type?: string | null }[],
  bioCredCount: number,
): 'strong_match' | 'possible_match' | 'needs_more_info' {
  let strength = 0
  strength += Math.min((r.accepted_reference_count ?? 0) * 2, 6)
  if (career.some(c => c.entry_type === 'national_team')) strength += 3
  if (r.current_club) strength += 1
  if ((r.career_entry_count ?? 0) >= 3) strength += 1
  if (r.highlight_video_url) strength += 1
  strength += Math.min(bioCredCount * 2, 4)
  const completeness = r.profile_completeness_pct ?? 0
  if (strength >= 5 && completeness >= 60) return 'strong_match'
  if (strength >= 2 || completeness >= 40) return 'possible_match'
  return 'needs_more_info'
}

/** A Journey (career_history) row, narrowed to the fields highlights need. */
interface CareerRow {
  entry_type?: string | null
  club_name?: string | null
  location_country?: string | null
  highlights?: string[] | null
  start_date?: string | null
  end_date?: string | null
}

/**
 * Phase 3 — derive up to 4 concrete, recruiter-facing "Profile highlights"
 * for one profile, purely rule-based (no LLM). Drawn from the player's
 * Journey entries plus a couple of profile signals, in priority order:
 *
 *   1. national-team selection   — the strongest pedigree signal
 *   2. club experience           — the two most-recent clubs
 *   3. verified references       — accepted_reference_count
 *   4. stated achievements       — the per-entry `highlights` the user wrote
 *   5. Journey depth             — entry count, when substantial
 *   6. open to new opportunities — soft availability signal
 *
 * Never emits debug-style reasons ("name matches query") — only concrete
 * facts a recruiter can act on.
 */
function buildProfileHighlights(
  career: CareerRow[],
  result: { accepted_reference_count?: number; open_to_opportunities?: boolean; bio?: string | null },
): string[] {
  // Most-recent first: current roles (no end_date) lead, then by start_date.
  const sorted = [...career].sort((a, b) => {
    const aCurrent = !a.end_date
    const bCurrent = !b.end_date
    if (aCurrent !== bCurrent) return aCurrent ? -1 : 1
    return (b.start_date ?? '').localeCompare(a.start_date ?? '')
  })

  const out: string[] = []
  const seen = new Set<string>()
  const add = (raw: string | null | undefined) => {
    const t = (raw ?? '').trim()
    if (!t || out.length >= 4) return
    const key = t.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    out.push(t.length > 70 ? `${t.slice(0, 67).trimEnd()}…` : t)
  }

  // 1. National-team selection.
  const natTeam = sorted.find(e => e.entry_type === 'national_team' && e.club_name)
  if (natTeam) add(`Selected for ${natTeam.club_name}`)

  // 2. Bio credentials (Phase 6, B14). Surfaces the World Cup / Olympic /
  //    NCAA / Premier League mentions buried in profile bio prose so the
  //    recruiter sees them in the bullets — not just in the score.
  for (const cred of detectBioCredentials(result.bio)) add(cred)

  // 3. Club experience — up to two most-recent clubs.
  let clubs = 0
  for (const e of sorted) {
    if (clubs >= 2) break
    if (e.entry_type === 'club' && e.club_name) {
      add(e.location_country
        ? `Played for ${e.club_name} in ${e.location_country}`
        : `Played for ${e.club_name}`)
      clubs++
    }
  }

  // 4. Verified references.
  const refs = result.accepted_reference_count ?? 0
  if (refs > 0) add(`${refs} accepted reference${refs === 1 ? '' : 's'}`)

  // 5. Stated achievements from Journey entries — free-text, so gate on
  //    isCleanHighlightText to skip typo / repetition glitches (B19).
  for (const e of sorted) {
    for (const h of (e.highlights ?? [])) {
      if (isCleanHighlightText(h)) add(h)
    }
  }

  // 6. Career history depth.
  if (career.length >= 3) add(`${career.length} career history entries`)

  // 7. Open to new opportunities.
  if (result.open_to_opportunities) add('Open to new opportunities')

  return out.slice(0, 4)
}

// ─────────────────────────────────────────────────────────────────────────
// Phase 5 — Opportunity-owner recruitment recommendations
// ─────────────────────────────────────────────────────────────────────────
//
// When a club or coach asks Hockia AI "who is my strongest match", "best
// applicants for my opportunity", "who should I review first" — this
// handler answers from their own applicant pipeline. Fit first, profile
// strength second, completeness only as a tiebreaker. Respects the
// owner's triage labels (rejected is never recommended). Bullets are
// rule-based — every claim is traceable to data on the applicant's
// profile, never invented.

const EU_PASSPORT_CODES_OWN = [
  'AT','BE','BG','HR','CY','CZ','DK','EE','FI','FR',
  'DE','GR','HU','IE','IT','LV','LT','LU','MT','NL',
  'PL','PT','RO','SK','SI','ES','SE',
] as const

// DB enum → user-facing label shown on the Applicants screen.
//
// IMPORTANT: `shortlisted` here means "the owner clicked Top pick" on the
// Applicants screen — it is NOT the ATS-conventional "moved to next round"
// semantic. Future engineers reading the enum: treat shortlisted = Good
// fit owner-action throughout this feature. Owners must never see the
// raw enum string anywhere in the UI.
const TRIAGE_LABEL: Record<string, string> = {
  pending: 'Unsorted',
  shortlisted: 'Top pick',
  maybe: 'Maybe',
  rejected: 'Not a fit',
}

/** Format an opportunity_position enum value for display: head_coach → "Head Coach". */
function formatPosition(pos: string | null | undefined): string {
  if (!pos) return ''
  return pos.split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
}

/** Human label for an opportunity in copy / chips. Prefers the position
 *  noun ("Goalkeeper"); falls back to title-cased opportunity_type when
 *  position is null. Never returns empty — empty produces the "for your
 *  opening" / "Show  applicants" double-space class of bug (B0, scenario 8,
 *  Coach-orientation echo). Used everywhere user-facing copy interpolates
 *  the opportunity's identity. */
function opportunityLabel(opp: { position: string | null; opportunity_type: string; title?: string | null; any_position?: boolean }): string {
  // An "any position" opening is named by the club's own title: its stored
  // position is a form default, not what the club asked for (2026-11-30).
  if (opp.any_position && opp.title) return openingNameFromTitle(opp.title)
  return formatPosition(opp.position)
    || (opp.opportunity_type.charAt(0).toUpperCase() + opp.opportunity_type.slice(1))
}


interface OwnerApplicant {
  applicant_id: string
  full_name: string | null
  role: string
  avatar_url: string | null
  position: string | null
  secondary_position: string | null
  open_to_play: boolean
  open_to_coach: boolean
  accepted_reference_count: number
  career_entry_count: number
  profile_completeness_pct: number | null
  highlight_video_url: string | null
  current_club: string | null
  nationality_country_id: number | null
  nationality2_country_id: number | null
  triage_status: 'pending' | 'shortlisted' | 'maybe' | 'rejected'
  applied_at: string
  /** Phase 6 (B14) — bio prose scanned for high-signal credentials
   *  (World Cup, NCAA, Pan Am…) that don't surface from structured
   *  career_history alone. */
  bio: string | null
  bio_credentials: string[]
}

interface OwnerOpportunity {
  opportunity_id: string
  title: string
  /** '' for an "any position" opening (see any_position). */
  position: string
  /** The title says any position: the stored position is ignored. */
  any_position: boolean
  opportunity_type: 'player' | 'coach'
  gender: string | null
  eu_passport_required: boolean
  applicants: OwnerApplicant[]
  triage_breakdown: { pending: number; shortlisted: number; maybe: number; rejected: number }
}

interface CareerHistRow {
  entry_type?: string | null
  club_name?: string | null
  location_country?: string | null
}

/** Fit + strength + completeness — composite is scaled so the higher
 *  signal always dominates the lower (completeness can never flip a
 *  fit/strength ordering, only break a tie). */
function scoreOwnerApplicant(
  a: OwnerApplicant,
  opp: OwnerOpportunity,
  euCountryIds: Set<number>,
  career: CareerHistRow[],
): { fit: number; strength: number; composite: number } {
  let fit = 0
  if (a.position === opp.position || a.secondary_position === opp.position) fit += 3
  if (opp.opportunity_type === 'player' && a.open_to_play) fit += 2
  else if (opp.opportunity_type === 'coach' && a.open_to_coach) fit += 2
  const hasEu = (a.nationality_country_id != null && euCountryIds.has(a.nationality_country_id))
    || (a.nationality2_country_id != null && euCountryIds.has(a.nationality2_country_id))
  if (opp.eu_passport_required && hasEu) fit += 3

  let strength = 0
  strength += Math.min(a.accepted_reference_count * 2, 6)
  if (career.some(c => c.entry_type === 'national_team')) strength += 3
  if (a.current_club) strength += 1
  if (a.career_entry_count >= 3) strength += 1
  if (a.highlight_video_url) strength += 1
  // Phase 6 (B14) — credit bio prose credentials capped at +4, so a
  // decorated bio can lift a thin profile out of "Needs more info" but
  // can't fake a strong score on its own.
  strength += Math.min(a.bio_credentials.length * 2, 4)

  const completeness = a.profile_completeness_pct ?? 0
  // fit dominates (× 1000), then strength (× 10), then completeness — so
  // completeness can break a tie but never flip a fit/strength ordering.
  const composite = fit * 1000 + strength * 10 + completeness / 100
  return { fit, strength, composite }
}

function fitLevelForScore(s: { fit: number; strength: number }): 'strong_match' | 'possible_match' | 'needs_more_info' {
  if (s.fit >= 5 && s.strength >= 3) return 'strong_match'
  if (s.fit >= 3) return 'possible_match'
  return 'needs_more_info'
}

/** Up to 4 bullets per applicant, priority-ordered. Every line is anchored
 *  to a specific data point so the owner can click through and verify. */
function buildRecommendationBullets(
  a: OwnerApplicant,
  opp: OwnerOpportunity,
  euCountryIds: Set<number>,
  career: CareerHistRow[],
): string[] {
  const out: string[] = []
  const push = (s: string) => { if (out.length < 4) out.push(s) }

  // 1. Triage acknowledgment first when not Unsorted — the owner needs to
  //    see we know what they've already labelled.
  if (a.triage_status === 'shortlisted') push('You marked this candidate Top pick')
  else if (a.triage_status === 'maybe') push('Worth a second look: you marked this Maybe')

  // 2. Position match against the opening. Player opps only — coach opps
  //    don't have a structured position (CASI's Coach opening has null
  //    position; comparing null === null would push the empty-middle
  //    "Plays  — matches your  opening" bullet flagged in CASI verification).
  if (opp.opportunity_type === 'player' && a.position) {
    if (a.position === opp.position) {
      push(`Plays ${formatPosition(a.position)}, matching your ${formatPosition(opp.position)} opening`)
    } else if (a.secondary_position === opp.position) {
      push(`Plays ${formatPosition(a.position)}, can also cover ${formatPosition(opp.position)}`)
    }
  }

  // 3. EU passport when the opening requires it.
  if (opp.eu_passport_required) {
    const hasEu = (a.nationality_country_id != null && euCountryIds.has(a.nationality_country_id))
      || (a.nationality2_country_id != null && euCountryIds.has(a.nationality2_country_id))
    if (hasEu) push('EU passport confirmed: your opening requires one')
  }

  // 4. Availability.
  if (opp.opportunity_type === 'player' && a.open_to_play) push('Open to play')
  else if (opp.opportunity_type === 'coach' && a.open_to_coach) push('Open to coach')

  // 5. National-team selection — strongest pedigree signal.
  const natTeam = career.find(c => c.entry_type === 'national_team' && c.club_name)
  if (natTeam?.club_name) push(`Selected for ${natTeam.club_name}`)

  // 5b. Bio credentials (Phase 6, B14) — World Cup / NCAA / Pan Am
  //     mentions buried in bio prose. Bumps Marcia-style decorated
  //     profiles out of "thin bullets" territory.
  for (const cred of a.bio_credentials) push(cred)

  // 6. Concrete club experience.
  const clubEntry = career.find(c => c.entry_type === 'club' && c.club_name)
  if (clubEntry?.club_name) {
    push(clubEntry.location_country
      ? `Played for ${clubEntry.club_name} in ${clubEntry.location_country}`
      : `Played for ${clubEntry.club_name}`)
  }

  // 7. Verified references.
  if (a.accepted_reference_count > 0) {
    const n = a.accepted_reference_count
    push(`${n} accepted reference${n === 1 ? '' : 's'}`)
  }

  // 8. Current club.
  if (a.current_club) push(`Current club: ${a.current_club}`)

  // 9. Highlight video.
  if (a.highlight_video_url) push('Has a highlight video on profile')

  return out.slice(0, 4)
}

/**
 * One neutral caveat bullet — calls out the most notable signal MISSING on
 * a recommended applicant, so the owner sees what the AI weighed against
 * and what it didn't. Only fires on strong/good matches (a "needs more
 * info" pill already implies gaps). At most one caveat per card.
 */
function buildRecommendationCaveats(
  a: OwnerApplicant,
  fitLevel: 'strong_match' | 'possible_match' | 'needs_more_info',
  career: CareerHistRow[],
  opp: OwnerOpportunity,
): string[] {
  // Production audit B6 — when a position-mismatched applicant surfaces
  // (e.g. a midfielder who applied to a Goalkeeper opening), name it
  // explicitly. This is the first caveat we emit because the owner
  // needs to know immediately why this card looks weak.
  if (opp.opportunity_type === 'player'
      && a.position
      && opp.position
      && a.position !== opp.position
      && a.secondary_position !== opp.position) {
    return [`Position mismatch: applied to your ${formatPosition(opp.position)} opening but plays ${formatPosition(a.position)}`]
  }
  if (fitLevel === 'needs_more_info') return []
  if (a.accepted_reference_count === 0) {
    return ['No accepted references on file yet']
  }
  if (!a.highlight_video_url) {
    return ['No highlight video on their profile']
  }
  if (!career.some(c => c.entry_type === 'national_team')) {
    return ['No national-team experience listed']
  }
  if (!a.current_club) {
    return ['No current club listed']
  }
  const pct = a.profile_completeness_pct ?? 100
  if (pct < 40) {
    // No percentage in front of a member (founder: no completeness numbers).
    return ['Profile is still thin overall']
  }
  return []
}

/** Honest orientation sentence — always includes the full triage breakdown
 *  (Not a fit included even though the ranker excludes them) so the owner
 *  sees what the AI looked at and what it ignored. */
function buildRecruitmentOrientation(opp: OwnerOpportunity): string {
  if (currentAiLanguage() === 'es') return buildRecruitmentOrientationEs(opp)
  const b = opp.triage_breakdown
  const total = b.pending + b.shortlisted + b.maybe + b.rejected
  const pool = b.pending + b.shortlisted + b.maybe
  const parts: string[] = []
  if (b.shortlisted > 0) parts.push(`${b.shortlisted} Top pick`)
  if (b.maybe > 0) parts.push(`${b.maybe} Maybe`)
  if (b.pending > 0) parts.push(`${b.pending} Unsorted`)
  if (b.rejected > 0) parts.push(`${b.rejected} Not a fit`)
  const breakdown = parts.join(', ')
  const headline = `For your ${opportunityLabel(opp)} opening, ${total} ${total === 1 ? 'person' : 'people'} applied: ${breakdown}.`
  if (pool === 0) {
    if (b.rejected > 0) {
      return `${headline} All have been marked Not a fit; I won't override that. Want me to look outside your pipeline?`
    }
    return headline
  }
  return `${headline} I'm recommending from the ${pool} you haven't ruled out.`
}

// Spanish orientation (Stage 3). Triage words as the client's Applicants
// screen (es/recruiting.json): En preselección, Tal vez, Por revisar, No encaja.
/** The opening in Spanish running text ("volante", "entrenador/a principal"); never the English position. */
function opportunityLabelEs(opp: { position: string | null; opportunity_type: string; title?: string | null; any_position?: boolean }): string {
  if (opp.any_position && opp.title) return openingNameFromTitle(opp.title)
  const fromPosition = opp.position ? positionLabel(opp.position, 'es') : null
  const label = fromPosition ?? positionSingularEs(opp.position) ?? positionSingularEs(opp.opportunity_type)
    ?? (opp.opportunity_type === 'coach' ? 'entrenador/a' : 'jugador/a')
  return label.charAt(0).toLowerCase() + label.slice(1)
}

function buildRecruitmentOrientationEs(opp: OwnerOpportunity): string {
  const b = opp.triage_breakdown
  const total = b.pending + b.shortlisted + b.maybe + b.rejected
  const pool = b.pending + b.shortlisted + b.maybe
  const parts: string[] = []
  if (b.shortlisted > 0) parts.push(`${b.shortlisted} En preselección`)
  if (b.maybe > 0) parts.push(`${b.maybe} Tal vez`)
  if (b.pending > 0) parts.push(`${b.pending} Por revisar`)
  if (b.rejected > 0) parts.push(`${b.rejected} No encaja`)
  const label = opportunityLabelEs(opp)
  const headline = `Para tu oportunidad de ${label}, ${total === 1 ? 'tienes 1 postulación' : `tienes ${total} postulaciones`}: ${parts.join(', ')}.`
  if (pool === 0) {
    if (b.rejected > 0) return `${headline} ${total === 1 ? 'Está marcada' : 'Todas están marcadas'} como "No encaja"; no voy a cambiar eso. ¿Busco fuera de tus postulaciones?`
    return headline
  }
  return `${headline} Te recomiendo entre ${pool === 1 ? 'la única postulación que sigue' : `las ${pool} que siguen`} en evaluación.`
}

/** "I couldn't find any clubs…" for the world-club directory, in the reader's language. */
function noClubsMessage(locationLabel: string | null | undefined): string {
  if (currentAiLanguage() === 'es') return `No encontré clubes que coincidan en el directorio de Hockia${locationLabel ? ` para ${spanishPlaceName(locationLabel)}` : ''}.`
  return `I couldn't find any clubs matching that in HOCKIA's directory${locationLabel ? ` for ${locationLabel}` : ''}.`
}

/**
 * Try to find the opening the user is asking about from the query text —
 * e.g. "best applicants for the coach opening" should target the coach
 * opening even when the goalkeeper opening would otherwise rank first by
 * best-applicant score. Substring match against each opening's position
 * label paired with a context word ("opening", "applicants", "role").
 */
function findOpeningByQueryPosition(
  query: string,
  opps: OwnerOpportunity[],
): OwnerOpportunity | null {
  const lq = (query || '').toLowerCase()
  // 1. Specific position label first ("head coach opening" beats a plain
  //    "coach opening" if both could match). Skip rows with null position —
  //    Sentry SUPABASE-EDGE-FUNCTIONS-A: every owner query was crashing
  //    here when an opportunity had a null position column (kept happening
  //    even though no rows with status='open' had null at query time —
  //    likely transient or test-seed state). Defensive null guard so the
  //    handler degrades to "no targeted opening" instead of throwing.
  for (const opp of opps) {
    if (!opp.position) continue
    const positionLabel = opp.position.toLowerCase().replace(/_/g, ' ')
    if (lq.includes(`${positionLabel} opening`)
        || lq.includes(`${positionLabel} applicants`)
        || lq.includes(`${positionLabel} role`)
        || lq.includes(`for the ${positionLabel}`)
        || lq.includes(`for my ${positionLabel}`)) {
      return opp
    }
  }
  // 2. Generic opportunity_type fallback — "coach opening" routes to the
  //    first coach-type opp even when its specific position is head_coach
  //    or assistant_coach. ("Player opening" similarly catches any
  //    player-type opp.)
  for (const opp of opps) {
    if (!opp.opportunity_type) continue
    const t = opp.opportunity_type.toLowerCase()
    if (lq.includes(`${t} opening`)
        || lq.includes(`${t} applicants`)
        || lq.includes(`${t} role`)
        || lq.includes(`for the ${t}`)
        || lq.includes(`for my ${t}`)) {
      return opp
    }
  }
  return null
}

/** Extracts the most likely person-name fragment from a "tell me more about X" /
 *  "cuéntame sobre X" follow-up. Returns null when no name-shaped tail follows
 *  the trigger phrase. (B2)
 *  - Capture group requires at least one non-whitespace char so empty tails
 *    can't pass.
 *  - 500-char query cap blocks pathological backtracking.
 *  - Trailing Unicode punctuation stripped via \p{P} so "María—" or "José."
 *    yield clean names. */
function extractApplicantNameFromQuery(query: string): string | null {
  if (!query || query.length > 500) return null
  const m = query.match(/\b(?:tell me|more|details|cu[eé]ntame|cuentame)\s+(?:more\s+|much more\s+|m[aá]s\s+(?:m[aá]s\s+|informaci[oó]n\s+)?)?(?:about|on|regarding|sobre|de|acerca de)\s+(\S[^\n]{0,58})/i)
  if (!m) return null
  const tail = m[1].trim().replace(/[\s\p{P}]+$/u, '')
  if (tail.length < 2 || tail.length > 60) return null
  return tail
}

/** Returns the applicants whose full_name best matches `name`. Match modes,
 *  in order: exact (case-insensitive), full-name contains, single-token
 *  starts-with. Returns [] when no candidate is plausible enough — caller
 *  falls back to the normal recommendation flow. (B2) */
function findApplicantsByName(pool: OwnerApplicant[], name: string): OwnerApplicant[] {
  const n = name.toLowerCase()
  const exact = pool.filter(a => (a.full_name ?? '').toLowerCase() === n)
  if (exact.length) return exact
  const contains = pool.filter(a => (a.full_name ?? '').toLowerCase().includes(n))
  if (contains.length) return contains
  // Single-token starts-with on first or last name.
  if (!n.includes(' ')) {
    const starts = pool.filter(a => {
      const parts = (a.full_name ?? '').toLowerCase().split(/\s+/)
      return parts.some(p => p.startsWith(n))
    })
    if (starts.length) return starts
  }
  return []
}

/** Negative-intent triggers ("who applied but doesn't match", "weak
 *  applicants"). When this fires, the owner handler flips its selection
 *  from strongest-first to mismatched/thin-first. (B7) */
function isNegativeApplicantIntent(query: string): boolean {
  return /\bwho applied (but|and) (do(es)?n'?t|doesn't|don'?t) (match|fit)/i.test(query)
    || /\b(who|which) (applicants? )?(do(es)?n'?t|don'?t) (match|fit)/i.test(query)
    || /\b(weak|poor|mismatched|bad fit) applicants?\b/i.test(query)
    || /\bwho (should|shouldn'?t) i (not |skip|ignore|pass)/i.test(query)
    // Spanish — kept in sync with OWN_APPLICANTS router. "no" mandatory so
    // "quién encaja" stays positive; "que" optional between aplicantes and
    // the verb so all real Spanish phrasings catch (see router comments).
    || /\b(qui[eé]n|qui[eé]nes) no (coincide|encaja|sirve)/i.test(query)
    || /\b(qu[eé]|cu[aá]les?) aplicantes? (no |son )(coinciden|encajan|sirven|d[eé]biles|mal[oa]s)/i.test(query)
    || /\baplicantes? (d[eé]biles|(que )?no (coinciden|encajan|sirven)|mal[oa]s)/i.test(query)
}

/** Per-role navigation target for the "Review applicant" CTA. */
function applicantPublicProfilePath(role: string, id: string): string {
  if (role === 'coach') return `/coaches/id/${id}?ref=ai-recommendation`
  if (role === 'umpire') return `/umpires/id/${id}?ref=ai-recommendation`
  if (role === 'club') return `/clubs/id/${id}?ref=ai-recommendation`
  if (role === 'brand') return `/marketplace`
  return `/players/id/${id}?ref=ai-recommendation`
}

/**
 * Phase 5 — recommends top applicants from the owner's own pipeline.
 * Fires only for clubs and coaches that own at least one open opportunity.
 * Edge cases (no opps, no applicants, all rejected, thin data) each get
 * their own honest message rather than a one-size-fits-all fallback.
 */
/**
 * Members on Hockia who fit the opening (role, gender, position, plus any
 * criteria asked for) and have NOT applied. Applicants are not always the
 * best a club can find (founder, 2026-11-30): Hockia AI says how many more
 * there are and offers to show them. Hidden profiles and test accounts are
 * never counted. Best effort: 0 on any failure, so the answer still lands.
 */
async function countOutsideMatches(
  // deno-lint-ignore no-explicit-any
  adminClient: any,
  p: { opp: OwnerOpportunity; criteria: ApplicantCriteria; excludeIds: string[]; euCountryIds: Set<number> },
): Promise<number> {
  try {
    const { opp, criteria, excludeIds, euCountryIds } = p
    let ntIds: string[] | null = null
    if (criteria.international) {
      const { data } = await adminClient.from('career_history').select('user_id').eq('entry_type', 'national_team')
      ntIds = [...new Set(((data ?? []) as Array<{ user_id: string }>).map((r) => r.user_id))]
      if (ntIds.length === 0) return 0
    }
    const coach = opp.opportunity_type === 'coach'
    let q = adminClient.from('profiles').select('id', { count: 'exact', head: true })
      .eq('role', coach ? 'coach' : 'player')
      .eq(coach ? 'open_to_coach' : 'open_to_play', true)
      .not('is_blocked', 'is', true)
      .is('frozen_minor_at', null)
      .not('is_test_account', 'is', true)
    if (opp.gender === 'Men' || opp.gender === 'Women') q = q.eq('gender', opp.gender)
    if (!coach && opp.position) q = q.or(`position.eq.${opp.position},secondary_position.eq.${opp.position}`)
    if (ntIds) q = q.in('id', ntIds)
    if (criteria.eu && euCountryIds.size) {
      const ids = [...euCountryIds].join(',')
      q = q.or(`nationality_country_id.in.(${ids}),nationality2_country_id.in.(${ids})`)
    }
    if (excludeIds.length) q = q.not('id', 'in', `(${excludeIds.join(',')})`)
    const { count } = await q
    return typeof count === 'number' ? count : 0
  } catch {
    return 0
  }
}

/** Spanish agreement for the "members who haven't applied" lines. */
function esDisponibles(n: number): string { return n === 1 ? 'disponible' : 'disponibles' }
function esPostularon(n: number): string { return n === 1 ? 'se postuló' : 'se postularon' }

/** "players" / "coaches" (EN) or "jugadores" / "entrenadores" (ES) for an opening. */
function outsideNoun(opp: OwnerOpportunity, n: number, es: boolean): string {
  if (opp.opportunity_type === 'coach') return es ? (n === 1 ? 'entrenador' : 'entrenadores') : (n === 1 ? 'coach' : 'coaches')
  return es ? (n === 1 ? 'jugador' : 'jugadores') : (n === 1 ? 'player' : 'players')
}

async function handleOwnApplicantsIntent(params: {
  // deno-lint-ignore no-explicit-any
  adminClient: any
  userId: string
  query: string
  userContext: UserContext | undefined
  llmProvider: string
  startTime: number
  correlationId: string
  headers: Record<string, string>
  /** The opening whose applicants screen the chat was opened from (applicants_context). */
  scopeOpportunityId?: string | null
}): Promise<Response> {
  const { adminClient, userId, query, userContext, llmProvider, startTime, correlationId, headers } = params
  const scopeOpportunityId = params.scopeOpportunityId ?? null

  const respond = (envelope: Record<string, unknown>) => {
    fireAndForget(logDiscoveryEvent(adminClient, {
      user_id: userId,
      role: userContext?.role ?? null,
      query_text: query,
      intent: 'search',
      parsed_filters: { _meta: { kind: 'recommendation', handler: 'own_applicants', scoped_opportunity: scopeOpportunityId !== null, criteria: applicantCriteria(query) } } as any,
      result_count: ((envelope.recommendations as unknown[]) ?? []).length,
      has_qualitative: false,
      llm_provider: llmProvider,
      response_time_ms: Date.now() - startTime,
      error_message: null,
      prompt_tokens: 0, completion_tokens: 0, cached_tokens: 0,
      prompt_version: PROMPT_VERSION,
      fallback_used: false, retry_count: 0,
    }))
    return new Response(JSON.stringify({
      success: true,
      data: [],
      total: 0,
      has_more: false,
      parsed_filters: null,
      summary: null,
      applied: null,
      ...envelope,
    }), { status: 200, headers: { ...headers, 'Content-Type': 'application/json' } })
  }

  try {
    // 1. Owner's open opportunities.
    const { data: oppRows } = await adminClient
      .from('opportunities')
      .select('id, title, position, opportunity_type, gender, eu_passport_required')
      .eq('club_id', userId)
      .eq('status', 'open')
      .order('created_at', { ascending: false })

    if (!oppRows || oppRows.length === 0) {
      return respond({
        kind: 'recommendation' as ResponseKind,
        ai_message: "You don't have any open opportunities yet. Post one and applicants will start coming in.",
        recommendations: [],
        suggested_actions: [
          { label: 'Post an opportunity', intent: { type: 'free_text', query: 'how do I post an opportunity' } },
        ] as SuggestedAction[],
      })
    }

    const oppIds = oppRows.map((o: any) => o.id)

    // 2. Applications + applicant profile data (one batched join).
    const { data: appRows } = await adminClient
      .from('opportunity_applications')
      .select(`
        id, opportunity_id, applicant_id, status, applied_at,
        applicant:profiles!opportunity_applications_applicant_id_fkey(
          id, full_name, role, avatar_url, position, secondary_position,
          open_to_play, open_to_coach, accepted_reference_count,
          career_entry_count, profile_completeness_pct, highlight_video_url,
          current_club, nationality_country_id, nationality2_country_id, bio
        )
      `)
      .in('opportunity_id', oppIds)

    // 3. EU country IDs for the EU-passport bullet/score.
    const { data: euCountries } = await adminClient
      .from('countries').select('id').in('code', EU_PASSPORT_CODES_OWN)
    const euCountryIds = new Set<number>((euCountries ?? []).map((c: any) => c.id))

    // 4. career_history for every applicant — bullets need it.
    const applicantIds = Array.from(new Set(
      ((appRows ?? []) as any[]).map(r => r.applicant_id).filter(Boolean)
    ))
    const careerByUser = new Map<string, CareerHistRow[]>()
    if (applicantIds.length > 0) {
      const { data: careerRows } = await adminClient
        .from('career_history')
        .select('user_id, entry_type, club_name, location_country')
        .in('user_id', applicantIds)
      for (const row of (careerRows ?? []) as Array<CareerHistRow & { user_id: string }>) {
        const arr = careerByUser.get(row.user_id) ?? []
        arr.push(row)
        careerByUser.set(row.user_id, arr)
      }
    }

    // 5. Group applications by opportunity with triage breakdown.
    const oppMap = new Map<string, OwnerOpportunity>()
    for (const o of oppRows as any[]) {
      const anyPosition = ANY_POSITION_TITLE.test(o.title ?? '')
      oppMap.set(o.id, {
        opportunity_id: o.id,
        title: o.title ?? formatPosition(o.position),
        position: anyPosition ? '' : o.position,
        any_position: anyPosition,
        opportunity_type: o.opportunity_type,
        gender: o.gender ?? null,
        eu_passport_required: !!o.eu_passport_required,
        applicants: [],
        triage_breakdown: { pending: 0, shortlisted: 0, maybe: 0, rejected: 0 },
      })
    }
    // Everyone who ever applied, per opening: "haven't applied" counts must
    // leave them all out, closed applications included.
    const everAppliedByOpp = new Map<string, Set<string>>()
    for (const a of (appRows ?? []) as any[]) {
      const opp = oppMap.get(a.opportunity_id)
      if (!opp) continue
      const ap = a.applicant
      if (!ap?.id) continue
      const ever = everAppliedByOpp.get(opp.opportunity_id) ?? new Set<string>()
      ever.add(ap.id)
      everAppliedByOpp.set(opp.opportunity_id, ever)
      // Only applications the club can still decide on (same set as the
      // app's isDecidableApplicationStatus). no_response, withdrawn, accepted
      // and the signing statuses are past review: never recommended or
      // counted as waiting (2026-11-30; most prod applications are no_response).
      if (!['pending', 'shortlisted', 'maybe', 'rejected'].includes(a.status ?? 'pending')) continue
      const status = (a.status ?? 'pending') as 'pending' | 'shortlisted' | 'maybe' | 'rejected'
      opp.triage_breakdown[status] = (opp.triage_breakdown[status] ?? 0) + 1
      const bioText = (ap.bio as string | null | undefined) ?? null
      opp.applicants.push({
        applicant_id: ap.id,
        full_name: ap.full_name ?? null,
        role: ap.role,
        avatar_url: ap.avatar_url ?? null,
        position: ap.position ?? null,
        secondary_position: ap.secondary_position ?? null,
        open_to_play: !!ap.open_to_play,
        open_to_coach: !!ap.open_to_coach,
        accepted_reference_count: ap.accepted_reference_count ?? 0,
        career_entry_count: ap.career_entry_count ?? 0,
        profile_completeness_pct: ap.profile_completeness_pct ?? null,
        highlight_video_url: ap.highlight_video_url ?? null,
        current_club: ap.current_club ?? null,
        nationality_country_id: ap.nationality_country_id ?? null,
        nationality2_country_id: ap.nationality2_country_id ?? null,
        triage_status: status,
        applied_at: a.applied_at,
        bio: bioText,
        bio_credentials: detectBioCredentials(bioText),
      })
    }

    const allOpps = Array.from(oppMap.values())
    const totalApplicantsAcrossAll = allOpps.reduce((s, o) => s + o.applicants.length, 0)

    // Edge: no one has applied to anything yet.
    if (totalApplicantsAcrossAll === 0) {
      const first = (scopeOpportunityId && allOpps.find(o => o.opportunity_id === scopeOpportunityId)) || allOpps[0]
      const noun = formatPosition(first.position).toLowerCase() || (first.opportunity_type === 'coach' ? 'coach' : 'player')
      // Applied once, but every application is closed (no reply in time,
      // withdrawn, signed): that is not "no one has applied".
      const everApplied = everAppliedByOpp.get(first.opportunity_id)?.size ?? 0
      return respond({
        kind: 'recommendation' as ResponseKind,
        ai_message: currentAiLanguage() === 'es'
          ? (everApplied > 0
            ? `No tienes postulaciones por revisar en tu oportunidad de ${opportunityLabelEs(first)}: las ${everApplied} que llegaron ya están cerradas. ¿Te sugiero ${positionPluralEs(noun) ?? 'perfiles'} con buen nivel para invitar?`
            : `Todavía nadie se postuló a tu oportunidad de ${opportunityLabelEs(first)}. ¿Te sugiero ${positionPluralEs(noun) ?? 'perfiles'} con buen nivel para invitar?`)
          : (everApplied > 0
            ? `You have no applications left to review on your ${opportunityLabel(first)} opening: all ${everApplied} that came in are closed. Want me to suggest strong ${noun}s you could invite?`
            : `No one has applied to your ${opportunityLabel(first)} opening yet. Want me to suggest strong ${noun}s you could invite?`),
        recommendations: [],
        suggested_actions: [
          { label: `Find ${noun}s to invite`, intent: { type: 'free_text', query: `find me ${noun}s` } },
        ] as SuggestedAction[],
      })
    }

    // 6. Per-opening ranking. Pool = pending + shortlisted + maybe.
    const oppRanked = allOpps.map(opp => {
      const pool = opp.applicants.filter(a => a.triage_status !== 'rejected')
      const scored = pool.map(a => {
        const career = careerByUser.get(a.applicant_id) ?? []
        const score = scoreOwnerApplicant(a, opp, euCountryIds, career)
        const bullets = buildRecommendationBullets(a, opp, euCountryIds, career)
        return { applicant: a, score, bullets, fit_level: fitLevelForScore(score) }
      }).sort((x, y) => y.score.composite - x.score.composite)
      return { opp, scored, bestScore: scored[0]?.score.composite ?? 0, pool }
    })

    // Sort openings by BEST APPLICANT QUALITY first (not pending volume — an
    // opening with 20 weak applicants must not outrank one with 3 strong
    // ones). Tiebreaks: pending volume, then longest-waiting pending date.
    oppRanked.sort((a, b) => {
      if (b.bestScore !== a.bestScore) return b.bestScore - a.bestScore
      const aPend = a.opp.triage_breakdown.pending
      const bPend = b.opp.triage_breakdown.pending
      if (bPend !== aPend) return bPend - aPend
      const aOld = a.opp.applicants.filter(x => x.triage_status === 'pending')
        .reduce((min, x) => Math.min(min, new Date(x.applied_at).getTime()), Infinity)
      const bOld = b.opp.applicants.filter(x => x.triage_status === 'pending')
        .reduce((min, x) => Math.min(min, new Date(x.applied_at).getTime()), Infinity)
      return aOld - bOld
    })

    // Allow the user to disambiguate explicitly — if the query mentions a
    // specific opening's position ("best applicants for the coach
    // opening"), that wins over the best-applicant ranking. Otherwise the
    // highest-best-applicant opening is primary.
    let primary = oppRanked[0]
    const targeted = findOpeningByQueryPosition(query, allOpps)
    if (targeted) {
      const idx = oppRanked.findIndex(r => r.opp.opportunity_id === targeted.opportunity_id)
      if (idx >= 0) primary = oppRanked[idx]
    } else if (oppRanked.length > 1
        && /\b(other|second|next)\s+(opening|one|role)\b/i.test(query)) {
      // Production audit B1 — natural-language follow-up ("show me the
      // other opening") that didn't click a chip. With 2+ openings,
      // "other / second / next opening" routes to the second-best opp.
      primary = oppRanked[1]
    }
    // Opened from an opening's applicants screen: that opening is the
    // subject unless the question named another one.
    if (scopeOpportunityId && !targeted) {
      const idx = oppRanked.findIndex(r => r.opp.opportunity_id === scopeOpportunityId)
      if (idx >= 0) primary = oppRanked[idx]
    }

    // Edge: primary opening's pool is empty (everyone marked Not a fit).
    // The orientation already explains the situation; no cards.
    if (primary.pool.length === 0) {
      // Nobody left to review: the useful answer is who else fits, with the
      // criteria the club asked about (2026-11-30).
      const es = currentAiLanguage() === 'es'
      const emptyCriteria = applicantCriteria(query)
      const outside = await countOutsideMatches(adminClient, {
        opp: primary.opp, criteria: emptyCriteria,
        excludeIds: [...(everAppliedByOpp.get(primary.opp.opportunity_id) ?? new Set<string>())], euCountryIds,
      })
      const what = emptyCriteria.international && emptyCriteria.eu
        ? (es ? 'experiencia internacional y pasaporte de la UE' : 'international experience and an EU passport')
        : emptyCriteria.international
          ? (es ? 'experiencia internacional' : 'international experience')
          : emptyCriteria.eu ? (es ? 'pasaporte de la UE' : 'an EU passport') : null
      const outsideLine = outside > 0
        ? (what
          ? (es
            ? ` En Hockia hay ${outside} ${outsideNoun(primary.opp, outside, true)} ${esDisponibles(outside)} con ${what} que no ${esPostularon(outside)}.`
            : ` ${outside} available ${outsideNoun(primary.opp, outside, false)} on Hockia ${outside === 1 ? 'lists' : 'list'} ${what} and ${outside === 1 ? "hasn't" : "haven't"} applied.`)
          : (es
            ? ` En Hockia hay ${outside} ${outsideNoun(primary.opp, outside, true)} ${esDisponibles(outside)} que ${outside === 1 ? 'encaja' : 'encajan'} con esta oportunidad y no ${esPostularon(outside)}.`
            : ` ${outside} available ${outsideNoun(primary.opp, outside, false)} on Hockia ${outside === 1 ? 'fits' : 'fit'} this opening and ${outside === 1 ? "hasn't" : "haven't"} applied.`))
        : ''
      return respond({
        kind: 'recommendation' as ResponseKind,
        // With a number to offer, the open question becomes the answer.
        ai_message: (outside > 0
          ? buildRecruitmentOrientation(primary.opp).replace(' Want me to look outside your pipeline?', '').replace(' ¿Busco fuera de tus postulaciones?', '')
          : buildRecruitmentOrientation(primary.opp)) + outsideLine,
        recommendations: [],
        suggested_actions: [{
          label: es ? 'Ver a quién invitar' : 'Find who to invite',
          intent: {
            type: 'free_text',
            query: outsideSearchQuery({
              criteria: emptyCriteria,
              opportunityType: primary.opp.opportunity_type,
              gender: primary.opp.gender,
              positionLabel: primary.opp.position ? formatPosition(primary.opp.position) : null,
            }),
          },
        }] as SuggestedAction[],
      })
    }

    // Phase 6 (B2) — conversational "tell me more about <name>" follow-up.
    // Look the name up across every opening's pool (the user may be asking
    // about someone outside the current primary). If we find a single
    // match, render that one applicant's card. If 2-3 plausible matches,
    // render all of them so the user can disambiguate. Unmatched names
    // fall through to the normal ranked-recommendations flow below.
    const nameFromQuery = extractApplicantNameFromQuery(query)
    if (nameFromQuery) {
      const allPool: { applicant: OwnerApplicant; opp: OwnerOpportunity }[] = []
      for (const r of oppRanked) {
        for (const a of r.pool) allPool.push({ applicant: a, opp: r.opp })
      }
      const matched = findApplicantsByName(allPool.map(x => x.applicant), nameFromQuery)
      if (matched.length > 0 && matched.length <= 3) {
        const matchedCards = matched
          .map(applicant => {
            const poolEntry = allPool.find(x => x.applicant.applicant_id === applicant.applicant_id)
            if (!poolEntry) return null
            const oppForApp = poolEntry.opp
            const career = careerByUser.get(applicant.applicant_id) ?? []
            const score = scoreOwnerApplicant(applicant, oppForApp, euCountryIds, career)
            const fit_level = fitLevelForScore(score)
            return {
              applicant_id: applicant.applicant_id,
              applicant_name: applicant.full_name,
              applicant_role: applicant.role,
              applicant_avatar_url: applicant.avatar_url,
              opening_id: oppForApp.opportunity_id,
              opening_title: oppForApp.title,
              opening_position: oppForApp.position,
              triage: applicant.triage_status,
              triage_label: TRIAGE_LABEL[applicant.triage_status] ?? applicant.triage_status,
              fit_level,
              bullets: buildRecommendationBullets(applicant, oppForApp, euCountryIds, career),
              caveats: buildRecommendationCaveats(applicant, fit_level, career, oppForApp),
              navigate_to: applicantPublicProfilePath(applicant.role, applicant.applicant_id),
            }
          })
          .filter((c): c is NonNullable<typeof c> => c !== null)
        if (matchedCards.length > 0) {
          const headline = matchedCards.length === 1
            ? `Here's what I have on ${matchedCards[0].applicant_name ?? nameFromQuery} for your ${opportunityLabel(allOpps.find(o => o.opportunity_id === matchedCards[0].opening_id) ?? { position: matchedCards[0].opening_position, opportunity_type: 'player' })} opening.`
            : `I found ${matchedCards.length} applicants matching "${nameFromQuery}". Open any to see the full profile.`
          return respond({
            kind: 'recommendation' as ResponseKind,
            ai_message: headline,
            recommendations: matchedCards,
            suggested_actions: [
              { label: 'Back to top applicants', intent: { type: 'free_text', query: 'show my best applicants' } },
            ] as SuggestedAction[],
          })
        }
      }
      // No plausible match — keep going; the normal flow will hand back the
      // ranked recommendations and the user can rephrase.
    }

    // Criteria questions ("which of my applicants have played international
    // hockey?", "…hold an EU passport?"): answer with the applicants that
    // meet them, and say so plainly when none do. Before 2026-11-30 the
    // handler ranked everyone by fit and ignored the criterion.
    const criteria = applicantCriteria(query)
    if (hasApplicantCriteria(criteria)) {
      const scopeOpps = (scopeOpportunityId || targeted) ? [primary] : oppRanked
      const meets = (a: OwnerApplicant): boolean => {
        const career = careerByUser.get(a.applicant_id) ?? []
        if (criteria.international && !career.some(c => c.entry_type === 'national_team')) return false
        if (criteria.eu) {
          const ids = [a.nationality_country_id, a.nationality2_country_id].filter((x): x is number => typeof x === 'number')
          if (!ids.some(id => euCountryIds.has(id))) return false
        }
        return true
      }
      const poolSize = scopeOpps.reduce((n, r) => n + r.pool.length, 0)
      const matches = scopeOpps.flatMap(r => r.scored.filter(s => meets(s.applicant)).map(s => ({ s, opp: r.opp })))
      const es = currentAiLanguage() === 'es'
      const what = criteria.international && criteria.eu
        ? (es ? 'experiencia internacional y pasaporte de la UE' : 'international experience and an EU passport')
        : criteria.international
          ? (es ? 'experiencia internacional' : 'international experience')
          : (es ? 'pasaporte de la UE' : 'an EU passport')
      const where = scopeOpps.length === 1
        ? (es ? ` de tu oportunidad de ${opportunityLabelEs(scopeOpps[0].opp)}` : ` for your ${opportunityLabel(scopeOpps[0].opp)} opening`)
        : ''
      // Beyond the applicants: who else on Hockia fits the opening and the
      // criteria but has not applied (counted against the scoped opening).
      const subject = scopeOpps.length === 1 ? scopeOpps[0].opp : primary.opp
      const appliedIds = [...(everAppliedByOpp.get(subject.opportunity_id) ?? new Set<string>())]
      const outside = await countOutsideMatches(adminClient, { opp: subject, criteria, excludeIds: appliedIds, euCountryIds })
      const outsideQuery = outsideSearchQuery({
        criteria,
        opportunityType: subject.opportunity_type,
        gender: subject.gender,
        positionLabel: subject.position ? formatPosition(subject.position) : null,
      })
      const searchAll: SuggestedAction = outside > 0
        ? { label: es ? 'Verlos en Hockia' : 'See them on Hockia', intent: { type: 'free_text', query: outsideQuery } }
        : { label: es ? 'Buscar en todo Hockia' : 'Search all of Hockia', intent: { type: 'free_text', query: allOfHockiaQuery(query) } }
      const outsideNoneLine = outside > 0
        ? (es
          ? ` En Hockia hay ${outside} ${outsideNoun(subject, outside, true)} ${esDisponibles(outside)} que sí, y todavía no ${esPostularon(outside)}.`
          : ` ${outside} available ${outsideNoun(subject, outside, false)} on Hockia ${outside === 1 ? 'does' : 'do'}, and ${outside === 1 ? "hasn't" : "haven't"} applied yet.`)
        : ''
      const outsideMoreLine = outside > 0
        ? (es
          ? ` Además, ${outside} ${outsideNoun(subject, outside, true)} ${esDisponibles(outside)} en Hockia que no ${esPostularon(outside)} también ${outside === 1 ? 'lo tiene' : 'lo tienen'}.`
          : ` Beyond your applicants, ${outside} more available ${outsideNoun(subject, outside, false)} on Hockia ${outside === 1 ? 'lists' : 'list'} it too.`)
        : ''
      if (matches.length === 0) {
        return respond({
          kind: 'recommendation' as ResponseKind,
          ai_message: (es
            ? (poolSize === 1
              ? `Tu único postulante${where} no tiene ${what} en su perfil.`
              : `Ninguno de tus ${poolSize} postulantes${where} tiene ${what} en su perfil.`)
            : (poolSize === 1
              ? `Your only applicant${where} doesn't list ${what} on their profile.`
              : `None of your ${poolSize} applicants${where} list ${what} on their profile.`)) + outsideNoneLine,
          recommendations: [],
          suggested_actions: [searchAll],
        })
      }
      const cards = matches.slice(0, 10).map(({ s, opp }) => {
        const career = careerByUser.get(s.applicant.applicant_id) ?? []
        return {
          applicant_id: s.applicant.applicant_id,
          applicant_name: s.applicant.full_name,
          applicant_role: s.applicant.role,
          applicant_avatar_url: s.applicant.avatar_url,
          opening_id: opp.opportunity_id,
          opening_title: opp.title,
          opening_position: opp.position,
          triage: s.applicant.triage_status,
          triage_label: TRIAGE_LABEL[s.applicant.triage_status] ?? s.applicant.triage_status,
          fit_level: s.fit_level,
          bullets: s.bullets,
          caveats: buildRecommendationCaveats(s.applicant, s.fit_level, career, opp),
          navigate_to: applicantPublicProfilePath(s.applicant.role, s.applicant.applicant_id),
        }
      })
      const more = matches.length > cards.length
        ? (es ? ` Te muestro los primeros ${cards.length}.` : ` Showing the first ${cards.length}.`)
        : ''
      return respond({
        kind: 'recommendation' as ResponseKind,
        ai_message: (es
          ? (poolSize === 1
            ? `Tu único postulante${where} tiene ${what} en su perfil.`
            : `${matches.length} de tus ${poolSize} postulantes${where} ${matches.length === 1 ? 'tiene' : 'tienen'} ${what} en su perfil.${more}`)
          : (poolSize === 1
            ? `Your only applicant${where} lists ${what} on their profile.`
            : `${matches.length} of your ${poolSize} applicants${where} ${matches.length === 1 ? 'lists' : 'list'} ${what} on their profile.${more}`)) + outsideMoreLine,
        recommendations: cards,
        suggested_actions: [searchAll],
      })
    }

    // Phase 6 (B7) — negative-intent ("who applied but doesn't match",
    // "weak applicants"). Flip selection inside primary.pool to the
    // mismatched / thin candidates: position mismatch first, then
    // strength = 0 / "needs_more_info" tier. Caveats already explain the
    // mismatch, so the existing card render is enough.
    const negativeIntent = isNegativeApplicantIntent(query)

    // 7. Cards from the primary opening. Default cap is 2 ("show me the
    //    best"); lifted to 10 when the user explicitly asks for all/every/
    //    rank-all (production audit B3 — bare cap of 2 hid the long tail).
    const wantAll = /\b(all|every|each)\s+(my\s+)?(applicants?|candidates?|aplicantes|candidatos)\b/i.test(query)
      || /\brank\b/i.test(query)
      || /\b(show|surface) (me )?(all|every|the rest)\b/i.test(query)
      || /\bm[aá]s (aplicantes|candidatos|opciones)\b/i.test(query)
    const cap = wantAll ? 10 : 2

    // Negative-intent re-sort: mismatched-position first (highest "wrong"
    // signal), then weakest fit/strength. Default path stays composite-desc.
    const sortedScored = negativeIntent
      ? [...primary.scored].sort((x, y) => {
          const xMismatch = x.applicant.position !== primary.opp.position
            && x.applicant.secondary_position !== primary.opp.position ? 1 : 0
          const yMismatch = y.applicant.position !== primary.opp.position
            && y.applicant.secondary_position !== primary.opp.position ? 1 : 0
          if (xMismatch !== yMismatch) return yMismatch - xMismatch
          return x.score.composite - y.score.composite
        })
      : primary.scored

    const recommendations = sortedScored.slice(0, cap).map(s => {
      const career = careerByUser.get(s.applicant.applicant_id) ?? []
      return {
        applicant_id: s.applicant.applicant_id,
        applicant_name: s.applicant.full_name,
        applicant_role: s.applicant.role,
        applicant_avatar_url: s.applicant.avatar_url,
        opening_id: primary.opp.opportunity_id,
        opening_title: primary.opp.title,
        opening_position: primary.opp.position,
        triage: s.applicant.triage_status,
        triage_label: TRIAGE_LABEL[s.applicant.triage_status] ?? s.applicant.triage_status,
        fit_level: s.fit_level,
        bullets: s.bullets,
        caveats: buildRecommendationCaveats(s.applicant, s.fit_level, career, primary.opp),
        navigate_to: applicantPublicProfilePath(s.applicant.role, s.applicant.applicant_id),
      }
    })

    // 8. Secondary openings — any opening that's NOT the primary AND has at
    //    least one non-rejected applicant. The nudge text describes them in
    //    aggregate; the chips below wire it to actual handler runs so a
    //    "yes" reply has something to hook into (production audit: the
    //    nudge used to be a "dead promise" the AI couldn't fulfil).
    const secondaryOpps = oppRanked
      .filter(o => o.opp.opportunity_id !== primary.opp.opportunity_id && o.pool.length > 0)
    let secondary_note: string | null = null
    if (secondaryOpps.length === 1) {
      const o = secondaryOpps[0].opp
      const n = secondaryOpps[0].pool.length
      secondary_note = currentAiLanguage() === 'es'
        ? `También ${n === 1 ? 'tienes 1 postulación' : `tienes ${n} postulaciones`} en tu oportunidad de ${opportunityLabelEs(o)}. ¿${n === 1 ? 'Te la muestro' : 'Te las muestro'} a continuación?`
        : `You also have ${n} ${n === 1 ? 'applicant' : 'applicants'} on your ${opportunityLabel(o)} opening. Want me to surface those next?`
    } else if (secondaryOpps.length > 1) {
      const totalSec = secondaryOpps.reduce((s, o) => s + o.pool.length, 0)
      secondary_note = currentAiLanguage() === 'es'
        ? `También tienes ${totalSec} postulaciones en otras ${secondaryOpps.length} oportunidades. ¿Las reviso también?`
        : `You also have ${totalSec} applicants across ${secondaryOpps.length} other openings. Want me to look at them too?`
    }

    // Explicit "Show {position} applicants" chips — one per secondary
    // opening, capped at 3. Each chip's query is shaped so the
    // findOpeningByQueryPosition lookup above re-fires the handler
    // targeting that specific opening. opportunityLabel() falls back to
    // opportunity_type when position is null (CASI's Coach opening) — so
    // the chip emits e.g. "Show me applicants for my coach opening", which
    // findOpeningByQueryPosition's second loop matches.
    const secondaryChips: SuggestedAction[] = secondaryOpps.slice(0, 3).map(o => {
      const label = opportunityLabel(o.opp)
      return {
        label: `Show ${label} applicants`,
        intent: { type: 'free_text', query: `Show me applicants for my ${label.toLowerCase()} opening` },
      }
    })

    // Honest about thin data on the recommendations.
    const thinData = primary.scored.slice(0, 2).some(s => (s.applicant.profile_completeness_pct ?? 0) < 30)
    const lowDataNote = thinData
      ? (currentAiLanguage() === 'es'
        ? ' Algunos de estos perfiles todavía tienen poca información. Destaco lo que hay, no lo que falta.'
        : ` Some of these profiles are still thin. I've called out what's there, not what's missing.`)
      : ''

    // B7 — when the user asked for the negative cut, lead with the reverse
    // framing so the cards aren't misread as "top picks". Owner sees both
    // the headline (pool view) and what they're now looking at.
    const aiMessage = negativeIntent
      ? `${buildRecruitmentOrientation(primary.opp)} ${currentAiLanguage() === 'es' ? 'Preguntaste quién no encaja, así que primero muestro las posiciones que no coinciden y los perfiles con menos encaje.' : "You asked who doesn't fit, so I'm leading with the position mismatches and weakest profiles."}${lowDataNote}`
      : buildRecruitmentOrientation(primary.opp) + lowDataNote

    // A thin or weak pipeline (under 3 applicants, or no strong match among
    // them): say who else on Hockia fits the opening and hasn't applied, and
    // offer them first. The applicants are not always the best a club can
    // find (founder, 2026-11-30).
    let outsideLine = ''
    let outsideChips: SuggestedAction[] = []
    const weakPipeline = primary.pool.length < 3 || !primary.scored.some(s => s.fit_level === 'strong_match')
    if (weakPipeline && !negativeIntent) {
      const noCriteria: ApplicantCriteria = { international: false, eu: false }
      const outside = await countOutsideMatches(adminClient, {
        opp: primary.opp, criteria: noCriteria, excludeIds: [...(everAppliedByOpp.get(primary.opp.opportunity_id) ?? new Set<string>())], euCountryIds,
      })
      if (outside > 0) {
        const es = currentAiLanguage() === 'es'
        outsideLine = es
          ? ` En Hockia hay ${outside} ${outsideNoun(primary.opp, outside, true)} ${esDisponibles(outside)} que ${outside === 1 ? 'encaja' : 'encajan'} con esta oportunidad y no ${esPostularon(outside)}.`
          : ` ${outside} available ${outsideNoun(primary.opp, outside, false)} on Hockia ${outside === 1 ? 'fits' : 'fit'} this opening and ${outside === 1 ? "hasn't" : "haven't"} applied.`
        outsideChips = [{
          label: es ? 'Ver a quién invitar' : 'Find who to invite',
          intent: {
            type: 'free_text',
            query: outsideSearchQuery({
              criteria: noCriteria,
              opportunityType: primary.opp.opportunity_type,
              gender: primary.opp.gender,
              positionLabel: primary.opp.position ? formatPosition(primary.opp.position) : null,
            }),
          },
        }]
      }
    }

    return respond({
      kind: 'recommendation' as ResponseKind,
      ai_message: aiMessage + outsideLine,
      recommendations,
      secondary_note,
      // One chip per destination: several openings can share a label
      // ("Show Midfielder applicants" three times read as a bug).
      suggested_actions: [...outsideChips, ...secondaryChips].filter((c, i, all) =>
        all.findIndex(x => x.label === c.label) === i),
    })
  } catch (err) {
    captureException(err, { functionName: 'nl-search', correlationId, extra: { phase: 'own_applicants' } })
    return respond({
      kind: 'soft_error' as ResponseKind,
      ai_message: "I had trouble pulling your recruitment data just now. Try again in a moment.",
      recommendations: [],
      suggested_actions: [{ label: 'Try again', intent: { type: 'retry' } }] as SuggestedAction[],
    })
  }
}

/** Map a player's category / legacy gender to the team-gender rule. */
function viewerTeamGender(ctx: UserContext): 'men' | 'women' | null {
  const cat = (ctx.playing_category ?? '').toLowerCase()
  if (cat === 'adult_men' || cat === 'boys') return 'men'
  if (cat === 'adult_women' || cat === 'girls') return 'women'
  const g = (ctx.gender ?? '').trim().toLowerCase()
  if (g === 'men' || g === 'man' || g === 'male') return 'men'
  if (g === 'women' || g === 'woman' || g === 'female') return 'women'
  return null
}

/** Roles shown in one response; the rest are one tap away on /opportunities. */
const OPPORTUNITY_RESULT_CAP = 10

/**
 * Candidate-side role search — a player (or a coach looking for work) asked
 * for roles: "clubs looking for a midfielder in Europe", "open roles for me",
 * "midfielder roles with housing".
 *
 * Reads `public_opportunities` (open roles only; hidden / test / not-onboarded
 * publishers already excluded by the view) — plus, on staging only, test
 * publishers' open roles when the viewer is a test account — keeps the roles
 * this viewer can apply to (not their own, not applied to yet; same EU-passport +
 * team-gender rules as the check_application_eligibility trigger; deadline
 * not passed), and widens
 * empty geography country → region → worldwide, naming the rung in the copy.
 * No scores, applicant counts or level pills are computed or returned.
 */
async function handleCandidateOpportunitySearch(params: {
  // deno-lint-ignore no-explicit-any
  adminClient: any
  userId: string
  query: string
  userContext: UserContext
  routed: RoutedIntent
  originalEntityType: string
  llmProvider: string
  startTime: number
  correlationId: string
  headers: Record<string, string>
}): Promise<Response> {
  const { adminClient, userId, query, userContext, routed, originalEntityType, llmProvider, startTime, correlationId, headers } = params

  const viewer: CandidateViewer = {
    role: userContext.role === 'coach' ? 'coach' : 'player',
    gender: userContext.role === 'player' ? viewerTeamGender(userContext) : null,
    // Unknown nationality never blocks — only a known non-EU one does.
    euEligible: (userContext.nationality_name || userContext.nationality2_name) ? userContext.eu_passport : null,
    position: userContext.position,
    secondaryPosition: userContext.secondary_position,
  }

  const respond = (envelope: Record<string, unknown>, meta: Record<string, unknown>, count: number) => {
    fireAndForget(logDiscoveryEvent(adminClient, {
      user_id: userId,
      role: userContext.role,
      query_text: query,
      intent: 'search',
      parsed_filters: {
        _meta: {
          handler: 'candidate_roles',
          router_entity_type: originalEntityType,
          router_confidence: routed.confidence,
          router_signals: routed.matched_signals,
          ...meta,
        },
      } as any,
      result_count: count,
      has_qualitative: false,
      llm_provider: llmProvider,
      response_time_ms: Date.now() - startTime,
      error_message: null,
      prompt_tokens: 0, completion_tokens: 0, cached_tokens: 0,
      prompt_version: PROMPT_VERSION,
      fallback_used: false, retry_count: 0,
    }))
    return new Response(JSON.stringify({
      success: true,
      data: [],
      total: count,
      has_more: false,
      parsed_filters: null,
      summary: null,
      applied: null,
      ...envelope,
    }), { status: 200, headers: { ...headers, 'Content-Type': 'application/json' } })
  }

  try {
    const [oppRes, countriesRes, appliedRes, ownRes] = await Promise.all([
      adminClient
        .from('public_opportunities')
        .select('id, title, opportunity_type, position, gender, location_city, location_country, application_deadline, benefits, custom_benefits, eu_passport_required, created_at, club_name, club_logo_url, organization_name, world_club_name, world_club_avatar_url')
        .eq('opportunity_type', viewer.role)
        .order('created_at', { ascending: false })
        .limit(500),
      adminClient.from('countries').select('name, common_name, region'),
      adminClient.from('opportunity_applications').select('opportunity_id').eq('applicant_id', userId),
      // The viewer's own roles (a recruiting coach posts roles too).
      adminClient.from('opportunities').select('id').eq('club_id', userId),
    ])
    if (oppRes.error) throw oppRes.error
    // Fatal if unread: without it the viewer's own role could be offered back.
    if (ownRes?.error) throw ownRes.error
    let rows = (oppRes.data ?? []) as OpportunityRow[]

    // Staging + test viewer: the view hides test publishers, but every role
    // on staging is a test role (the Opportunities page shows them there).
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
    if (isStagingProject(supabaseUrl)) {
      const { data: me } = await adminClient.from('profiles').select('is_test_account').eq('id', userId).maybeSingle()
      if (includeTestPublisherRoles({ supabaseUrl, viewerIsTest: me?.is_test_account === true })) {
        const testRes = await adminClient
          .from('opportunities')
          .select('id, title, opportunity_type, position, gender, location_city, location_country, application_deadline, benefits, custom_benefits, eu_passport_required, created_at, organization_name, publisher:profiles!opportunities_club_id_fkey!inner(full_name, avatar_url, is_test_account, onboarding_completed, is_blocked, frozen_minor_at), world_club:world_clubs!opportunities_world_club_id_fkey(club_name, avatar_url)')
          .eq('status', 'open')
          .eq('opportunity_type', viewer.role)
          .eq('publisher.is_test_account', true)
          .order('created_at', { ascending: false })
          .limit(500)
        // Non-fatal: the real roles above still answer the question.
        if (testRes.error) captureException(testRes.error, { functionName: 'nl-search', correlationId, extra: { phase: 'candidate_roles_test_publishers' } })
        else rows = mergeOpportunityRows(rows, testPublisherRowsToOpportunityRows((testRes.data ?? []) as TestPublisherRoleRow[]))
      }
    }
    const countries = (countriesRes.data ?? []) as CountryRef[]
    // Already applied → not "a role you can apply to" (non-fatal if unread).
    const appliedIds = new Set(((appliedRes?.data ?? []) as { opportunity_id: string }[]).map(a => a.opportunity_id))
    // Kept aside so an empty answer can say "you already applied to them".
    const appliedRows = rows.filter(r => appliedIds.has(r.id))
    rows = withoutAppliedRoles(rows, appliedIds)
    // Never offer the viewer a role they published (prod and staging alike).
    rows = withoutOwnRoles(rows, ((ownRes?.data ?? []) as { id: string }[]).map(r => r.id))

    step('understand', 'Understanding your question', 'done')
    step('roles', `Checked ${rows.length} open role${rows.length === 1 ? '' : 's'}`, 'done')
    step('match', 'Matching team, position and passport')
    const today = new Date().toISOString().slice(0, 10)
    const { criteria, matched, landed, askedLabel, widenedRegion, ineligibleInAsked, appliedInAsked } =
      runOpportunitySearch(query, rows, countries, viewer, today, appliedRows)
    step('match', 'Matching team, position and passport', 'done')
    step('write', 'Writing your answer')
    const noun = describeRoleNoun(criteria)
    const meta = {
      kind: matched.length ? 'opportunity_results' : 'no_results',
      opportunity_type: criteria.opportunityType,
      positions: criteria.positions,
      benefits: criteria.benefits,
      genders: criteria.genders,
      geo_asked: askedLabel,
      geo_softened_to: landed === 'original' ? null : landed,
      pool_size: rows.length,
      ineligible_in_asked: ineligibleInAsked,
      applied_in_asked: appliedInAsked,
    }

    const filterChips = [
      ...criteria.positions.map(p => labelFor(p)),
      ...criteria.genders.map(g => currentAiLanguage() === 'es'
        ? ({ Men: 'Caballeros', Women: 'Damas', Girls: 'Juveniles damas', Boys: 'Juveniles caballeros', Mixed: 'Mixto' } as Record<string, string>)[g] ?? g
        : g === 'Men' ? "Men's" : g === 'Women' ? "Women's" : g),
      ...(askedLabel ? [askedLabel] : []),
      ...criteria.benefits.map(b => labelFor(b)),
    ]

    if (matched.length === 0) {
      const hasNarrowing = criteria.positions.length > 0 || criteria.benefits.length > 0 || criteria.genders.length > 0
      const actions: SuggestedAction[] = []
      if (hasNarrowing) {
        actions.push({ label: 'Show all open roles', intent: { type: 'free_text', query: viewer.role === 'coach' ? 'Show me all open coaching roles' : 'Show me all open roles for me' } })
      }
      actions.push({ label: 'Improve my profile', intent: { type: 'free_text', query: 'Improve my profile' } })
      return respond({
        kind: 'no_results' as ResponseKind,
        // Already applied to every role they can apply to → say that first.
        // Else: roles exist there, just none this viewer can apply to.
        ai_message: appliedInAsked > 0
          ? buildAlreadyAppliedMessage(appliedInAsked, criteria, askedLabel)
          : ineligibleInAsked > 0
            ? buildIneligibleMessage(criteria, askedLabel)
            : buildNoOpportunitiesMessage(criteria, askedLabel),
        opportunities: [],
        opportunity_filters: filterChips,
        // Size of the pool the answer came from ("From N open roles").
        open_roles_total: rows.length,
        suggested_actions: actions,
        cta: appliedInAsked > 0
          ? { label: 'See my applications', route: '/opportunities/applications' }
          : { label: 'Browse all opportunities', route: '/opportunities' },
      }, meta, 0)
    }

    const shown = matched.slice(0, OPPORTUNITY_RESULT_CAP).map(r => toOpportunityResult(r))
    const aiMessage = landed === 'original'
      ? buildOpportunityMessage(matched.length, criteria, askedLabel)
      : ineligibleInAsked > 0
        ? buildIneligibleMessage(criteria, askedLabel, { count: matched.length, region: widenedRegion })
        : describeSoftening(landed, {
          noun: noun.plural,
          nounSingular: noun.singular,
          count: matched.length,
          countryLabel: askedLabel,
          regionLabel: widenedRegion,
        })

    return respond({
      kind: 'opportunity_results' as ResponseKind,
      ai_message: aiMessage,
      opportunities: shown,
      opportunity_filters: filterChips,
      open_roles_total: rows.length,
      suggested_actions: [] as SuggestedAction[],
      cta: matched.length > shown.length ? { label: 'See all open roles', route: '/opportunities' } : null,
    }, meta, matched.length)
  } catch (err) {
    captureException(err, { functionName: 'nl-search', correlationId, extra: { phase: 'candidate_roles' } })
    return respond({
      kind: 'soft_error' as ResponseKind,
      ai_message: "I had trouble loading open roles just now. Try again in a moment.",
      suggested_actions: [
        { label: 'Try again', intent: { type: 'retry' } },
      ] as SuggestedAction[],
      cta: { label: 'Browse all opportunities', route: '/opportunities' },
    }, { kind: 'soft_error' }, 0)
  }
}

/** Graceful degradation: the LLM parse failed (timeout, transient error, or
 *  provider quota). Re-use the user's raw query as full-text input to the
 *  existing discover_profiles RPC so the user still gets results. */
async function runKeywordFallback(params: {
  // deno-lint-ignore no-explicit-any
  adminClient: any
  rawQuery: string
  userId: string
  userRole: string | null
  startTime: number
  llmProvider: string
  originalError: Error
  parseRetryCount: number
  headers: Record<string, string>
  correlationId: string
  /** PR-4 — when the previous turn was already soft_error, the terminal
   *  soft-error path uses alternate copy + chip set to avoid showing the
   *  same "I had trouble" message twice. */
  isRepeatSoftError: boolean
  /** Phase 1b — "Show more" load-more offset; pages past results already shown. */
  offset: number
}): Promise<Response> {
  const { adminClient, rawQuery, userId, userRole, startTime, llmProvider, originalError, parseRetryCount, headers, correlationId, isRepeatSoftError, offset } = params

  try {
    const discoverableRoles = ['player', 'coach', 'club', 'brand']
    // Pass p_coach_specializations explicitly (even as null) so PostgREST can
    // disambiguate against the older overload of discover_profiles. Without
    // this the staging DB returns PGRST203 ("Could not choose the best
    // candidate function") because two overloaded signatures exist. Pre-
    // existing bug surfaced by Phase 1A testing.
    const { data: rpcResult, error: rpcError } = await adminClient.rpc('discover_profiles', {
      p_roles: discoverableRoles,
      p_search_text: rawQuery,
      p_sort_by: 'relevance',
      p_limit: offset > 0 ? DEFAULT_RESULT_LIMIT : resolveResultLimit(rawQuery),
      p_offset: offset,
      p_coach_specializations: null,
    })

    if (rpcError) throw rpcError

    const result = (rpcResult as { results: any[]; total: number; has_more: boolean } | null)
      ?? { results: [], total: 0, has_more: false }

    fireAndForget(logDiscoveryEvent(adminClient, {
      user_id: userId,
      role: userRole,
      query_text: rawQuery,
      intent: 'search_fallback',
      parsed_filters: null,
      result_count: result.total,
      has_qualitative: false,
      llm_provider: llmProvider,
      response_time_ms: Date.now() - startTime,
      error_message: originalError.message,
      prompt_tokens: null,
      completion_tokens: null,
      cached_tokens: null,
      prompt_version: PROMPT_VERSION,
      fallback_used: true,
      retry_count: parseRetryCount,
    }))

    // Phase 3e — actionable fallback UX. Rate-limit / timeout errors are
    // transient (Gemini free tier hits its quota during dense use), so the
    // user benefits from a Retry chip + a clearer message that explains the
    // situation. Other LLM errors (parse, network) get the original copy.
    const isTransientLlmError =
      originalError.message === 'AI_RATE_LIMIT' || originalError.message === 'AI_TIMEOUT'
    const fallbackMessage = isTransientLlmError
      ? (result.total === 0
          ? "The AI search is busy right now and I couldn't find a quick keyword match. Try again in a moment, or rephrase your search."
          : "The AI search is busy right now. Here are some keyword matches in the meantime. Try again in a moment for the full AI response.")
      : (result.total === 0
          ? "I couldn't complete the full AI response and didn't find a quick match either."
          : "I couldn't complete the full AI response, but here are some relevant matches.")
    const fallbackActions: SuggestedAction[] = isTransientLlmError
      ? [{ label: 'Try again', intent: { type: 'retry' } }]
      : []
    return new Response(
      JSON.stringify({
        success: true,
        data: result.results,
        total: result.total,
        has_more: result.has_more,
        parsed_filters: null,
        summary: `Showing ${result.total} keyword match${result.total === 1 ? '' : 'es'}.`,
        ai_message: fallbackMessage,
        kind: (result.total === 0 ? 'no_results' : 'results') as ResponseKind,
        applied: null,
        suggested_actions: fallbackActions,
      }),
      { status: 200, headers: { ...headers, 'Content-Type': 'application/json' } }
    )
  } catch (fallbackError) {
    captureException(fallbackError, { functionName: 'nl-search', correlationId, extra: { phase: 'fallback' } })
    // Surface the actual fallback failure reason. supabase-js returns
    // PostgrestError as a plain object (with `message`, `code`, `details`,
    // `hint`) — `instanceof Error` is false for those, so the previous
    // "unknown" string was hiding the real diagnostic. Walk the common
    // shapes (Error, PostgrestError-like, plain string, JSON-stringify)
    // to keep the discovery_events row meaningful.
    const describeError = (e: unknown): string => {
      if (e instanceof Error) return e.message
      if (typeof e === 'string') return e
      if (e && typeof e === 'object') {
        const o = e as { message?: string; code?: string; details?: string; hint?: string }
        const parts: string[] = []
        if (o.code) parts.push(`code=${o.code}`)
        if (o.message) parts.push(o.message)
        if (o.details) parts.push(`details=${o.details}`)
        if (o.hint) parts.push(`hint=${o.hint}`)
        if (parts.length > 0) return parts.join(' ')
        try { return JSON.stringify(e) } catch { return 'unserializable' }
      }
      return String(e)
    }
    fireAndForget(logDiscoveryEvent(adminClient, {
      user_id: userId,
      role: userRole,
      query_text: rawQuery,
      intent: 'error',
      parsed_filters: null,
      result_count: 0,
      has_qualitative: false,
      llm_provider: llmProvider,
      response_time_ms: Date.now() - startTime,
      error_message: `${originalError.message} | fallback: ${describeError(fallbackError)}`,
      prompt_tokens: null,
      completion_tokens: null,
      cached_tokens: null,
      prompt_version: PROMPT_VERSION,
      fallback_used: true,
      retry_count: parseRetryCount,
    }))
    // PR-3/PR-4: doubly-degraded fallback — both the LLM and the keyword
    // RPC failed. Return 200 + kind=soft_error with alternate copy when
    // the previous turn was also a soft_error so the user doesn't see the
    // same "I had trouble" message twice.
    const softErrorActions = isRepeatSoftError ? getRepeatedSoftErrorActions() : getSoftErrorActions()
    const softErrorMessage = isRepeatSoftError
      ? "That still didn't go through. Let's try a simpler path."
      : "I had trouble completing that search. Want to try again or broaden it?"
    return new Response(
      JSON.stringify({
        success: true,
        data: [],
        total: 0,
        has_more: false,
        parsed_filters: null,
        summary: null,
        ai_message: softErrorMessage,
        kind: 'soft_error' as ResponseKind,
        applied: null,
        suggested_actions: softErrorActions,
      }),
      { status: 200, headers: { ...headers, 'Content-Type': 'application/json' } }
    )
  }
}

// ── D5.2 · role_suggestions_refine ──────────────────────────────────────
async function handleRoleSuggestionsRefine(params: {
  // deno-lint-ignore no-explicit-any
  userClient: any
  // deno-lint-ignore no-explicit-any
  adminClient: any
  userId: string
  opportunityId: unknown
  question: string
  history: HistoryTurn[]
  llmProvider: string
  correlationId: string
  headers: Record<string, string>
}): Promise<Response> {
  const { userClient, adminClient, userId, opportunityId, question, history, llmProvider, correlationId, headers } = params
  const json = (payload: unknown, status = 200) =>
    new Response(JSON.stringify(payload), { status, headers: { ...headers, 'Content-Type': 'application/json' } })

  if (!isUuid(opportunityId)) {
    return json({ success: false, error: 'Missing or invalid opportunity_id' }, 400)
  }

  const { data: payload, error: rpcError } = await userClient.rpc('get_role_suggestions', { p_opportunity_id: opportunityId })
  if (rpcError) {
    captureException(new Error(`get_role_suggestions failed: ${rpcError.message}`), {
      functionName: 'nl-search', correlationId, extra: { phase: 'role_suggestions_refine' },
    })
    return json({ success: true, kind: 'soft_error' as ResponseKind, data: [], total: 0, ai_message: null, match_ids: [], chips: [] })
  }
  // NULL = not the role's publisher (or not a recruiter): nothing leaks.
  if (!payload) {
    return json({ success: false, error: 'Not available' }, 403)
  }

  const suggestions = Array.isArray((payload as any).suggestions) ? (payload as any).suggestions : []
  const natIds = [...new Set(suggestions.flatMap((s: any) => [s?.nationality_country_id, s?.nationality2_country_id]).filter((v: unknown) => typeof v === 'number'))]
  const { data: countryRows } = natIds.length
    ? await adminClient.from('countries').select('id, name, common_name').in('id', natIds)
    : { data: [] }
  const built = buildRefineCandidates(payload, (countryRows ?? []) as CountryName[])

  if (!built || built.candidates.length === 0) {
    fireAndForget(recordAiUsage(adminClient, {
      user_id: userId, function: 'nl-search', provider: llmProvider, input_tokens: 0, output_tokens: 0,
    }))
    return json({ success: true, kind: REFINE_MODE, data: [], total: 0, ai_message: REFINE_EMPTY_POOL, match_ids: [], chips: [] })
  }

  try {
    const { result, meta } = await refineRoleSuggestions({ question, role: built.role, candidates: built.candidates, history })
    fireAndForget(recordAiUsage(adminClient, {
      user_id: userId,
      function: 'nl-search',
      provider: llmProvider,
      input_tokens: meta.usage?.prompt_tokens ?? null,
      output_tokens: meta.usage?.completion_tokens ?? null,
      cached_tokens: meta.usage?.cached_tokens ?? null,
    }))
    return json({
      success: true,
      kind: REFINE_MODE,
      data: [],
      total: result.match_ids.length,
      ai_message: result.answer,
      match_ids: result.match_ids,
      chips: result.chips,
    })
  } catch (err) {
    // The question was asked: it counts toward the cap even when the model failed.
    fireAndForget(recordAiUsage(adminClient, {
      user_id: userId, function: 'nl-search', provider: llmProvider, input_tokens: null, output_tokens: null,
    }))
    captureException(err instanceof Error ? err : new Error(String(err)), {
      functionName: 'nl-search', correlationId, extra: { phase: 'role_suggestions_refine' },
    })
    return json({ success: true, kind: 'soft_error' as ResponseKind, data: [], total: 0, ai_message: null, match_ids: [], chips: [] })
  }
}

// ── Role questions (2026-10-18) ──────────────────────────────────────────
async function handleRoleAsk(params: {
  // deno-lint-ignore no-explicit-any
  adminClient: any
  userId: string
  opportunityId: unknown
  question: string
  history: HistoryTurn[]
  correlationId: string
  headers: Record<string, string>
}): Promise<Response> {
  const { adminClient, userId, opportunityId, question, history, correlationId, headers } = params
  const json = (payload: unknown, status = 200) => new Response(JSON.stringify(payload), { status, headers: { ...headers, 'Content-Type': 'application/json' } })
  const text = (message: string, kind: ResponseKind = 'text') => json({ success: true, kind, data: [], total: 0, has_more: false, parsed_filters: null, summary: null, applied: null, ai_message: message, suggested_actions: [] })
  if (!isUuid(opportunityId)) return json({ success: false, error: 'Missing or invalid opportunity_id' }, 400)
  step('role', 'Reading this role')
  const facts = await loadMemberRoleFacts(adminClient, userId, opportunityId as string)
  if (!facts) return text('This role isn’t open any more, so I can’t answer about it. Ask me about other roles instead.')
  step('role', 'Read this role', 'done')
  step('profile', 'Checking your profile')
  const lines = factLines(facts.member, facts.role)
  if (facts.extra.teamCategory) lines.push(`The role is for this team category: ${facts.extra.teamCategory}.`)
  if (facts.extra.type) lines.push(`The role is for a ${facts.extra.type}.`)
  step('profile', 'Checked your profile', 'done')
  step('write', 'Writing the answer')
  const apiKey = Deno.env.get('ANTHROPIC_API_KEY')
  if (!apiKey) return text('I can’t answer about this role right now. Try again in a moment.', 'soft_error')
  const model = Deno.env.get('CLAUDE_MODEL') || 'claude-sonnet-4-6'
  const meter: { usage: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number } | null } = { usage: null }
  try {
    const turns = history.slice(-4).map((h) => ({ role: h.role === 'assistant' ? 'assistant' : 'user', content: String(h.content ?? '').slice(0, 800) })).filter((h) => h.content)
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model,
        max_tokens: SHORT_ANSWER_MAX_TOKENS,
        output_config: SHORT_ANSWER_OUTPUT,
        system: [{ type: 'text', cache_control: { type: 'ephemeral' }, text: inCurrentLanguage(ROLE_ASK_SYSTEM) }, { type: 'text', text: `Facts:\n${lines.join('\n')}` }],
        messages: [...turns, { role: 'user', content: question.slice(0, 500) }],
      }),
      signal: AbortSignal.timeout(25_000),
    })
    if (!res.ok) throw new Error(`anthropic ${res.status}`)
    const data = await res.json() as { content: Array<{ type: string; text?: string }>; stop_reason?: string | null; usage?: typeof meter.usage }
    meter.usage = data.usage ?? null
    const { text: answer, cutOff } = readShortAnswer(data)
    if (cutOff) throw new Error('anthropic reply cut off before any text (max_tokens)')
    step('write', 'Wrote the answer', 'done')
    return text(answer || 'I’m not sure about that one. The club can tell you best.')
  } catch (err) {
    captureException(err instanceof Error ? err : new Error(String(err)), { functionName: 'nl-search', correlationId, extra: { phase: 'role_ask' } })
    return text('I can’t answer about this role right now. Try again in a moment.', 'soft_error')
  } finally {
    const u = meter.usage
    fireAndForget(recordAiUsage(adminClient, { user_id: userId, function: 'nl-search', provider: 'claude', model, input_tokens: u?.input_tokens ?? null, output_tokens: u?.output_tokens ?? null, cached_tokens: u?.cache_read_input_tokens ?? null }))
  }
}

// ── Applicants summary (2026-10-18) ──────────────────────────────────────
async function handleApplicantsSummary(params: {
  // deno-lint-ignore no-explicit-any
  adminClient: any
  userId: string
  opportunityId: unknown
  applicants: unknown
  correlationId: string
  headers: Record<string, string>
}): Promise<Response> {
  const { adminClient, userId, opportunityId, applicants, correlationId, headers } = params
  const json = (payload: unknown, status = 200) => new Response(JSON.stringify(payload), { status, headers: { ...headers, 'Content-Type': 'application/json' } })
  if (!isUuid(opportunityId)) return json({ success: false, error: 'Missing or invalid opportunity_id' }, 400)
  const { data: opp } = await adminClient.from('opportunities').select('club_id, title').eq('id', opportunityId).maybeSingle()
  // Only the role's publisher: nothing about applicants leaks to anyone else.
  if (!opp || opp.club_id !== userId) return json({ success: false, error: 'Not available' }, 403)
  const list = sanitizeApplicants(applicants)
  const text = (message: string, kind: ResponseKind = 'text') => json({ success: true, kind, data: [], total: 0, has_more: false, parsed_filters: null, summary: null, applied: null, ai_message: message, suggested_actions: [] })
  if (list.length < 2) return text(list.length === 1 ? `1 applicant is waiting for your reply.` : 'Nobody is waiting for a reply.')
  const apiKey = Deno.env.get('ANTHROPIC_API_KEY')
  if (!apiKey) return text('I can’t summarise right now. Try again in a moment.', 'soft_error')
  const model = Deno.env.get('CLAUDE_MODEL') || 'claude-sonnet-4-6'
  const meter: { usage: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number } | null } = { usage: null }
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model, max_tokens: SHORT_ANSWER_MAX_TOKENS, output_config: SHORT_ANSWER_OUTPUT, system: [{ type: 'text', cache_control: { type: 'ephemeral' }, text: inCurrentLanguage(SUMMARY_SYSTEM) }], messages: [{ role: 'user', content: summaryFacts(String(opp.title ?? 'this role'), list) }] }),
      signal: AbortSignal.timeout(20_000),
    })
    if (!res.ok) throw new Error(`anthropic ${res.status}`)
    const data = await res.json() as { content: Array<{ type: string; text?: string }>; stop_reason?: string | null; usage?: typeof meter.usage }
    meter.usage = data.usage ?? null
    const { text: answer, cutOff } = readShortAnswer(data)
    if (cutOff) throw new Error('anthropic reply cut off before any text (max_tokens)')
    return text(answer || `${list.length} applicants are waiting for your reply.`)
  } catch (err) {
    captureException(err instanceof Error ? err : new Error(String(err)), { functionName: 'nl-search', correlationId, extra: { phase: 'applicants_summary' } })
    return text('I can’t summarise right now. Try again in a moment.', 'soft_error')
  } finally {
    const u = meter.usage
    fireAndForget(recordAiUsage(adminClient, { user_id: userId, function: 'nl-search', provider: 'claude', model, input_tokens: u?.input_tokens ?? null, output_tokens: u?.output_tokens ?? null, cached_tokens: u?.cache_read_input_tokens ?? null }))
  }
}

// ── Live steps (Hockia AI sheet, 2026-10-17) ─────────────────────────────
// A request sent with `Accept: text/event-stream` gets Server-Sent Events:
// `step` events as each real stage starts / finishes, then one `result`
// event carrying the usual JSON body and status. Everyone else (old native
// builds, /discover, curl) gets plain JSON exactly as before. The step sink
// lives in AsyncLocalStorage so concurrent requests in one isolate never mix.
/** Add token counts; null only when neither side reported any. */
function sumTokens(a: number | null | undefined, b: number | null | undefined): number | null {
  return a == null && b == null ? null : (a ?? 0) + (b ?? 0)
}

/** How long the model call runs before the second, neutral step appears. */
const PREPARING_STEP_MS = 4000
type StepState = 'now' | 'done'
type StepEvent = { id: string; label: string; state: StepState }
const stepChannel = new AsyncLocalStorage<(e: StepEvent) => void>()
function step(id: string, label: string, state: StepState = 'now') {
  stepChannel.getStore()?.({ id, label: currentAiLanguage() === 'es' ? stepLabelEs(label) : label, state })
}

function streamResponse(req: Request): Response {
  const headers = getCorsHeaders(req.headers.get('origin'))
  const enc = new TextEncoder()
  let closed = false
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: string, data: unknown) => {
        if (closed) return
        controller.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
      }
      // Keep proxies from idling the connection out during a slow model call.
      const ping = setInterval(() => { if (!closed) controller.enqueue(enc.encode(': ping\n\n')) }, 10_000)
      const finish = () => { if (closed) return; closed = true; clearInterval(ping); controller.close() }
      stepChannel.run((e) => send('step', e), () => handleRequest(req))
        .then(async (res) => {
          const text = await res.text()
          let body: unknown
          try { body = JSON.parse(text) } catch { body = { success: false, error: text || 'Empty response' } }
          send('result', { status: res.status, body, retry_after: res.headers.get('Retry-After') })
          finish()
        })
        .catch((err) => {
          captureException(err, { functionName: 'nl-search', extra: { phase: 'stream' } })
          send('result', { status: 500, body: { success: false, error: 'Search failed' } })
          finish()
        })
    },
    cancel() { closed = true },
  })
  return new Response(stream, {
    headers: { ...headers, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' },
  })
}

Deno.serve((req) => {
  if (req.method === 'POST' && (req.headers.get('accept') ?? '').includes('text/event-stream')) return streamResponse(req)
  return handleRequest(req)
})

// Language (Stage 3): body `locale` > profiles.ui_language > English, set
// once the caller is known. For a Spanish reader the finished JSON body has
// its fixed English strings swapped (_shared/nl-search-es.ts); English
// responses are returned untouched.
async function handleRequest(req: Request): Promise<Response> {
  const holder: AiLanguageHolder = { lang: 'en' }
  const res = await runWithAiLanguage(holder, () => handleRequestInner(req))
  if (holder.lang !== 'es' || !(res.headers.get('Content-Type') ?? '').includes('application/json')) return res
  const text = await res.text()
  let body: unknown
  try { body = JSON.parse(text) } catch { return new Response(text, { status: res.status, headers: res.headers }) }
  return new Response(JSON.stringify(localizeNlBody(body)), { status: res.status, headers: res.headers })
}

async function handleRequestInner(req: Request): Promise<Response> {
  const correlationId = crypto.randomUUID().slice(0, 8)
  const origin = req.headers.get('origin')
  const headers = getCorsHeaders(origin)
  const startTime = Date.now()
  const llmProvider = Deno.env.get('LLM_PROVIDER') || 'gemini'

  // Hoisted state for catch-block fallback. Set as the handler validates each
  // prerequisite; the catch uses them to decide whether a keyword fallback is
  // feasible (needs at least a validated query + user + admin client).
  // deno-lint-ignore no-explicit-any
  let pendingAdminClient: any = null
  let pendingUserId: string | null = null
  let pendingUserRole: string | null = null
  let pendingQuery: string | null = null
  // Phase 1b — "Show more" offset, carried into the keyword-fallback path.
  let pendingOffset = 0
  // PR-4: track whether the previous turn was already soft_error so the
  // catch-block fallback can emit alternate copy on a repeated failure.
  let pendingIsRepeatSoftError = false
  // PR-4 QA fix: keyword fallback only makes sense for search-shaped intents.
  // For knowledge / self_advice / greeting queries, the keyword RPC returns
  // 0 matches and the user sees a no_results card with totally unrelated
  // chips. Track the routed intent so the catch block can emit a clean
  // soft_error instead of running the wrong fallback.
  let pendingIntentEntityType: string | null = null

  // CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers })
  }

  // Method check
  if (req.method !== 'POST') {
    return new Response(
      JSON.stringify({ success: false, error: 'Method not allowed' }),
      { status: 405, headers: { ...headers, 'Content-Type': 'application/json' } }
    )
  }

  try {
    // ── Auth ─────────────────────────────────────────────────────────────
    const authHeader = req.headers.get('authorization')
    if (!authHeader?.startsWith('Bearer ')) {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing authorization' }),
        { status: 401, headers: { ...headers, 'Content-Type': 'application/json' } }
      )
    }

    const token = authHeader.slice(7)
    const userClient = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: `Bearer ${token}` } } }
    )

    const { data: { user }, error: authError } = await userClient.auth.getUser(token)
    if (authError || !user) {
      return new Response(
        JSON.stringify({ success: false, error: 'Authentication failed' }),
        { status: 401, headers: { ...headers, 'Content-Type': 'application/json' } }
      )
    }

    // ── Rate limit ──────────────────────────────────────────────────────
    const adminClient = getServiceClient()

    const { data: rateData } = await adminClient.rpc('check_rate_limit', {
      p_identifier: user.id,
      p_action_type: 'nl_search',
      p_max_requests: 30,
      p_window_seconds: 60,
    })

    const rateResult = rateData as { allowed: boolean; remaining: number; reset_at: string } | null
    if (rateResult && !rateResult.allowed) {
      const retryAfter = Math.max(1, Math.ceil(
        (new Date(rateResult.reset_at).getTime() - Date.now()) / 1000
      ))
      return new Response(
        JSON.stringify({ success: false, error: 'Rate limit exceeded. Please slow down.' }),
        { status: 429, headers: { ...headers, 'Retry-After': String(retryAfter), 'Content-Type': 'application/json' } }
      )
    }

    // ── Parse body ──────────────────────────────────────────────────────
    const body = await req.json()
    const lang = await resolveAiLanguage(adminClient, user.id, body)
    setCurrentAiLanguage(lang)
    // A Spanish chip sends Spanish text; route it as the English query it stands for.
    const rawQuery0 = body?.query?.trim()
    const query = lang === 'es' && typeof rawQuery0 === 'string' ? canonicalQuery(rawQuery0) : rawQuery0
    // Phase 1b — "Show more": a load-more request carries an offset so the
    // search pages past results already shown. Capped to a sane ceiling.
    const requestedOffset = Number.isInteger(body?.offset) && body.offset > 0
      ? Math.min(body.offset, 500)
      : 0
    // Phase 4 — IDs of profiles the user has already seen in this chat.
    // Filtered out post-RPC so a follow-up like "show me different
    // players" returns genuinely new faces, not a re-shuffle of the
    // first answer. Capped to keep the request body small.
    const excludedIds: string[] = Array.isArray(body?.excluded_ids)
      ? (body.excluded_ids as unknown[])
          .filter((x): x is string => typeof x === 'string')
          .slice(0, 50)
      : []
    // Last 10 turns, each cut to 1,000 characters, ~6,000 in total.
    const history: HistoryTurn[] = boundHistory(body?.history)
    // PR-3 — recovery_context lets the backend detect "the last turn failed,
    // this is a recovery follow-up" without re-running the LLM. The frontend
    // populates it from the most recent assistant message's kind / applied
    // when that kind was no_results or soft_error.
    const rawRecoveryContext: {
      last_kind?: ResponseKind
      last_applied?: AppliedSearch | null
      user_role?: string | null
    } | undefined = body?.recovery_context

    // Adversarial-review fix: client-supplied recovery_context fields are NOT
    // trusted verbatim. We:
    //   1. Whitelist user_role against the known role set (else null).
    //   2. Sanitize role_summary by stripping HTML tags and capping length
    //      (defense-in-depth; today React escapes text, but a future
    //      markdown renderer would not).
    // This prevents telemetry pollution from spoofed roles and prevents raw
    // markup from showing up in user-visible copy.
    const ALLOWED_ROLES = new Set(['player', 'coach', 'club', 'brand', 'umpire'])
    const safeUserRole: string | null =
      rawRecoveryContext?.user_role && ALLOWED_ROLES.has(rawRecoveryContext.user_role)
        ? rawRecoveryContext.user_role
        : null
    function sanitizeRoleSummary(s: string | undefined | null): string | null {
      if (!s || typeof s !== 'string') return null
      // Strip tags until nothing changes ("<scr<x>ipt" can't reassemble), then
      // drop any stray angle bracket (CodeQL js/incomplete-multi-character-sanitization).
      let stripped = s
      for (let prev = ''; prev !== stripped;) { prev = stripped; stripped = stripped.replace(/<[^>]*>/g, '') }
      const cleaned = stripped.replace(/[<>]/g, '').replace(/[\r\n]/g, ' ').trim()
      if (cleaned.length === 0 || cleaned.length > 80) return null
      return cleaned
    }
    const safeLastApplied: AppliedSearch | null = rawRecoveryContext?.last_applied
      ? {
          ...rawRecoveryContext.last_applied,
          role_summary: sanitizeRoleSummary(rawRecoveryContext.last_applied.role_summary) ?? '',
        }
      : null
    const recoveryContext = rawRecoveryContext
      ? {
          last_kind: rawRecoveryContext.last_kind,
          last_applied: safeLastApplied,
          user_role: safeUserRole,
        }
      : undefined

    if (!query || typeof query !== 'string') {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing or empty query' }),
        { status: 400, headers: { ...headers, 'Content-Type': 'application/json' } }
      )
    }

    if (query.length > 500) {
      return new Response(
        JSON.stringify({ success: false, error: 'Query too long (max 500 characters)' }),
        { status: 400, headers: { ...headers, 'Content-Type': 'application/json' } }
      )
    }

    // ── Daily question cap (founder ruling 2026-10-03) ─────────────────
    // 30 questions per member per UTC day, counted from ai_usage_log before
    // any LLM call, on EVERY request. The only exception is a "Show more"
    // continuation (offset > 0) of an answer this member got for the very
    // same question in the last CONTINUATION_WINDOW_MINUTES (looked up in
    // discovery_events): that pages an answer already given. The RPC failing
    // never blocks anyone (fail-open, reported). Response contract: HTTP 200
    // with `kind: 'cap_reached'`; the client renders the limit card.
    let isContinuation = false
    if (requestedOffset > 0) {
      const since = new Date(Date.now() - CONTINUATION_WINDOW_MINUTES * 60_000).toISOString()
      const { data: prior, error: priorErr } = await adminClient
        .from('discovery_events')
        .select('id')
        .eq('user_id', user.id)
        .eq('query_text', query)
        .gte('created_at', since)
        .limit(1)
      if (priorErr) {
        captureException(new Error(`continuation lookup failed: ${priorErr.message}`), {
          functionName: 'nl-search', correlationId, extra: { phase: 'daily_cap' },
        })
      }
      isContinuation = !priorErr && (prior ?? []).length > 0
    }
    if (!isContinuation) {
      const cap = await aiQuestionCapReached(adminClient, user.id, AI_DAILY_QUESTION_CAP)
      if (cap.error) {
        captureException(new Error(`ai_questions_today failed: ${cap.error}`), {
          functionName: 'nl-search', correlationId, extra: { phase: 'daily_cap' },
        })
      }
      if (cap.reached) {
        return new Response(JSON.stringify({
          success: true,
          data: [],
          total: 0,
          has_more: false,
          parsed_filters: null,
          summary: null,
          applied: null,
          kind: 'cap_reached' as ResponseKind,
          ai_message: "You've reached today's limit. Try again tomorrow.",
          suggested_actions: [] as SuggestedAction[],
        }), { status: 200, headers: { ...headers, 'Content-Type': 'application/json' } })
      }
    }

    // ── D5.2 · refine a role's suggestions (founder ruling 2026-10-04) ──
    // Separate, self-contained path: reads ONLY the role's stored top 5
    // through get_role_suggestions with the CALLER's JWT (the RPC answers the
    // role's publisher only and re-applies every people fence), asks the LLM
    // to filter / re-order them on their public profile facts, logs the cost
    // to ai_usage_log and counts toward the same daily cap (checked above).
    if (body?.mode === REFINE_MODE) {
      return await handleRoleSuggestionsRefine({
        userClient, adminClient, userId: user.id, opportunityId: body?.opportunity_id,
        question: query, history, llmProvider, correlationId, headers,
      })
    }

    // ── Role questions (Hockia AI sheet opened on a role, handoff B3/B4) ──
    // One open role + the asker's own facts; counts toward the daily cap
    // (checked above) because usage is logged as nl-search.
    if (body?.mode === ROLE_ASK_MODE) {
      return await handleRoleAsk({ adminClient, userId: user.id, opportunityId: body?.opportunity_id, question: query, history, correlationId, headers })
    }

    // ── Applicants summary for the role's publisher (handoff C3, ruling 2026-10-18) ──
    if (body?.mode === SUMMARY_MODE) {
      return await handleApplicantsSummary({ adminClient, userId: user.id, opportunityId: body?.opportunity_id, applicants: body?.applicants, correlationId, headers })
    }

    // All prerequisites validated — record state so the catch block can
    // attempt a keyword fallback if the LLM call fails downstream.
    pendingAdminClient = adminClient
    pendingUserId = user.id
    pendingQuery = query
    pendingOffset = requestedOffset
    pendingIsRepeatSoftError = recoveryContext?.last_kind === 'soft_error'

    // ── Phase 1A force-soft-error debug (PR-4, staging-only) ───────────
    // Lets the QA spec render <SoftErrorCard /> on the live UI without
    // having to actually break the LLM. Default-deny: debug is allowed
    // ONLY when an explicit staging signal is present.
    //
    //   1. SUPABASE_URL contains the staging project ref, OR
    //   2. SENTRY_ENVIRONMENT is explicitly "staging" or "development"
    //
    // If neither signal is present (env misconfigured, fresh prod project,
    // anything ambiguous), debug is OFF. PUBLIC_SITE_URL is checked only as
    // a hard *production* gate — if it ever matches inhockia.com, debug is
    // forced off regardless of the other signals.
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
    const sentryEnv = (Deno.env.get('SENTRY_ENVIRONMENT') ?? '').toLowerCase()
    const publicSiteUrl = Deno.env.get('PUBLIC_SITE_URL') ?? ''
    const isProductionSignal =
      publicSiteUrl.includes('inhockia.com') ||
      sentryEnv === 'production' ||
      supabaseUrl.includes('xtertgftujnebubxgqit') // hard-coded prod ref
    const isStagingSignal =
      supabaseUrl.includes('ivjkdaylalhsteyyclvl') || // hard-coded staging ref
      sentryEnv === 'staging' ||
      sentryEnv === 'development'
    const debugAllowed = isStagingSignal && !isProductionSignal
    if (debugAllowed && query === '__force_soft_error') {
      const isRepeat = recoveryContext?.last_kind === 'soft_error'
      const softErrorActions = isRepeat ? getRepeatedSoftErrorActions() : getSoftErrorActions()
      const softErrorMessage = isRepeat
        ? "That still didn't go through. Let's try a simpler path."
        : "I had trouble completing that search. Want to try again or broaden it?"
      fireAndForget(logDiscoveryEvent(adminClient, {
        user_id: user.id,
        role: recoveryContext?.user_role ?? null,
        query_text: query,
        intent: 'error',
        parsed_filters: { _meta: { kind: 'soft_error', error_phase: 'force_debug', repeated: isRepeat, suggested_actions_count: softErrorActions.length } } as any,
        result_count: 0,
        has_qualitative: false,
        llm_provider: llmProvider,
        response_time_ms: Date.now() - startTime,
        error_message: 'force_soft_error debug query',
        prompt_tokens: 0,
        completion_tokens: 0,
        cached_tokens: 0,
        prompt_version: PROMPT_VERSION,
        fallback_used: false,
        retry_count: 0,
      }))
      return new Response(
        JSON.stringify({
          success: true,
          data: [],
          total: 0,
          has_more: false,
          parsed_filters: null,
          summary: null,
          ai_message: softErrorMessage,
          kind: 'soft_error' as ResponseKind,
          applied: null,
          suggested_actions: softErrorActions,
        }),
        { status: 200, headers: { ...headers, 'Content-Type': 'application/json' } }
      )
    }

    // ── Phase 1A recovery short-circuit (PR-3) ─────────────────────────
    // When the previous turn was no_results or soft_error AND the new query
    // is a recovery-shaped follow-up ("what should I do?", "so what now?",
    // "ok"), bypass the LLM entirely and return a deterministic recovery
    // response with chips tailored to the failed search context. Cost ~0
    // tokens, ~50ms response.
    //
    // Both conditions required: just having recovery_context isn't enough
    // (the user might be asking a substantive new question), and the query
    // shape alone isn't enough either (without a prior failure we don't
    // know what to recover from).
    const RECOVERY_KINDS: ResponseKind[] = ['no_results', 'soft_error']
    if (
      recoveryContext?.last_kind &&
      RECOVERY_KINDS.includes(recoveryContext.last_kind) &&
      detectRecoveryQuery(query)
    ) {
      const lastApplied = recoveryContext.last_applied ?? null
      const recoveryRole = recoveryContext.user_role ?? null
      const recoveryActions = getRecoveryActions(lastApplied, recoveryRole)
      const recoveryMessage = lastApplied?.role_summary
        ? `Since the ${lastApplied.role_summary} search didn't find anything, here are the next angles to try:`
        : "Let's try a different angle. Pick one of these to keep going:"

      const recoveryMeta = {
        _meta: {
          kind: 'no_results' as ResponseKind,
          recovery_short_circuit: true,
          recovery_from_kind: recoveryContext.last_kind,
          applied_role_summary: lastApplied?.role_summary ?? null,
          suggested_actions_count: recoveryActions.length,
        },
      }
      fireAndForget(logDiscoveryEvent(adminClient, {
        user_id: user.id,
        role: recoveryRole,
        query_text: query,
        intent: 'recovery_redirect',
        parsed_filters: recoveryMeta as any,
        result_count: 0,
        has_qualitative: false,
        llm_provider: llmProvider,
        response_time_ms: Date.now() - startTime,
        error_message: null,
        prompt_tokens: 0,
        completion_tokens: 0,
        cached_tokens: 0,
        prompt_version: PROMPT_VERSION,
        fallback_used: false,
        retry_count: 0,
      }))

      return new Response(
        JSON.stringify({
          success: true,
          data: [],
          total: 0,
          has_more: false,
          parsed_filters: null,
          summary: null,
          ai_message: recoveryMessage,
          // Render as a no_results card on the frontend — same component,
          // chips drawn from getRecoveryActions (rotated lead vs the
          // original no_results so the user sees a fresh first option).
          kind: 'no_results' as ResponseKind,
          applied: lastApplied,
          suggested_actions: recoveryActions,
        }),
        { status: 200, headers: { ...headers, 'Content-Type': 'application/json' } }
      )
    }

    // ── Phase 1A clarifying-question short-circuit (PR-4) ──────────────
    // Vague queries like "Find people" / "Show me options" / "Any
    // recommendations?" need a focused 4-option pill row, not a generic
    // LLM paragraph or a fallthrough that searches all 4 roles. Detector
    // is tight (long-form queries belong to the LLM); when it fires we
    // bypass the LLM entirely and ship clarifying_options directly.
    //
    // Note: detector requires a recoveryContext.user_role for role-aware
    // options. If user_role is missing we fall back to generic option set.
    const clarifyingNeed = detectClarifyingNeed(query, recoveryContext?.user_role ?? null)
    if (clarifyingNeed) {
      const clarifyingMeta = {
        _meta: {
          kind: 'clarifying_question' as ResponseKind,
          clarifying_short_circuit: true,
          options_count: clarifyingNeed.options.length,
        },
      }
      fireAndForget(logDiscoveryEvent(adminClient, {
        user_id: user.id,
        role: recoveryContext?.user_role ?? null,
        query_text: query,
        intent: 'clarifying_redirect',
        parsed_filters: clarifyingMeta as any,
        result_count: 0,
        has_qualitative: false,
        llm_provider: llmProvider,
        response_time_ms: Date.now() - startTime,
        error_message: null,
        prompt_tokens: 0,
        completion_tokens: 0,
        cached_tokens: 0,
        prompt_version: PROMPT_VERSION,
        fallback_used: false,
        retry_count: 0,
      }))

      return new Response(
        JSON.stringify({
          success: true,
          data: [],
          total: 0,
          has_more: false,
          parsed_filters: null,
          summary: null,
          ai_message: clarifyingNeed.message,
          kind: 'clarifying_question' as ResponseKind,
          applied: null,
          // Frontend's <ClarifyingQuestionCard /> reads clarifying_options.
          // suggested_actions is empty — the question's options are the chips.
          suggested_actions: [] as SuggestedAction[],
          clarifying_options: clarifyingNeed.options as ClarifyingOption[],
        }),
        { status: 200, headers: { ...headers, 'Content-Type': 'application/json' } }
      )
    }

    // ── Phase 0 intent routing ─────────────────────────────────────────
    // Deterministic keyword router runs BEFORE the LLM. For HIGH-confidence
    // queries (e.g. "find clubs for me"), the backend will ENFORCE the
    // entity type after the LLM call, regardless of what the LLM extracts —
    // this fixes the "asked for clubs, got mixed players/coaches/clubs/brands"
    // bug. The hint is also passed to the LLM as a system-prompt nudge so
    // it filters and writes its message accordingly.
    step('profile', 'Reading your profile')
    const intent: RoutedIntent = classifyEntityType(query)
    pendingIntentEntityType = intent.entity_type

    // ── Fetch user context for LLM ─────────────────────────────────────
    // Phase 1 personalization: pull a richer slice of the user's own profile
    // (still public/visible-to-self data only — no DMs, admin notes, or
    // private settings) so the LLM can answer "who am I?" / "what should I
    // improve?" / role-specific next-action questions without inventing data.
    let userContext: UserContext | undefined

    try {
      // NOTE — eu_passport is NOT a column on profiles. discover_profiles
      // computes it dynamically when filtering, but does NOT return it in
      // result rows. We mirror that derivation below using EU_PASSPORT_CODES
      // (declared at module scope so the shortlist builder can reuse it).
      const { data: userProfile, error: profileFetchError } = await adminClient
        .from('profiles')
        .select(`
          role, full_name, gender, position, secondary_position,
          playing_category, coaching_categories, umpiring_categories,
          date_of_birth,
          base_city, base_country_id,
          nationality_country_id, nationality2_country_id,
          current_club, current_world_club_id,
          open_to_play, open_to_coach, open_to_opportunities,
          bio, avatar_url, highlight_video_url,
          coach_specialization, coach_specialization_custom,
          womens_league_division, mens_league_division,
          onboarding_completed
        `)
        .eq('id', user.id)
        .single()

      // Surface schema-level fetch errors so a stale SELECT (e.g. column
      // renamed/dropped) doesn't silently nuke the entire personalization
      // context — the catch below would swallow it and the LLM would fall
      // back to generic answers with no signal.
      if (profileFetchError) {
        captureException(profileFetchError, {
          functionName: 'nl-search',
          correlationId,
          extra: { phase: 'user-context-profile-select' },
        })
      }

      if (userProfile) {
        const countryIds = [
          userProfile.base_country_id,
          userProfile.nationality_country_id,
          userProfile.nationality2_country_id,
        ].filter((id): id is number => id != null)

        // Role-specific aggregate fetches run in parallel with country/club
        // resolution. Each is null-safe; failures degrade to 0/null rather
        // than blocking the whole user-context build.
        const [
          countriesRes,
          clubRes,
          friendCountRes,
          referenceCountRes,
          careerCountRes,
          galleryCountRes,
          // Club-only — empty rows when role !== 'club'
          openVacanciesRes,
          pendingApplicationsRes,
          // Brand-only — null when role !== 'brand'
          brandRes,
        ] = await Promise.all([
          countryIds.length > 0
            ? adminClient.from('countries').select('id, name, code').in('id', countryIds)
            : Promise.resolve({ data: [] }),
          userProfile.current_world_club_id
            ? adminClient
                .from('world_clubs')
                .select(`
                  club_name,
                  men_league:world_leagues!world_clubs_men_league_id_fkey(name),
                  women_league:world_leagues!world_clubs_women_league_id_fkey(name),
                  country:countries!world_clubs_country_id_fkey(name)
                `)
                .eq('id', userProfile.current_world_club_id)
                .single()
            : Promise.resolve({ data: null }),
          // Friendships: count rows where the user is on either side and accepted
          adminClient
            .from('profile_friendships')
            .select('id', { count: 'exact', head: true })
            .or(`user_one.eq.${user.id},user_two.eq.${user.id}`)
            .eq('status', 'accepted'),
          // References — accepted endorsements the user has RECEIVED.
          // In profile_references the schema is requester_id = the endorsee
          // (subject of the endorsement), reference_id = the endorser. So we
          // filter on requester_id to match the "references received" semantic
          // exposed everywhere else (discover_profiles.accepted_reference_count,
          // BrandProfilePage breadcrumb counts, etc.).
          adminClient
            .from('profile_references')
            .select('id', { count: 'exact', head: true })
            .eq('requester_id', user.id)
            .eq('status', 'accepted'),
          // Career history entries the user has added
          adminClient
            .from('career_history')
            .select('id', { count: 'exact', head: true })
            .eq('user_id', user.id),
          // Gallery photos the user has uploaded
          adminClient
            .from('gallery_photos')
            .select('id', { count: 'exact', head: true })
            .eq('user_id', user.id),
          // Club-specific: open vacancies posted by this club
          userProfile.role === 'club'
            ? adminClient
                .from('opportunities')
                .select('id', { count: 'exact', head: true })
                .eq('club_id', user.id)
                .eq('status', 'open')
            : Promise.resolve({ count: 0 }),
          // Club-specific: pending applications across this club's vacancies.
          // Inner-join filter on opportunities.club_id keeps this in one round
          // trip without a dedicated RPC.
          userProfile.role === 'club'
            ? adminClient
                .from('opportunity_applications')
                .select('id, opportunities!inner(club_id)', { count: 'exact', head: true })
                .eq('opportunities.club_id', user.id)
                .eq('status', 'pending')
            : Promise.resolve({ count: 0 }),
          // Brand-specific: this user's owned brand record
          userProfile.role === 'brand'
            ? adminClient
                .from('brands')
                .select('id, category, is_verified')
                .eq('profile_id', user.id)
                .is('deleted_at', null)
                .single()
            : Promise.resolve({ data: null }),
        ])

        const countryMap = new Map(
          ((countriesRes.data || []) as any[]).map((c: any) => [c.id, c.name])
        )

        // EU passport eligibility — mirror discover_profiles' derivation from
        // nationality codes. Uses the module-level EU_PASSPORT_CODES set
        // (single source of truth for both the user-context build below and
        // the per-row shortlist build later).
        const codeForId = new Map(
          ((countriesRes.data || []) as any[]).map((c: any) => [c.id, c.code])
        )
        const euPassport =
          (userProfile.nationality_country_id !== null && EU_PASSPORT_CODES.has(codeForId.get(userProfile.nationality_country_id))) ||
          (userProfile.nationality2_country_id !== null && EU_PASSPORT_CODES.has(codeForId.get(userProfile.nationality2_country_id)))

        const club = clubRes.data as any
        let currentLeague: string | null = null
        let leagueCountry: string | null = null
        if (club) {
          // Phase 3e — derive league from playing_category. Women + Girls
          // map to women's league family; Men + Boys to men's; Mixed
          // defaults to women's first then men's. Falls back to legacy
          // gender if the category isn't set yet (existing rows that
          // skipped the migration window).
          const cat = userProfile.playing_category as string | null
          const useWomensLeague = cat
            ? (cat === 'adult_women' || cat === 'girls' || cat === 'mixed')
            : userProfile.gender === 'Women'
          currentLeague = useWomensLeague
            ? club.women_league?.name || club.men_league?.name || null
            : club.men_league?.name || club.women_league?.name || null
          leagueCountry = club.country?.name || null
        }

        // Brand product/post counts — only fetched when a brand row exists.
        // Done after the parallel batch so we know the brand id; small extra
        // round-trip but only on brand sessions.
        let brandProductCount = 0
        let brandPostCount = 0
        const brandRow = (brandRes as any)?.data as any
        if (brandRow?.id) {
          const [productsRes, postsRes] = await Promise.all([
            adminClient
              .from('brand_products')
              .select('id', { count: 'exact', head: true })
              .eq('brand_id', brandRow.id)
              .is('deleted_at', null),
            adminClient
              .from('brand_posts')
              .select('id', { count: 'exact', head: true })
              .eq('brand_id', brandRow.id)
              .is('deleted_at', null),
          ])
          brandProductCount = (productsRes as any)?.count || 0
          brandPostCount = (postsRes as any)?.count || 0
        }

        // Compute age from date_of_birth (years only — no exact date sent to LLM)
        let age: number | null = null
        if (userProfile.date_of_birth) {
          const dob = new Date(userProfile.date_of_birth)
          const now = new Date()
          age = now.getFullYear() - dob.getFullYear()
          const m = now.getMonth() - dob.getMonth()
          if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) age -= 1
        }

        // Truncate bio to a single line, max 200 chars, only if it has real content
        const bioText = (userProfile.bio || '').trim()
        const truncatedBio = bioText.length > 0
          ? (bioText.length > 200 ? bioText.slice(0, 197) + '...' : bioText).replace(/\s+/g, ' ')
          : null

        const hasAvatar = !!userProfile.avatar_url
        const hasBio = !!truncatedBio
        const hasHighlightVideo = !!userProfile.highlight_video_url
        const friendCount = (friendCountRes as any)?.count || 0
        const referenceCount = (referenceCountRes as any)?.count || 0
        const careerCount = (careerCountRes as any)?.count || 0
        const galleryCount = (galleryCountRes as any)?.count || 0

        // Compute role-specific completion + missing-fields list. This is the
        // single source of truth that the LLM uses for "what should I improve"
        // answers (see SYSTEM_PROMPT). Adding a field here surfaces it in
        // the AI's suggestions; keep entries actionable and user-controllable.
        const missingFields: string[] = []
        let totalCriteria = 0
        let metCriteria = 0

        // Universal criteria (every role)
        const universal = [
          { key: 'avatar', met: hasAvatar, label: 'profile photo' },
          { key: 'bio', met: hasBio, label: 'bio' },
          { key: 'base_location', met: !!userProfile.base_city || !!userProfile.base_country_id, label: 'base location' },
          { key: 'onboarding', met: userProfile.onboarding_completed === true, label: 'onboarding (complete sign-up flow)' },
        ]
        for (const c of universal) {
          totalCriteria++
          if (c.met) metCriteria++
          else missingFields.push(c.label)
        }

        // Role-specific criteria
        if (userProfile.role === 'player') {
          const playerCriteria = [
            { met: !!userProfile.position, label: 'primary position' },
            { met: !!userProfile.playing_category, label: 'playing category' },
            { met: !!userProfile.date_of_birth, label: 'date of birth' },
            { met: !!userProfile.nationality_country_id, label: 'nationality' },
            { met: hasHighlightVideo, label: 'highlight video' },
            { met: careerCount > 0, label: 'career history (clubs you\'ve played for)' },
            { met: galleryCount > 0, label: 'gallery photos' },
            { met: referenceCount > 0, label: 'verified references' },
            { met: userProfile.open_to_play || userProfile.open_to_opportunities || false, label: 'availability flag (open to play / opportunities)' },
          ]
          for (const c of playerCriteria) {
            totalCriteria++
            if (c.met) metCriteria++
            else missingFields.push(c.label)
          }
        } else if (userProfile.role === 'coach') {
          const spec = userProfile.coach_specialization_custom || userProfile.coach_specialization
          const coachCriteria = [
            { met: !!spec, label: 'coaching specialization' },
            { met: careerCount > 0, label: 'career history (clubs you\'ve coached at)' },
            { met: referenceCount > 0, label: 'verified references' },
            { met: userProfile.open_to_coach || userProfile.open_to_opportunities || false, label: 'availability flag (open to coach / opportunities)' },
          ]
          for (const c of coachCriteria) {
            totalCriteria++
            if (c.met) metCriteria++
            else missingFields.push(c.label)
          }
        } else if (userProfile.role === 'club') {
          const openVacancyCount = (openVacanciesRes as any)?.count || 0
          const clubCriteria = [
            { met: openVacancyCount > 0, label: 'open opportunities (post a vacancy to attract players/coaches)' },
          ]
          for (const c of clubCriteria) {
            totalCriteria++
            if (c.met) metCriteria++
            else missingFields.push(c.label)
          }
        } else if (userProfile.role === 'brand') {
          const brandCriteria = [
            { met: !!brandRow?.category, label: 'brand category' },
            { met: brandProductCount > 0, label: 'products (add at least one product to the Marketplace)' },
            { met: brandPostCount > 0, label: 'brand posts (share an update)' },
          ]
          for (const c of brandCriteria) {
            totalCriteria++
            if (c.met) metCriteria++
            else missingFields.push(c.label)
          }
        }

        const profileCompletionPct = totalCriteria > 0
          ? Math.round((metCriteria / totalCriteria) * 100)
          : 0

        step('profile', 'Read your profile', 'done')
        step('understand', 'Understanding your question')
        userContext = {
          role: userProfile.role,
          full_name: userProfile.full_name,
          gender: userProfile.gender,
          // Phase 3e — hockey-category context flows into the LLM prompt.
          playing_category: userProfile.playing_category as string | null,
          coaching_categories: userProfile.coaching_categories as string[] | null,
          umpiring_categories: userProfile.umpiring_categories as string[] | null,
          base_city: userProfile.base_city,
          base_country_name: countryMap.get(userProfile.base_country_id) || null,
          nationality_name: countryMap.get(userProfile.nationality_country_id) || null,
          nationality2_name: countryMap.get(userProfile.nationality2_country_id) || null,
          eu_passport: euPassport,
          position: userProfile.position,
          secondary_position: userProfile.secondary_position,
          age,
          has_highlight_video: hasHighlightVideo,
          coach_specialization: userProfile.coach_specialization,
          coach_specialization_custom: userProfile.coach_specialization_custom,
          current_club: club?.club_name || userProfile.current_club || null,
          current_league: currentLeague,
          league_country: leagueCountry,
          open_to_play: userProfile.open_to_play || false,
          open_to_coach: userProfile.open_to_coach || false,
          open_to_opportunities: userProfile.open_to_opportunities || false,
          bio: truncatedBio,
          onboarding_completed: userProfile.onboarding_completed === true,
          has_avatar: hasAvatar,
          has_bio: hasBio,
          has_career_entry: careerCount > 0,
          has_gallery_photo: galleryCount > 0,
          accepted_friend_count: friendCount,
          accepted_reference_count: referenceCount,
          career_entry_count: careerCount,
          // Club-specific
          open_vacancy_count: userProfile.role === 'club' ? ((openVacanciesRes as any)?.count || 0) : undefined,
          pending_application_count: userProfile.role === 'club' ? ((pendingApplicationsRes as any)?.count || 0) : undefined,
          // Team rosters — denormalized league/division names entered by
          // the club via the dashboard league selector. Either can be
          // null (e.g. women-only clubs leave mens_league_division null).
          womens_team_league: userProfile.role === 'club' ? (userProfile.womens_league_division as string | null) : undefined,
          mens_team_league: userProfile.role === 'club' ? (userProfile.mens_league_division as string | null) : undefined,
          // Brand-specific
          brand_category: userProfile.role === 'brand' ? (brandRow?.category || null) : undefined,
          brand_product_count: userProfile.role === 'brand' ? brandProductCount : undefined,
          brand_post_count: userProfile.role === 'brand' ? brandPostCount : undefined,
          brand_is_verified: userProfile.role === 'brand' ? !!brandRow?.is_verified : undefined,
          // Computed
          profile_completion_pct: profileCompletionPct,
          missing_fields: missingFields,
        }

        // Private goal (founder 2026-10-30), unless the member removed it from
        // this chat with the context chip's ✕ (use_goal: false). A failed read
        // just leaves it out.
        if (body?.use_goal !== false) {
          // member_goals is newer than the generated Database types.
          const { data: goalRow } = await (adminClient as SupabaseClient<any, any, any>)
            .from('member_goals')
            .select('options, other_text')
            .eq('profile_id', user.id)
            .maybeSingle()
          const goal = goalRow as { options?: string[] | null; other_text?: string | null } | null
          userContext.goal = goalSummary(goal?.options, goal?.other_text, currentAiLanguage())
        }
        // The screen the sheet was opened on (slice 5). Allowlisted; old clients send none.
        userContext.screen = parseScreenKind(body?.screen)
      }
    } catch (ctxError) {
      // Non-fatal: AI works generically without user context
      captureException(ctxError, { functionName: 'nl-search', correlationId, extra: { note: 'user-context-fetch' } })
    }

    pendingUserRole = userContext?.role ?? null

    // ── Candidate role search ──────────────────────────────────────────
    // A player (or a coach looking for work) asking for ROLES — "clubs
    // looking for a midfielder in Europe", "open roles for me" — gets the
    // open opportunities they can apply to. The keyword router above reads
    // those as people searches (right for a recruiter, wrong for a
    // candidate), so re-route once the viewer's role is known.
    if (userContext && (userContext.role === 'player' || userContext.role === 'coach')) {
      const viewerIntent = routeForViewer(intent, query, userContext.role)
      if (viewerIntent.entity_type === 'opportunities' && viewerIntent.confidence === 'high') {
        pendingIntentEntityType = 'opportunities'
        return handleCandidateOpportunitySearch({
          adminClient,
          userId: user.id,
          query,
          userContext,
          routed: viewerIntent,
          originalEntityType: intent.entity_type,
          llmProvider,
          startTime,
          correlationId,
          headers,
        })
      }
    }

    // ── Phase 0 canned responses ───────────────────────────────────────
    // Opportunities and products are not yet searchable by the AI (Phase 1).
    // Rather than sending the query to the LLM and risking a mixed-profile
    // result, return a clear, role-aware message immediately. This costs
    // ~0 LLM tokens and ~0ms LLM latency.
    if (intent.confidence === 'high' && (intent.entity_type === 'opportunities' || intent.entity_type === 'products')) {
      const oppSuffix = userContext?.role === 'player'
        ? '. They are filtered for players by default.'
        : userContext?.role === 'coach'
          ? '. Switch the filter to coaching roles in the page header.'
          : '.'
      const productSuffix = userContext?.role === 'brand'
        ? '. You can also add your own products from the brand dashboard.'
        : '.'
      const cannedMessage = intent.entity_type === 'opportunities'
        ? `Searching opportunities through Hockia AI is rolling out next. For now you can browse all open opportunities at /opportunities${oppSuffix}`
        : `Browsing products through Hockia AI is rolling out next. For now visit the Marketplace at /marketplace to see what brands have posted${productSuffix}`
      fireAndForget(logDiscoveryEvent(adminClient, {
        user_id: user.id,
        role: userContext?.role ?? null,
        query_text: query,
        intent: 'canned_redirect',
        parsed_filters: { _meta: { entity_type: intent.entity_type, confidence: intent.confidence, filter_source: 'keyword', signals: intent.matched_signals } } as any,
        result_count: 0,
        has_qualitative: false,
        llm_provider: llmProvider,
        response_time_ms: Date.now() - startTime,
        error_message: null,
        prompt_tokens: 0,
        completion_tokens: 0,
        cached_tokens: 0,
        prompt_version: PROMPT_VERSION,
        fallback_used: false,
        retry_count: 0,
      }))
      return new Response(
        JSON.stringify({
          success: true,
          data: [],
          total: 0,
          has_more: false,
          parsed_filters: null,
          summary: null,
          ai_message: cannedMessage,
          // Phase 1A envelope additions (PR-1, additive only).
          kind: 'canned_redirect' as ResponseKind,
          applied: null,
          suggested_actions: [] as SuggestedAction[],
        }),
        { status: 200, headers: { ...headers, 'Content-Type': 'application/json' } }
      )
    }

    // ── Phase 5 — opportunity-owner recommendations ────────────────────
    // Clubs and coaches asking about their own pipeline get a real
    // recommendation from their applicants, not a generic deflection.
    // Non-owners (or queries with no actual owned opportunities) fall
    // through to normal search.
    // Opened from an opening's applicants screen (applicants_context): a
    // people question is answered from that opening's applicants first,
    // with "Search all of Hockia" one tap away (founder ruling 2026-11-30).
    const applicantsContextId = typeof body?.applicants_context?.opportunity_id === 'string'
      ? body.applicants_context.opportunity_id as string
      : null
    const ownerRoleForScope = userContext?.role
    if (applicantsContextId && (ownerRoleForScope === 'club' || ownerRoleForScope === 'coach')
        && shouldScopeToApplicants({ query, entityType: intent.entity_type })) {
      const { data: owned } = await adminClient.from('opportunities').select('id')
        .eq('id', applicantsContextId).eq('club_id', user.id).eq('status', 'open').maybeSingle()
      if (owned) {
        return handleOwnApplicantsIntent({
          adminClient,
          userId: user.id,
          query,
          userContext,
          llmProvider,
          startTime,
          correlationId,
          headers,
          scopeOpportunityId: applicantsContextId,
        })
      }
    }

    if (intent.confidence === 'high' && intent.entity_type === 'own_applicants') {
      const ownerRole = userContext?.role
      if (ownerRole === 'club' || ownerRole === 'coach') {
        return handleOwnApplicantsIntent({
          adminClient,
          userId: user.id,
          query,
          userContext,
          llmProvider,
          startTime,
          correlationId,
          headers,
        })
      }
      // else: fall through to normal LLM search.
    }

    // ── Platform help ("how do I use HOCKIA?") ─────────────────────────
    // Feature / how-to questions route here via the platform_help intent.
    // We answer with a short role-aware explanation + one CTA, instead of
    // sending the query down the profile-search path (which would either
    // return mixed profiles or a canned redirect). Needs userContext for
    // role-awareness; without it we fall through to the normal LLM flow.
    if (intent.entity_type === 'platform_help' && userContext) {
      try {
        step('understand', 'Understanding your question', 'done')
        step('help', 'Looking up how Hockia works')
        const { result: helpResult, meta: helpMeta } = await answerPlatformHelp({
          userQuery: query,
          userContext,
        })
        const cta = resolveFeatureCta(helpResult.feature_key, userContext.role)
        fireAndForget(logDiscoveryEvent(adminClient, {
          user_id: user.id,
          role: userContext.role,
          query_text: query,
          intent: 'platform_help',
          parsed_filters: { _meta: {
            entity_type: 'platform_help',
            confidence: intent.confidence,
            filter_source: 'keyword',
            signals: intent.matched_signals,
            feature_key: helpResult.feature_key,
            has_cta: !!cta,
            kind: 'canned_redirect',
          } } as any,
          result_count: 0,
          has_qualitative: false,
          llm_provider: llmProvider,
          response_time_ms: Date.now() - startTime,
          error_message: null,
          prompt_tokens: helpMeta.usage?.prompt_tokens ?? null,
          completion_tokens: helpMeta.usage?.completion_tokens ?? null,
          cached_tokens: helpMeta.usage?.cached_tokens ?? null,
          prompt_version: PROMPT_VERSION,
          fallback_used: false,
          retry_count: helpMeta.retry_count,
        }))
        return new Response(
          JSON.stringify({
            success: true,
            data: [],
            total: 0,
            has_more: false,
            parsed_filters: null,
            summary: null,
            ai_message: scrubInternalValues(helpResult.answer),
            // Reuses the canned_redirect kind — CannedRedirectCard renders
            // the message + the explicit `cta` button.
            kind: 'canned_redirect' as ResponseKind,
            applied: null,
            suggested_actions: [] as SuggestedAction[],
            cta,
          }),
          { status: 200, headers: { ...headers, 'Content-Type': 'application/json' } }
        )
      } catch (err) {
        // LLM failure on the help path — don't hard-fail; fall through to
        // the normal flow so the user still gets an answer.
        captureException(err, {
          functionName: 'nl-search',
          correlationId,
          extra: { phase: 'platform_help' },
        })
      }
    }

    // ── LLM parsing ─────────────────────────────────────────────────────
    // Pass the intent hint so the LLM knows what entity type the user is
    // asking for. The hint is informational; the backend ENFORCES below
    // for HIGH-confidence intents regardless of the LLM's output.
    // The model call is the long wait (10 to 20 s on a full answer). After a
    // few seconds a second step shows, so the screen is not frozen on one
    // line. It is neutral on purpose: until the model answers nobody knows
    // whether this ends in a written answer or a search.
    const stopSlowStep = slowStep(PREPARING_STEP_MS, () => {
      step('understand', 'Understanding your question', 'done')
      step('prepare', 'Preparing your answer')
    })
    let parsed0: Awaited<ReturnType<typeof parseSearchQuery>>
    let preparing: boolean
    try {
      parsed0 = await parseSearchQuery(query, history, userContext, intent)
    } finally {
      preparing = stopSlowStep()
    }
    const { result: parseResult, meta: parseMeta } = parsed0
    step('understand', 'Understanding your question', 'done')

    // ── Phase 0 forced-search override ──────────────────────────────────
    // When the keyword router is HIGH confidence on a profile-entity type
    // AND the user used a search-imperative verb (find/show/look-for/etc.)
    // BUT the LLM still chose `respond`/`knowledge` instead of search_profiles,
    // the backend overrides and runs the search anyway. The LLM is not
    // allowed to opt out of searching when the user clearly asked for a
    // search.
    //
    // Safeguard: we require a search-imperative verb so that knowledge-style
    // queries like "tell me about defenders" don't accidentally get forced
    // into a profile search. Self-reflection / hockey-knowledge / greeting
    // intents are excluded by entity type.
    const PROFILE_ENTITIES = new Set(['clubs', 'players', 'coaches', 'brands', 'umpires'])
    const HAS_SEARCH_IMPERATIVE = /\b(find|show|look(ing)? for|recommend|search( for)?|browse|list|get me)\b/i.test(query)
    const llmSelectedTool: 'search' | 'conversation' | 'knowledge' | 'world_club_search' = parseResult.type
    let backendForcedSearch = false
    let forcedReason: string | null = null

    let llmResult = parseResult
    if (
      (parseResult.type === 'conversation' || parseResult.type === 'knowledge') &&
      intent.confidence === 'high' &&
      PROFILE_ENTITIES.has(intent.entity_type) &&
      HAS_SEARCH_IMPERATIVE
    ) {
      // Synthesize a search intent so the existing search path runs. The
      // LLM didn't extract any filters (it chose respond) so we hand off
      // to the backend's role enforcement + UserContext seeding for the
      // actual filtering. result_count + count phrase do the rest.
      llmResult = {
        type: 'search',
        filters: {} as ParsedFilters,
        message: '',
        include_qualitative: false,
      }
      backendForcedSearch = true
      forcedReason = `router=${intent.entity_type}/high + imperative present, but LLM chose ${parseResult.type}`
    }

    // "Searching profiles" is shown only when a search really runs: a
    // written answer never claims one (it used to flash at the end).
    if (llmResult.type !== 'conversation' && llmResult.type !== 'knowledge') {
      if (preparing) step('prepare', 'Preparing your answer', 'done')
      step('search', 'Searching profiles')
    }

    // ── Conversation or knowledge response (no search needed) ────────
    if (llmResult.type === 'conversation' || llmResult.type === 'knowledge') {
      // Phase 1A: emit role-aware action chips for self-advice and greetings.
      // Knowledge answers and other generic responses ship with no chips
      // (no clear next-action). Adding chips later is an opt-in change.
      let convoActions: SuggestedAction[] = []
      if (intent.entity_type === 'self_advice') {
        convoActions = getSelfAdviceActions(userContext?.role ?? null)
      } else if (intent.entity_type === 'greeting') {
        // Phase 4 audit P3-2: role-aware greeting chips so first contact has
        // a real menu, not just a single capability chip.
        convoActions = getGreetingActions(userContext?.role ?? null)
      }
      // No answer to show (empty, or cut at the output limit with nothing
      // complete to keep): a calm failure with Retry, never a normal answer.
      // soft_error is a kind every shipped client already draws.
      const answerFailed = llmResult.failed === true
      const convoKind: ResponseKind = answerFailed ? 'soft_error' : 'text'
      if (answerFailed) convoActions = getAnswerFailedActions()

      // Spanish written answers get one more pass before the member sees
      // them: a short review of the wording only (tú, no gender, no English
      // mid-sentence). It cannot fail the answer: on any doubt the draft is
      // shown. English answers and failed answers skip it.
      let convoMessage = llmResult.message
      let esReview: SpanishReview | null = null
      let esDraftIssues: { voseo: number; gendered: number } | null = null
      const reviewKey = Deno.env.get('ANTHROPIC_API_KEY')
      if (currentAiLanguage() === 'es' && !answerFailed && llmProvider === 'claude' && reviewKey && convoMessage.trim()) {
        esDraftIssues = countSpanishIssues(convoMessage)
        if (preparing) step('prepare', 'Preparing your answer', 'done')
        step('review', 'Reviewing your answer')
        esReview = await reviewSpanishAnswer(convoMessage, { apiKey: reviewKey, model: Deno.env.get('CLAUDE_MODEL') || 'claude-sonnet-4-6' })
        convoMessage = esReview.text
        if (esReview.outcome.startsWith('kept_draft')) {
          // Outcome and time only: never the member's text. The same outcome
          // is on the question's log row (es_review).
          console.warn(`[nl-search] Spanish review not applied: ${esReview.outcome} (${esReview.ms} ms)`)
        }
      }
      const esShownIssues = esReview ? countSpanishIssues(convoMessage) : null

      const convoMeta = {
        _meta: {
          router_entity_type: intent.entity_type,
          router_confidence: intent.confidence,
          router_signals: intent.matched_signals,
          llm_selected_tool: llmSelectedTool,
          backend_forced_search: false,
          // Phase 1A telemetry additions
          kind: convoKind,
          suggested_actions_count: convoActions.length,
          // The answer stopped at the output limit (kept in part, or failed).
          ...(llmResult.cut ? { answer_cut: true } : {}),
          ...(answerFailed ? { answer_failed: true } : {}),
          // Spanish review: what it did, how long it took, and the list-based
          // counts before and after (for measuring, never shown to anyone).
          ...(esReview && esDraftIssues && esShownIssues ? {
            es_review: esReview.outcome,
            es_review_ms: esReview.ms,
            es_voseo_draft: esDraftIssues.voseo,
            es_gendered_draft: esDraftIssues.gendered,
            es_voseo: esShownIssues.voseo,
            es_gendered: esShownIssues.gendered,
          } : {}),
        },
      }
      fireAndForget(logDiscoveryEvent(adminClient, {
        user_id: user.id,
        role: userContext?.role ?? null,
        query_text: query,
        intent: llmResult.type,
        parsed_filters: convoMeta as any,
        result_count: 0,
        has_qualitative: false,
        llm_provider: llmProvider,
        response_time_ms: Date.now() - startTime,
        error_message: null,
        // One usage row per question (the daily limit counts rows): the
        // review's tokens are added to the question's, not logged apart.
        prompt_tokens: sumTokens(parseMeta.usage?.prompt_tokens, esReview?.usage?.input_tokens),
        completion_tokens: sumTokens(parseMeta.usage?.completion_tokens, esReview?.usage?.output_tokens),
        cached_tokens: sumTokens(parseMeta.usage?.cached_tokens, esReview?.usage?.cached_tokens),
        prompt_version: PROMPT_VERSION,
        fallback_used: false,
        retry_count: parseMeta.retry_count,
      }))
      return new Response(
        JSON.stringify({
          success: true,
          data: [],
          total: 0,
          has_more: false,
          parsed_filters: null,
          summary: null,
          ai_message: scrubInternalValues(convoMessage),
          // Phase 1A envelope additions (PR-1, additive only).
          kind: convoKind,
          applied: null,
          suggested_actions: convoActions,
        }),
        { status: 200, headers: { ...headers, 'Content-Type': 'application/json' } }
      )
    }

    // ── Phase 4 MVP-B: World directory club search ──────────────────
    // The new search_world_clubs_directory tool routes here. We query
    // public.world_clubs directly (no RPC needed — the table is small
    // and the filters map cleanly to JS-builder calls). Results merge
    // into `data[]` with result_type='world_club' so the frontend can
    // render claimed and unclaimed clubs side-by-side.
    // ── International-experience guard (incident #2, 2026-07-23) ─────────
    // "Are there any Argentina selection national team in the app?" was
    // routed here and searched the CLUBS DIRECTORY (0 results). A national-
    // team query is a people query; coerce it back to profile search and let
    // the deterministic binding below build the representative-experience
    // filter. The router no longer scores NT phrases as club signals, but
    // the LLM can still pick this tool on its own — this guard is the fence.
    if (llmResult.type === 'world_club_search' && hasNationalTeamIntent(query)) {
      const coerced: SearchIntent = {
        type: 'search',
        filters: {
          roles: [entityTypeToRole(intent.entity_type) ?? 'player'],
          summary: llmResult.filters.summary,
        },
        message: '',
      }
      llmResult = coerced
    }

    if (llmResult.type === 'world_club_search') {
      const wcFilters = llmResult.filters

      // Resolve country names → IDs (same shape as the regular search path).
      let wcCountryIds: number[] | null = null
      if (wcFilters.country_names?.length) {
        const orConditions = wcFilters.country_names.map(n =>
          `name.ilike.%${n}%,common_name.ilike.%${n}%,nationality_name.ilike.%${n}%`
        ).join(',')
        const { data } = await adminClient.from('countries').select('id').or(orConditions)
        if (data?.length) wcCountryIds = data.map((c: any) => c.id)
      }

      // Set only when the directory search found nothing in the asked-for
      // place and was widened — drives the headline and the telemetry.
      let wcSoftening: { step: GeoSofteningStep; countryLabel: string | null } | null = null
      let wcRegionPeers: { regionLabel: string; countryIds: number[] } | null = null
      let wcCountryLabel: string | null = null

      // Resolve province names → IDs (optional).
      let wcProvinceIds: number[] | null = null
      if (wcFilters.province_names?.length) {
        const orConditions = wcFilters.province_names.map(p => `name.ilike.%${p}%`).join(',')
        const { data } = await adminClient.from('world_provinces').select('id').or(orConditions)
        if (data?.length) wcProvinceIds = data.map((p: any) => p.id)
      }

      // Resolve league names → IDs (optional). World_clubs has separate
      // men's and women's league columns; we match either.
      let wcLeagueIds: number[] | null = null
      if (wcFilters.league_names?.length) {
        const orConditions = wcFilters.league_names.map(l => `name.ilike.%${l}%`).join(',')
        const { data } = await adminClient.from('world_leagues').select('id').or(orConditions)
        if (data?.length) wcLeagueIds = data.map((l: any) => l.id)
      }

      // Build the query. Order: claimed first (clubs you can message inside
      // HOCKIA are most actionable), then alphabetic. Cap at 20 results so
      // the UI doesn't drown the user.
      let wcQuery = adminClient
        .from('world_clubs')
        .select(`
          id, club_name, avatar_url, is_claimed, claimed_profile_id,
          country:countries!world_clubs_country_id_fkey(id, name, code, flag_emoji),
          province:world_provinces!world_clubs_province_id_fkey(id, name, slug),
          men_league:world_leagues!world_clubs_men_league_id_fkey(id, name, tier),
          women_league:world_leagues!world_clubs_women_league_id_fkey(id, name, tier)
        `)
        .order('is_claimed', { ascending: false })
        .order('club_name', { ascending: true })
        // Respect an explicit count ("find me 5 clubs") — fall back to a
        // larger directory window when none is named, so the UI can still
        // show 3 + "Show all N".
        .limit(tryExtractCount(query) ?? 20)

      if (wcCountryIds) wcQuery = wcQuery.in('country_id', wcCountryIds)
      if (wcProvinceIds) wcQuery = wcQuery.in('province_id', wcProvinceIds)
      if (wcLeagueIds && wcLeagueIds.length > 0) {
        // Either league column is in the filter set.
        wcQuery = wcQuery.or(
          `men_league_id.in.(${wcLeagueIds.join(',')}),women_league_id.in.(${wcLeagueIds.join(',')})`
        )
      }
      if (wcFilters.text_query?.trim()) {
        wcQuery = wcQuery.ilike('club_name_normalized', `%${wcFilters.text_query.toLowerCase().trim()}%`)
      }
      if (wcFilters.claimed_only === true) {
        wcQuery = wcQuery.eq('is_claimed', true)
      }
      // Production audit fix — a club searching "clubs in Argentina" shouldn't
      // see itself in its own results. The world_club row that claims this
      // user's profile is excluded for club-role searchers.
      if (userContext?.role === 'club') {
        wcQuery = wcQuery.or(`claimed_profile_id.is.null,claimed_profile_id.neq.${user.id}`)
      }

      let { data: wcRows, error: wcErr } = await wcQuery
      if (wcErr) {
        captureException(wcErr, { functionName: 'nl-search', correlationId, extra: { phase: 'world_club_search' } })
      }

      // ── Geographic softening, directory edition ───────────────────────
      // Same rule as the profile search below: a geographic zero here is
      // usually true but useless. This is the branch "what clubs would suit
      // me?" actually lands on, so without it the headline case still shows
      // an empty grid. Widen province → country → region → worldwide,
      // stopping at the first rung that finds something.
      if (!wcErr && (wcRows?.length ?? 0) === 0) {
        const ladderScope = {
          countryIds: wcCountryIds?.length ? wcCountryIds : null,
          hasSubCountry: !!wcProvinceIds?.length,
        }
        if (wcCountryIds?.length) {
          const { data: searchedCountries } = await adminClient
            .from('countries').select('id, name, region').in('id', wcCountryIds)
          const regions = [...new Set(
            (searchedCountries ?? []).map((c) => c.region).filter((r): r is string => !!r),
          )]
          wcCountryLabel = (searchedCountries ?? []).map((c) => c.name).slice(0, 2).join(' / ') || null
          if (regions.length > 0) {
            const { data: peers } = await adminClient
              .from('countries').select('id').in('region', regions)
            if (peers?.length) {
              wcRegionPeers = { regionLabel: regions.join(' and '), countryIds: peers.map((c) => c.id) }
            }
          }
        }

        for (const rung of buildSofteningLadder(ladderScope, wcRegionPeers)) {
          // Rebuild from scratch: the non-geographic filters (league, name
          // text, self-exclusion) are re-applied verbatim, and ONLY the
          // geography moves.
          let retryQuery = adminClient
            .from('world_clubs')
            .select(`
              id, club_name, avatar_url, is_claimed, claimed_profile_id,
              country:countries!world_clubs_country_id_fkey(id, name, code, flag_emoji),
              province:world_provinces!world_clubs_province_id_fkey(id, name, slug),
              men_league:world_leagues!world_clubs_men_league_id_fkey(id, name, tier),
              women_league:world_leagues!world_clubs_women_league_id_fkey(id, name, tier)
            `)
            .order('is_claimed', { ascending: false })
            .order('club_name', { ascending: true })
            .limit(tryExtractCount(query) ?? 20)

          const retryCountryIds = rung.countryMode === 'none'
            ? null
            : rung.countryMode === 'region'
              ? (wcRegionPeers?.countryIds ?? null)
              : wcCountryIds
          if (retryCountryIds?.length) retryQuery = retryQuery.in('country_id', retryCountryIds)
          if (rung.keepSubCountry && wcProvinceIds) retryQuery = retryQuery.in('province_id', wcProvinceIds)
          if (wcLeagueIds && wcLeagueIds.length > 0) {
            retryQuery = retryQuery.or(
              `men_league_id.in.(${wcLeagueIds.join(',')}),women_league_id.in.(${wcLeagueIds.join(',')})`
            )
          }
          if (wcFilters.text_query?.trim()) {
            retryQuery = retryQuery.ilike('club_name_normalized', `%${wcFilters.text_query.toLowerCase().trim()}%`)
          }
          if (wcFilters.claimed_only === true) retryQuery = retryQuery.eq('is_claimed', true)
          if (userContext?.role === 'club') {
            retryQuery = retryQuery.or(`claimed_profile_id.is.null,claimed_profile_id.neq.${user.id}`)
          }

          const { data: retryRows, error: retryErr } = await retryQuery
          // A failed retry must never replace an honest zero with an error.
          if (retryErr) break
          if ((retryRows?.length ?? 0) > 0) {
            wcRows = retryRows
            wcSoftening = { step: rung.step, countryLabel: wcCountryLabel }
            break
          }
        }
      }

      // Map to a unified DiscoverResult-shaped row. The frontend switches
      // on result_type to render the world-club variant (no avatar pills,
      // claimed/unclaimed badge, navigates to /world/... or /clubs/id/...).
      const mapped = ((wcRows || []) as any[]).map((wc: any) => ({
        id: wc.id,
        full_name: wc.club_name ?? null,
        username: null,
        avatar_url: wc.avatar_url ?? null,
        role: 'club',
        position: null,
        secondary_position: null,
        gender: null,
        playing_category: null,
        coaching_categories: null,
        umpiring_categories: null,
        age: null,
        nationality_country_id: wc.country?.id ?? null,
        nationality2_country_id: null,
        nationality_name: wc.country?.name ?? null,
        nationality2_name: null,
        flag_emoji: wc.country?.flag_emoji ?? null,
        flag_emoji2: null,
        base_location: wc.province?.name ?? null,
        base_country_name: wc.country?.name ?? null,
        current_club: null,
        current_world_club_id: wc.id,
        open_to_play: false,
        open_to_coach: false,
        open_to_opportunities: false,
        accepted_reference_count: 0,
        career_entry_count: 0,
        accepted_friend_count: 0,
        last_active_at: null,
        coach_specialization: null,
        coach_specialization_custom: null,
        // Phase 4 MVP-B fields
        result_type: 'world_club' as const,
        claimed: !!wc.is_claimed,
        claimed_profile_id: wc.claimed_profile_id ?? null,
        league_name: wc.women_league?.name || wc.men_league?.name || null,
        province_name: wc.province?.name || null,
        country_code: wc.country?.code ?? null,
      }))

      const claimedCount = mapped.filter((r: any) => r.claimed).length
      const unclaimedCount = mapped.length - claimedCount
      const locationLabel = wcFilters.country_names?.[0] || null

      // Compose ai_message. With results, give a quick count summary that
      // names the claimed/unclaimed split — it's the most actionable insight
      // for the user. With 0, run composeNoResults for proactive diagnosis.
      let wcAiMessage: string
      let wcNoResultsFollowUp: string | null = null
      let wcNoResultsMeta: LLMCallMeta | null = null
      if (mapped.length > 0) {
        const total = mapped.length
        const es = currentAiLanguage() === 'es'
        const noun = es ? (total === 1 ? 'club' : 'clubes') : total === 1 ? 'club' : 'clubs'
        const where = es
          ? (locationLabel ? ` en ${spanishPlaceName(locationLabel)}` : wcFilters.text_query ? ` que coinciden con "${wcFilters.text_query}"` : '')
          : locationLabel ? ` in ${locationLabel}` : wcFilters.text_query ? ` matching "${wcFilters.text_query}"` : ''
        const isAre = (n: number) => (n === 1 ? 'is' : 'are')
        // The UI shows the top 3 first (claimed clubs lead) with a "Show
        // all" expander. Naming that turns the response into a curated
        // recommendation rather than a directory dump the user must sift.
        const topNote = total > 3 ? (es ? ' Para empezar, estos son los 3 primeros.' : ' Here are the top 3 to start with.') : ''
        // When the directory search was widened, the opening sentence has to
        // say so. "I found 20 clubs in the United Kingdom" would name a place
        // these clubs are NOT in — the same grid-contradicts-the-copy defect
        // this codebase has now had to fix three times.
        const opening = wcSoftening
          ? describeSoftening(wcSoftening.step, {
              noun: es ? 'clubes' : 'clubs',
              nounSingular: 'club',
              count: total,
              countryLabel: wcSoftening.countryLabel ?? locationLabel,
              regionLabel: wcRegionPeers?.regionLabel ?? null,
            })
          : es ? `Encontré ${total} ${noun}${where}.` : `I found ${total} ${noun}${where}.`
        if (es) {
          const one = claimedCount + unclaimedCount === 1
          wcAiMessage = claimedCount > 0 && unclaimedCount > 0
            ? `${opening} ${claimedCount} ${claimedCount === 1 ? 'tiene' : 'tienen'} cuenta activa en Hockia, así que puedes ${claimedCount === 1 ? 'escribirle' : 'escribirles'} directamente, y ${unclaimedCount} ${unclaimedCount === 1 ? 'figura' : 'figuran'} en el directorio sin registrar todavía, así que quizás tengas que ${unclaimedCount === 1 ? 'contactarlo' : 'contactarlos'} por fuera.${topNote}`
            : claimedCount > 0
              ? (one
                ? `${opening} Tiene cuenta activa en Hockia, así que puedes escribirle directamente.${topNote}`
                : `${opening} Todos tienen cuenta activa en Hockia, así que puedes escribirles directamente.${topNote}`)
              : (one
                ? `${opening} Todavía no está registrado en Hockia, así que tendrás que contactarlo por fuera, pero es un club real que vale la pena explorar.${topNote}`
                : `${opening} Ninguno está registrado todavía, así que tendrás que contactarlos por fuera, pero son clubes reales que vale la pena explorar.${topNote}`)
        } else if (claimedCount > 0 && unclaimedCount > 0) {
          wcAiMessage = `${opening} ${claimedCount} ${isAre(claimedCount)} active on HOCKIA, so you can message them directly, and ${unclaimedCount} ${isAre(unclaimedCount)} in the directory but not yet claimed, so you may need to reach out externally.${topNote}`
        } else if (claimedCount > 0) {
          wcAiMessage = `${opening} All are active on HOCKIA, so you can message them directly.${topNote}`
        } else {
          wcAiMessage = `${opening} None are claimed yet, so you'll need to reach out externally, but they're real clubs worth exploring.${topNote}`
        }
        // Phase 4 audit P1-1 — DO NOT append llmResult.message here. The LLM
        // generates that field at parse-time before knowing the count, so it
        // tends to read as future-tense ("Let me find clubs in Spain for
        // you!") even though results are already presented above. The
        // deterministic count phrase is enough; future-tense kicker breaks
        // the "results are in" feel of the response.
      } else if (userContext) {
        // 0 results — compose a richer diagnosis just like the regular path.
        try {
          const syntheticFilters: ParsedFilters = {
            roles: ['club'],
            countries: wcFilters.country_names,
            text_query: wcFilters.text_query,
          }
          const { result: nrResult, meta: nrMeta } = await composeNoResults({
            userQuery: query,
            searchCriteria: syntheticFilters,
            effectiveCategory: null,
            categorySource: 'none',
            entityNoun: 'clubs',
            userContext,
          })
          wcNoResultsMeta = nrMeta
          wcAiMessage = nrResult.ai_message?.trim() || (currentAiLanguage() === 'es' ? 'No encontré clubes que coincidan en el directorio de Hockia.' : `I couldn't find any clubs matching that in HOCKIA's directory.`)
          if (nrResult.follow_up_query?.trim()) wcNoResultsFollowUp = nrResult.follow_up_query.trim()
        } catch (nrErr) {
          captureException(nrErr, { functionName: 'nl-search', correlationId, extra: { phase: 'compose_no_results_world_club' } })
          wcAiMessage = noClubsMessage(locationLabel)
        }
      } else {
        wcAiMessage = noClubsMessage(locationLabel)
      }

      const wcApplied: AppliedSearch = {
        entity: 'clubs',
        category_label: null,
        gender_label: null,
        location_label: locationLabel,
        role_summary: currentAiLanguage() === 'es'
          ? (locationLabel ? `clubes en ${spanishPlaceName(locationLabel)}` : 'clubes')
          : locationLabel ? `clubs in ${locationLabel}` : 'clubs',
      }
      const wcResponseKind: ResponseKind = mapped.length === 0 ? 'no_results' : 'results'
      let wcSuggestedActions: SuggestedAction[] = wcResponseKind === 'no_results'
        ? getNoResultsActions(wcApplied, userContext?.role ?? null)
        : []
      if (wcNoResultsFollowUp) {
        const fLabel = wcNoResultsFollowUp.length > 38
          ? wcNoResultsFollowUp.slice(0, 35).trim() + '…'
          : wcNoResultsFollowUp
        const wcFollowUpAction: SuggestedAction = {
          label: fLabel,
          intent: { type: 'free_text', query: wcNoResultsFollowUp },
        }
        wcSuggestedActions = [wcFollowUpAction, ...wcSuggestedActions].slice(0, 4)
      }

      // Telemetry — distinguishable from the regular search path via
      // llm_selected_tool=search_world_clubs_directory.
      const wcParsedWithMeta = {
        ...wcFilters,
        _meta: {
          router_entity_type: intent.entity_type,
          router_confidence: intent.confidence,
          router_signals: intent.matched_signals,
          llm_selected_tool: 'world_club_search',
          backend_forced_search: false,
          kind: wcResponseKind,
          applied_role_summary: wcApplied.role_summary,
          suggested_actions_count: wcSuggestedActions.length,
          world_club_search: true,
          world_club_total: mapped.length,
          world_club_claimed: claimedCount,
          world_club_unclaimed: unclaimedCount,
          // Same pair as the profile path: separates "nothing in the place
          // they asked for" from "nothing anywhere".
          geo_softened_to: wcSoftening?.step ?? null,
          geo_softened_from: wcSoftening?.countryLabel ?? locationLabel ?? null,
        },
      }
      fireAndForget(logDiscoveryEvent(adminClient, {
        user_id: user.id,
        role: userContext?.role ?? null,
        query_text: query,
        intent: 'search',
        parsed_filters: wcParsedWithMeta as any,
        result_count: mapped.length,
        has_qualitative: false,
        llm_provider: llmProvider,
        response_time_ms: Date.now() - startTime,
        error_message: null,
        prompt_tokens: sumNullable(parseMeta.usage?.prompt_tokens ?? null, wcNoResultsMeta?.usage?.prompt_tokens ?? null),
        completion_tokens: sumNullable(parseMeta.usage?.completion_tokens ?? null, wcNoResultsMeta?.usage?.completion_tokens ?? null),
        cached_tokens: sumNullable(parseMeta.usage?.cached_tokens ?? null, wcNoResultsMeta?.usage?.cached_tokens ?? null),
        prompt_version: PROMPT_VERSION,
        fallback_used: false,
        retry_count: parseMeta.retry_count + (wcNoResultsMeta?.retry_count ?? 0),
      }))

      return new Response(
        JSON.stringify({
          success: true,
          data: mapped,
          total: mapped.length,
          has_more: false,
          parsed_filters: wcFilters,
          summary: wcFilters.summary || `${mapped.length} club result${mapped.length === 1 ? '' : 's'}.`,
          ai_message: scrubInternalValues(wcAiMessage),
          kind: wcResponseKind,
          applied: wcApplied,
          suggested_actions: wcSuggestedActions,
        }),
        { status: 200, headers: { ...headers, 'Content-Type': 'application/json' } }
      )
    }

    // ── Search intent: resolve filters + call RPC ────────────────────
    const parsed: ParsedFilters = llmResult.filters
    let synthMeta: LLMCallMeta | null = null

    // ── International/representative experience — deterministic binding ──
    // The LLM schema asks for this (belt); this rule GUARANTEES it (braces).
    // Incident 2026-07-23: "players who played in the Argentina national
    // team" was parsed as nationality=Argentina and served a passport as an
    // answer. A country bound to an NT phrase is representative experience.
    const intlDetected = detectInternationalIntent(query)
    let intlBindingSource: 'llm' | 'deterministic' | 'both' | null =
      parsed.international_experience ? 'llm' : null
    if (intlDetected) {
      const ieMut = parsed.international_experience ?? {}
      const have = new Set((ieMut.countries ?? []).map((c) => c.toLowerCase()))
      for (const tok of intlDetected.country_tokens) {
        if (!have.has(tok.toLowerCase())) (ieMut.countries ??= []).push(tok)
      }
      for (const k of intlDetected.tournaments) {
        if (!(ieMut.tournaments ?? []).includes(k)) (ieMut.tournaments ??= []).push(k)
      }
      if (!ieMut.level && intlDetected.level) ieMut.level = intlDetected.level
      parsed.international_experience = ieMut
      intlBindingSource = intlBindingSource === 'llm' ? 'both' : 'deterministic'
    }
    const ie = parsed.international_experience
    // The LLM may ask for representative experience with no country or
    // tournament ("played international hockey", level only or {}): that is
    // the generic ask (any national-team entry), not "no filter". Before
    // 2026-11-30 it was dropped silently while the summary still said
    // "players with international experience" (a club's query, 2026-11-27).
    // The LLM-only path is gated on a broad international word in the query
    // so a stray field on an unrelated query can't narrow it.
    const llmGenericIntl = !!ie && intlBindingSource === 'llm' && LOOSE_INTL_HINT.test(query)
    const intlActive = !!ie && (
      (ie.countries?.length ?? 0) > 0 ||
      (ie.tournaments?.length ?? 0) > 0 ||
      intlDetected !== null ||
      llmGenericIntl
    )

    // ── Resolve text values → IDs ───────────────────────────────────────
    let nationalityCountryIds: number[] | null = null
    let baseCountryIds: number[] | null = null
    let baseLocationText: string | null = null
    let leagueIds: number[] | null = null
    let countryIds: number[] | null = null

    // ── International experience: resolve country + pre-retrieve (Step A) ──
    // Verified tier matches what the career-history row SAYS (club_name /
    // badge_label / division_league) via HIGH-confidence aliases only.
    // Never location_country — that is the tournament HOST ("2022 Pan Am
    // Cup" hosted in Chile), and never city-level aliases — "buenos aires"
    // (medium) would turn a provincial selection into national caps.
    let intlCountryIds: number[] | null = null
    let intlCountryLabel: string | null = null
    let intlCountryCode: string | null = null
    let intlAliasPatterns: string[] = []
    let intlRestrictIds: string[] | null = null
    const intlProvenance = new Map<string, 'verified' | 'self_described'>()
    const intlVerifiedLabel = new Map<string, string>()
    let intlVerifiedCount = 0
    let intlSelfDescribedCount = 0
    if (intlActive && ie) {
      if (ie.countries?.length) {
        const orConditions = ie.countries.map(n =>
          `name.ilike.%${n}%,common_name.ilike.%${n}%,nationality_name.ilike.%${n}%`
        ).join(',')
        const { data: cRows } = await adminClient.from('countries').select('id, name, code').or(orConditions)
        let ids = (cRows ?? []).map((c: any) => c.id as number)
        // Alias fallback for ES names / demonyms the countries table misses
        // ("España", "argentina" the adjective). Exact match, high confidence.
        const { data: aRows } = await adminClient
          .from('country_text_aliases').select('country_id')
          .in('alias_text', ie.countries.map((c) => c.toLowerCase()))
          .eq('confidence', 'high')
        ids = [...new Set([...ids, ...((aRows ?? []) as any[]).map((a) => a.country_id as number)])]
        if (ids.length) {
          intlCountryIds = ids
          intlCountryLabel = ((cRows ?? [])[0] as any)?.name ?? ie.countries[0]
          intlCountryCode = ((cRows ?? [])[0] as any)?.code ?? null
          const { data: pRows } = await adminClient
            .from('country_text_aliases').select('alias_text')
            .in('country_id', ids).eq('confidence', 'high')
          intlAliasPatterns = [...new Set([
            ...((pRows ?? []) as any[]).map((a) => `%${a.alias_text}%`),
            ...((cRows ?? []) as any[]).map((c) => `%${c.name}%`),
          ])]
        }
      }

      // The regression fence, applied at ID level so EN/ES name mismatches
      // ("España" captured, "Spain" in nationalities) can't dodge it: a
      // nationality that resolves to an NT-bound country is dropped UNLESS
      // the query asserts it separately outside the NT phrase.
      if (intlDetected && parsed.nationalities?.length && intlCountryIds?.length) {
        const kept: string[] = []
        for (const nat of parsed.nationalities) {
          const { data: natRows } = await adminClient.from('countries').select('id')
            .or(`name.ilike.%${nat}%,common_name.ilike.%${nat}%,nationality_name.ilike.%${nat}%`)
          const natIds = ((natRows ?? []) as any[]).map((r) => r.id as number)
          const boundToNT = natIds.some((id) => intlCountryIds!.includes(id))
          if (!boundToNT || countryMentionedOutsideSpans(query, nat, intlDetected.spans)) kept.push(nat)
        }
        parsed.nationalities = kept
        if (!kept.length) delete parsed.nationalities
      }

      const tPatterns = ie.tournaments?.length ? tournamentAliasPatterns(ie.tournaments) : []
      const wantCountry = (ie.countries?.length ?? 0) > 0
      const wantTournament = tPatterns.length > 0

      // `columns` matters: COUNTRY matching must NOT read division_league —
      // prod row "Buenos Aires Selection Team" (a provincial side) carries
      // division_league "Argentina League", which would resurrect the exact
      // bug this feature exists to kill, one column over. TOURNAMENT matching
      // keeps division_league — that's where "Hockey One" actually lives.
      const fetchCareerRows = async (types: Array<'national_team' | 'tournament' | 'achievement' | 'club'>, patterns: string[], columns: 'name_badge' | 'all' = 'all') => {
        if (!patterns.length) return [] as any[]
        const cols = columns === 'name_badge'
          ? ['club_name', 'badge_label']
          : ['club_name', 'badge_label', 'division_league']
        const orExpr = patterns.flatMap((p) =>
          cols.map((c) => `${c}.ilike.${p}`)
        ).join(',')
        const { data } = await adminClient.from('career_history')
          .select('user_id, club_name, badge_label, division_league, years')
          .in('entry_type', types).or(orExpr)
        return (data ?? []) as any[]
      }

      let countryRows: any[] = []
      let tournamentRows: any[] = []
      if (wantCountry && intlCountryIds?.length) {
        // STRUCTURED pass first (2026-07-29): entries whose country was set
        // via the Journey editor's picker (or the conservative backfill)
        // match by ID — no text parsing, no aliases, works even when the
        // entry title never names the country ("The Lionesses").
        const { data: structured } = await adminClient.from('career_history')
          .select('user_id, club_name, badge_label, division_league, years, represented_level')
          .eq('entry_type', 'national_team')
          .in('represented_country_id', intlCountryIds)
        countryRows = (structured ?? []) as any[]
      }
      if (wantCountry && intlAliasPatterns.length) {
        // LEGACY text fallback for rows without a structured country.
        // Fetched broad, matched in TS via rowTextMatchesCountry — word
        // boundaries + tournament blanking + year-start guard. Substring
        // ILIKE produced verified-looking false positives on prod (alias
        // "us" inside "Massachusetts", "american" inside "Pan American").
        const { data: ntRows } = await adminClient.from('career_history')
          .select('user_id, club_name, badge_label, division_league, years, represented_country_id, represented_level')
          .eq('entry_type', 'national_team')
        const seen = new Set(countryRows.map((r) => r.user_id as string))
        for (const r of (ntRows ?? []) as any[]) {
          if (seen.has(r.user_id)) continue
          if (r.represented_country_id != null) continue // structured rows: ID pass owns them
          const title = `${r.club_name ?? ''} ${r.badge_label ?? ''}`
          if (rowTextMatchesCountry(title, intlAliasPatterns)) {
            seen.add(r.user_id)
            countryRows.push(r)
          }
        }
      }
      if (wantTournament) {
        // Tier-7 domestic leagues (Hockey One, Hoofdklasse…) are CLUB
        // experience — those rows live on entry_type='club', so include it
        // exactly when a domestic-league key was asked for.
        const tTypes: Array<'national_team' | 'tournament' | 'achievement' | 'club'> =
          tournamentIncludesDomestic(ie.tournaments ?? [])
            ? ['national_team', 'tournament', 'achievement', 'club']
            : ['national_team', 'tournament', 'achievement']
        tournamentRows = await fetchCareerRows(tTypes, tPatterns)
      }
      if (!wantCountry && !wantTournament) {
        // Generic "international experience" → any national_team entry.
        const { data } = await adminClient.from('career_history')
          .select('user_id, club_name, badge_label, division_league, years')
          .eq('entry_type', 'national_team')
        countryRows = (data ?? []) as any[]
      }

      const rowText = (r: any) => `${r.club_name ?? ''} ${r.badge_label ?? ''} ${r.division_league ?? ''}`
      const applyLevel = (rows: any[]) => rows.filter((r) => {
        // Structured level (Journey picker / backfill) wins over text
        // sniffing; masters stays senior-eligible but gets labelled below.
        if (r.represented_level) {
          if (ie.level === 'junior') return r.represented_level === 'junior'
          if (ie.level === 'senior') return r.represented_level !== 'junior'
          return true
        }
        const lvl = rowTextLevel(rowText(r))
        if (ie.level === 'junior') return lvl.junior
        if (ie.level === 'senior') return !lvl.junior
        return true
      })
      countryRows = applyLevel(countryRows)
      tournamentRows = applyLevel(tournamentRows)

      const countryIdSet = new Set(countryRows.map((r) => r.user_id as string))
      const tourIdSet = new Set(tournamentRows.map((r) => r.user_id as string))
      const verifiedIds = wantCountry && wantTournament
        ? new Set([...countryIdSet].filter((id) => tourIdSet.has(id)))
        : (wantTournament && !wantCountry ? tourIdSet : countryIdSet)

      for (const r of [...countryRows, ...tournamentRows]) {
        const uid = r.user_id as string
        if (!verifiedIds.has(uid) || intlVerifiedLabel.has(uid)) continue
        const lvl = rowTextLevel(rowText(r))
        const isMasters = r.represented_level === 'masters' || lvl.masters
        const label = `${(r.club_name ?? '').trim()}${r.years ? ' · ' + r.years : ''}${isMasters ? ' · Masters' : ''}`
        intlVerifiedLabel.set(uid, label)
        intlProvenance.set(uid, 'verified')
      }

      // SELF-DESCRIBED tier — bio mentions. Never presented as verified.
      const bioOr = BIO_NT_MARKERS.map((m) => `bio.ilike.%${m}%`).join(',')
      const { data: bioRows } = await adminClient.from('profiles').select('id, bio').or(bioOr)
      const needle = (p: string) => p.replaceAll('%', '').toLowerCase()
      for (const b of (bioRows ?? []) as any[]) {
        if (intlProvenance.has(b.id)) continue
        const bio = (b.bio ?? '').toLowerCase()
        const countryOk = !wantCountry || intlAliasPatterns.some((p) => bio.includes(needle(p)))
        const tourOk = !wantTournament || tPatterns.some((p) => bio.includes(needle(p)))
        if (countryOk && tourOk) intlProvenance.set(b.id, 'self_described')
      }

      intlVerifiedCount = intlVerifiedLabel.size
      intlSelfDescribedCount = [...intlProvenance.values()].filter((v) => v === 'self_described').length
      const allIds = [...intlProvenance.keys()]
      // Empty set → pass an impossible id so the RPC returns an honest zero
      // through the normal envelope (fences, logging, no-results copy) — the
      // filter must CONSTRAIN, never silently drop.
      intlRestrictIds = allIds.length ? allIds : ['00000000-0000-0000-0000-000000000000']
    }

    // Resolve nationality names → country IDs
    if (parsed.nationalities?.length) {
      const orConditions = parsed.nationalities.map(n =>
        `name.ilike.%${n}%,common_name.ilike.%${n}%,nationality_name.ilike.%${n}%`
      ).join(',')
      const { data } = await adminClient.from('countries').select('id').or(orConditions)
      if (data?.length) nationalityCountryIds = data.map(c => c.id)
    }

    // Resolve location names → country IDs + text for city ILIKE
    if (parsed.locations?.length) {
      const orConditions = parsed.locations.map(l =>
        `name.ilike.%${l}%,common_name.ilike.%${l}%,code.ilike.${l}`
      ).join(',')
      const { data } = await adminClient.from('countries').select('id').or(orConditions)
      if (data?.length) baseCountryIds = data.map(c => c.id)
      // Also pass first location as text for city-level ILIKE
      baseLocationText = parsed.locations[0]
    }

    // Resolve league names → IDs
    if (parsed.leagues?.length) {
      const orConditions = parsed.leagues.map(l => `name.ilike.%${l}%`).join(',')
      const { data } = await adminClient.from('world_leagues').select('id').or(orConditions)
      if (data?.length) leagueIds = data.map(l => l.id)
    }

    // Resolve "countries" (playing-in context) → IDs
    if (parsed.countries?.length) {
      const orConditions = parsed.countries.map(c =>
        `name.ilike.%${c}%,common_name.ilike.%${c}%`
      ).join(',')
      const { data } = await adminClient.from('countries').select('id').or(orConditions)
      if (data?.length) countryIds = data.map(c => c.id)
    }

    // Phase 2 (2e): resolve relocation-target country names → IDs (the
    // candidate's open-relocation list is matched against these).
    let relocationCountryIds: number[] | null = null
    if (parsed.relocation_to_countries?.length) {
      const orConditions = parsed.relocation_to_countries.map(c =>
        `name.ilike.%${c}%,common_name.ilike.%${c}%`
      ).join(',')
      const { data } = await adminClient.from('countries').select('id').or(orConditions)
      if (data?.length) relocationCountryIds = data.map(c => c.id)
    }

    // ── Phase 0 server-side role enforcement ────────────────────────────
    // For HIGH-confidence keyword-router intents, IGNORE the LLM's role
    // extraction and force the role we detected. This is the fix for the
    // "asked for clubs, got mixed players/coaches/clubs/brands" bug — the
    // LLM was dropping `roles` ~50% of the time on clear queries, then we
    // were falling back to all 4 discoverable roles. Now the keyword
    // router is the source of truth when confidence is high.
    let effectiveRoles: string[]
    let filterSource: 'keyword' | 'llm' | 'fallback' | 'none' = 'none'
    const enforcedRole = intent.confidence === 'high' ? entityTypeToRole(intent.entity_type) : null
    if (enforcedRole) {
      effectiveRoles = [enforcedRole]
      filterSource = 'keyword'
    } else if (parsed.roles && parsed.roles.length > 0) {
      effectiveRoles = parsed.roles
      filterSource = 'llm'
    } else {
      // No clear keyword AND no LLM filter — historically we fell back to
      // ['player','coach','club','brand'] which is exactly the mixed-result
      // bug. Phase 0 keeps the fallback for now but tags it so we can spot
      // it in telemetry. Phase 1 will replace this with a clarifying-question
      // path: "Are you looking for clubs, players, coaches, or opportunities?"
      effectiveRoles = ['player', 'coach', 'club', 'brand']
      filterSource = 'fallback'
    }

    // ── Phase 3e: UserContext-seeded category (clubs only) ────────────
    // Replaces the Phase 0 gender-seeding block. When a player or coach
    // asks "find clubs for me" without specifying a category, seed it from
    // their profile so the search isn't generic. Only applies to club
    // searches; player/coach/brand searches would over-restrict.
    //
    // The LLM emits `target_category`; we accept legacy `gender` from any
    // stale clients and translate at the boundary.
    const llmCategory: string | null = (parsed.target_category as string | undefined) || null
    let effectiveCategory: string | null = llmCategory
    let categorySource: 'llm' | 'context' | 'none' = llmCategory ? 'llm' : 'none'

    // Legacy gender fallback. If the LLM still emitted `gender` (rare with
    // the new prompt but possible during the deploy window), translate it.
    let effectiveGender = parsed.gender || null
    if (!effectiveCategory && parsed.gender) {
      if (parsed.gender === 'Men') effectiveCategory = 'adult_men'
      else if (parsed.gender === 'Women') effectiveCategory = 'adult_women'
      if (effectiveCategory) categorySource = 'llm'
    }

    // Phase 1A — when the query is a "broaden" follow-up (chip-driven),
    // skip the UserContext seeding entirely. Updated regex to match the
    // new chip wording ("Remove [Adult women] filter", "Show all categories")
    // plus the legacy gender phrasings still in flight.
    // Phase 4 chip-label fix — extended to match the short "Remove X filter"
    // chip queries that ship from the no-results catalog when label === query
    // (e.g. "Remove Adult women filter", "Remove Girls filter"). Without
    // matching these, the auto-seed re-applies on the broaden tap and the
    // chip silently does nothing.
    const QUERY_FORBIDS_CATEGORY_SEED =
      /\b(any (gender|category)|all (genders?|categories?)|without (a |any )?(gender|category)( filter)?|regardless of (gender|category)|gender[- ]neutral|both genders|men[''']?s and women[''']?s|men and women|show all (clubs|players|coaches|umpires|categories)|remove (the )?(adult women|adult men|girls|boys|mixed|category|gender) filter)\b/i.test(query)

    if (
      !effectiveCategory &&
      !QUERY_FORBIDS_CATEGORY_SEED &&
      enforcedRole === 'club' &&
      (userContext?.role === 'player' || userContext?.role === 'coach')
    ) {
      // Player: seed from playing_category if present.
      if (userContext?.role === 'player' && userContext.playing_category) {
        effectiveCategory = userContext.playing_category
        categorySource = 'context'
      }
      // Coach: seed from coaching_categories ONLY if they have a single
      // concrete value. Multi-category coaches and 'any' coaches don't
      // auto-seed — over-filtering would hurt them more than helping.
      if (userContext?.role === 'coach' && userContext.coaching_categories) {
        const cats = userContext.coaching_categories
        if (cats.length === 1 && cats[0] !== 'any') {
          effectiveCategory = cats[0]
          categorySource = 'context'
        }
      }
    }

    // Phase 3e: also derive a legacy gender label for the dual-write era —
    // helps any older client still reading `gender_label` on the response.
    if (!effectiveGender && effectiveCategory) {
      if (effectiveCategory === 'adult_men') effectiveGender = 'Men'
      else if (effectiveCategory === 'adult_women') effectiveGender = 'Women'
    }

    // Phase 1c — compound multi-role search. When the query names explicit
    // counts for 2+ different roles ("2 players and 1 coach"), a single
    // discover_profiles call can't express per-role counts — so run one
    // sub-search per role and merge, in the order asked. Load-more requests
    // (offset > 0) never go compound; "Show more" stays single-role.
    const roleCounts = requestedOffset > 0 ? [] : extractRoleCounts(query)
    const isCompound = roleCounts.length >= 2

    // ── Recruiting MUST-HAVE scope overlay (Phase 3 — must-have criteria) ──
    // When the caller is a recruiter with an active opportunity scope, that
    // opening's MUST-HAVE criteria hard-filter the search — but PER-DIMENSION:
    // the typed query wins on any dimension it named; a must-have only fills a
    // dimension the query left SILENT. (nl-search is otherwise stateless re:
    // the scope.) Must-haves only exist on PLAYER opportunities, so the overlay
    // is applied only to player searches (single ['player'] or the player
    // sub-search of a compound query). The discover_profiles must-have filters
    // are NULL-neutral, so a candidate blank on a dimension is always kept.
    let mustHaveScope: {
      role: string | null
      position: string | null; position_required: boolean
      compensation: string | null; compensation_required: boolean
      location_country: string | null; location_required: boolean
      start_date: string | null; availability_required: boolean
      specialists: string[] | null; specialists_required: boolean
    } | null = null
    // Only recruiters (a club, or a coach who recruits for a team — the SQL
    // is_recruiter rule) have a recruiting scope. A coach who stopped
    // recruiting can still have an old active row; it must not filter search.
    let viewerIsRecruiter = false
    if (userContext?.role === 'club' || userContext?.role === 'coach') {
      const { data: recruiterFlag } = await adminClient.rpc('is_recruiter', { p_uid: user.id })
      viewerIsRecruiter = recruiterFlag === true
    }
    if (viewerIsRecruiter) {
      const { data: scopeRow } = await adminClient
        .from('recruiting_context')
        .select('target_role, target_position, target_compensation, target_location_country, target_start_date, target_specialists, position_required, compensation_required, location_required, availability_required, specialists_required')
        .eq('owner_id', user.id)
        .eq('is_active', true)
        .maybeSingle()
      const r = scopeRow as Record<string, unknown> | null
      if (r) {
        mustHaveScope = {
          role: (r.target_role as string) ?? null,
          position: (r.target_position as string) ?? null,
          position_required: r.position_required === true,
          compensation: (r.target_compensation as string) ?? null,
          compensation_required: r.compensation_required === true,
          location_country: (r.target_location_country as string) ?? null,
          location_required: r.location_required === true,
          start_date: (r.target_start_date as string) ?? null,
          availability_required: r.availability_required === true,
          specialists: (r.target_specialists as string[]) ?? null,
          specialists_required: r.specialists_required === true,
        }
      }
    }

    // Per-dimension overlay — only set a must-have where the query is SILENT on
    // that dimension (so an explicit query always wins). Player scopes only.
    const mustHaveOverlay: Record<string, unknown> = {}
    if (mustHaveScope?.role === 'player') {
      if (mustHaveScope.position_required && mustHaveScope.position && !parsed.positions?.length) {
        mustHaveOverlay.p_required_positions = [mustHaveScope.position]
      }
      // The comp clash only bites on an unpaid/development must-have.
      if (mustHaveScope.compensation_required && mustHaveScope.compensation === 'unpaid_development' && !parsed.opportunity_preference) {
        mustHaveOverlay.p_exclude_paid_seekers = true
      }
      if (
        mustHaveScope.location_required && mustHaveScope.location_country &&
        !parsed.locations?.length && !parsed.relocation_to_countries?.length && !parsed.countries?.length
      ) {
        // Fold UK home nations → "United Kingdom" (mirrors the client's
        // normalizeCountry) so the directory lookup resolves.
        const rawLoc = mustHaveScope.location_country.trim()
        const loc = /^(england|scotland|wales|northern ireland)$/i.test(rawLoc) ? 'United Kingdom' : rawLoc
        const { data: locData } = await adminClient
          .from('countries')
          .select('id')
          .or(`name.ilike.%${loc}%,common_name.ilike.%${loc}%`)
          .limit(1)
        const locId = (locData as { id: number }[] | null)?.[0]?.id ?? null
        if (locId != null) {
          mustHaveOverlay.p_required_location_country_id = locId
        } else {
          // Don't silently swallow it — the location must-have is then NOT
          // enforced in search (the candidate is still warned client-side).
          console.warn(`[nl-search] must-have location "${rawLoc}" did not resolve to a country id; location filter skipped`)
        }
      }
      if (mustHaveScope.availability_required && mustHaveScope.start_date && !parsed.available_from) {
        mustHaveOverlay.p_available_by = mustHaveScope.start_date
      }
      if (mustHaveScope.specialists_required && mustHaveScope.specialists?.length && !parsed.specialist_skills?.length) {
        mustHaveOverlay.p_specialist_skills = mustHaveScope.specialists
      }
    }

    // The generated discover_profiles Args type is stale (it predates the
    // intent + must-have params) and types every optional arg as non-null,
    // even though every SQL param is `DEFAULT NULL` and the function treats
    // NULL as "no filter". This names the real runtime param shape so the
    // null-neutral calls below type-check against the actual function.
    type DiscoverProfilesParams = {
      p_roles?: string[] | null
      p_positions?: string[] | null
      p_gender?: string | null
      p_min_age?: number | null
      p_max_age?: number | null
      p_nationality_country_ids?: number[] | null
      p_eu_passport?: boolean | null
      p_base_country_ids?: number[] | null
      p_base_location?: string | null
      p_availability?: string | null
      p_min_references?: number | null
      p_min_career_entries?: number | null
      p_league_ids?: number[] | null
      p_country_ids?: number[] | null
      p_search_text?: string | null
      p_sort_by?: string | null
      p_limit?: number | null
      p_offset?: number | null
      p_coach_specializations?: string[] | null
      p_target_category?: string | null
      p_relocation_willingness?: string | null
      p_relocation_to_country_ids?: number[] | null
      p_level_target?: string | null
      p_opportunity_preference?: string | null
      p_available_by?: string | null
      p_specialist_skills?: string[] | null
      p_required_positions?: string[] | null
      p_exclude_paid_seekers?: boolean | null
      p_required_location_country_id?: number | null
      p_restrict_profile_ids?: string[] | null
    }

    // ── "Clubs looking for forwards" — resolve the position through VACANCIES
    //
    // When the user asks which organisations are RECRUITING a position, the
    // position describes the vacancy, not the profile. A club never has a
    // position of its own (0 of 27 on prod), so the filter cannot be applied
    // to the profile row — scopeFiltersToRoles correctly drops it. Dropping
    // it alone would answer "clubs looking for forwards" with *every* club,
    // which is broader than what was asked.
    //
    // So resolve it properly: find the open opportunities for those positions
    // and constrain the search to the profiles that published them.
    //
    // Gated on hasRecruitingIntent so this only fires when the CURRENT query
    // actually expresses recruiting intent. A position that merely bled in
    // from a previous turn ("Show all clubs" after a forwards query) must
    // still be dropped, not reinterpreted as a vacancy filter.
    type OpportunityPosition = Database['public']['Enums']['opportunity_position']
    const OPPORTUNITY_POSITIONS: readonly OpportunityPosition[] = [
      'goalkeeper', 'defender', 'midfielder', 'forward',
      'head_coach', 'assistant_coach', 'goalkeeper_coach', 'youth_coach',
      'strength_conditioning', 'performance_analyst', 'sports_scientist', 'other_coach',
    ]

    let recruitingRestrictIds: string[] | null = null
    const orgOnlySearch = effectiveRoles.length > 0
      && effectiveRoles.every((r) => r === 'club' || r === 'brand')
    // Narrow to real enum values: an unmappable position is a parse artifact,
    // and constraining on it would answer an honest question with a zero.
    const wantedPositions = (parsed.positions ?? []).filter(
      (p: string): p is OpportunityPosition =>
        (OPPORTUNITY_POSITIONS as readonly string[]).includes(p),
    )
    if (orgOnlySearch && wantedPositions.length && hasRecruitingIntent(query)) {
      const { data: vacancies } = await adminClient
        .from('opportunities')
        .select('club_id')
        .eq('status', 'open')
        .in('position', wantedPositions)
        .not('published_at', 'is', null)
      const publisherIds = [...new Set(
        (vacancies ?? [])
          .map((v: { club_id: string | null }) => v.club_id)
          .filter((id): id is string => typeof id === 'string'),
      )]
      // Same contract as the international filter above: an empty set passes
      // an impossible id so the RPC returns an honest zero through the normal
      // envelope. The filter must CONSTRAIN, never silently drop.
      recruitingRestrictIds = publisherIds.length
        ? publisherIds
        : ['00000000-0000-0000-0000-000000000000']
    }

    // Both restrictions are whitelists, so combining them means INTERSECTION —
    // union would let through a profile that failed one of the two filters.
    let restrictProfileIds: string[] | null = intlRestrictIds ?? recruitingRestrictIds
    if (intlRestrictIds && recruitingRestrictIds) {
      const recruitingSet = new Set(recruitingRestrictIds)
      const both = intlRestrictIds.filter((id) => recruitingSet.has(id))
      restrictProfileIds = both.length ? both : ['00000000-0000-0000-0000-000000000000']
    }

    const baseDiscoverParams = {
      p_positions: parsed.positions || null,
      // Phase 3e: prefer the new category param. Legacy p_gender is also
      // passed for one cycle in case the RPC migration is rolled back.
      p_target_category: effectiveCategory,
      p_gender: effectiveGender,
      p_min_age: parsed.min_age || null,
      p_max_age: parsed.max_age || null,
      p_nationality_country_ids: nationalityCountryIds,
      p_eu_passport: parsed.eu_passport || null,
      p_base_country_ids: baseCountryIds,
      p_base_location: baseLocationText,
      p_availability: parsed.availability || null,
      p_min_references: parsed.min_references || null,
      p_min_career_entries: parsed.min_career_entries || null,
      p_league_ids: leagueIds,
      p_country_ids: countryIds,
      p_search_text: parsed.text_query || null,
      p_coach_specializations: parsed.coach_specializations || null,
      // Phase 2 (2e) — candidate intent (NULL-neutral in discover_profiles).
      p_relocation_willingness: parsed.relocation_willingness || null,
      p_relocation_to_country_ids: relocationCountryIds,
      p_level_target: parsed.level_target || null,
      p_opportunity_preference: parsed.opportunity_preference || null,
      // Guard the date cast: only pass a well-formed ISO date, else the RPC's
      // date param would error on a malformed LLM value.
      p_available_by:
        typeof parsed.available_from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.available_from)
          ? parsed.available_from
          : null,
      p_specialist_skills: parsed.specialist_skills || null,
      p_sort_by: parsed.sort_by || 'relevance',
      // International experience (Step A) intersected with the recruiting
      // vacancy set — NULL-neutral in the RPC when neither applies.
      p_restrict_profile_ids: restrictProfileIds,
    }

    let rpcResult: { results: any[]; total: number; has_more: boolean } | null = null
    let rpcError: { message?: string } | null = null
    // Filters removed because the targeted role(s) cannot satisfy them —
    // surfaced in _meta so a zero-result search is explainable on the admin
    // Discovery screen rather than mysterious.
    let droppedRoleFilters: string[] = []
    // Set only when a geographic search found nothing and was widened. Drives
    // both the sentence the user reads and the telemetry — a widening the user
    // isn't told about would be a lie, so these two must never diverge.
    let geoSoftening: {
      step: GeoSofteningStep
      cityLabel: string | null
      countryLabel: string | null
      regionLabel: string | null
    } | null = null

    if (isCompound) {
      const merged: any[] = []
      for (const rc of roleCounts) {
        // A sub-search must not inherit filters that don't fit its role.
        // A player-only filter (an "open to play" availability, a playing
        // position, a league) zeroes out every coach; a coach-only filter
        // (coach specialization) zeroes out every player. And a category
        // seeded from the *searcher's own profile* (categorySource ===
        // 'context') shouldn't silently narrow a multi-role search they
        // never explicitly scoped. Apply each filter only where it belongs.
        const avail = baseDiscoverParams.p_availability
        // The shared role-scoping rule first: it covers every player-only
        // param (an age range, a specialist skill, a level target — each of
        // which zeroes out a club sub-search on its own). The explicit
        // overrides below then handle what a static table can't express:
        // position-aware compound counts, the searcher's own category, and
        // availability polarity.
        const subScoped = scopeFiltersToRoles(baseDiscoverParams, [rc.role])
        for (const k of subScoped.dropped) {
          if (!droppedRoleFilters.includes(k)) droppedRoleFilters.push(k)
        }
        const { data, error } = await adminClient.rpc('discover_profiles', ({
          ...subScoped.params,
          // MUST-HAVE overlay only on the player sub-search.
          ...(rc.role === 'player' ? mustHaveOverlay : {}),
          // …but if THIS sub-search names a position ("1 goalkeeper"), that
          // explicit ask wins — drop the must-have position filter for it.
          ...(rc.role === 'player' && rc.position ? { p_required_positions: null } : {}),
          p_roles: [rc.role],
          // Position-aware compound: a sub-search with a specific position
          // ("1 goalkeeper") narrows to that position; otherwise the player
          // sub-search inherits any LLM-parsed positions from the query.
          p_positions: rc.position
            ? [rc.position]
            : (rc.role === 'player' ? baseDiscoverParams.p_positions : null),
          p_coach_specializations: rc.role === 'coach' ? baseDiscoverParams.p_coach_specializations : null,
          p_league_ids: rc.role === 'player' || rc.role === 'club' ? baseDiscoverParams.p_league_ids : null,
          p_availability:
            avail === 'open_to_play' ? (rc.role === 'player' ? avail : null)
              : avail === 'open_to_coach' ? (rc.role === 'coach' ? avail : null)
                : avail,
          // Read from the SCOPED params, not the base ones — otherwise a club
          // sub-search re-adds the category/gender the scoper just dropped.
          p_target_category: categorySource === 'context' ? null : subScoped.params.p_target_category,
          p_gender: categorySource === 'context' ? null : subScoped.params.p_gender,
          p_limit: rc.count,
          p_offset: 0,
        } satisfies DiscoverProfilesParams as Database['public']['Functions']['discover_profiles']['Args']))
        if (error) { rpcError = error; break }
        const rows = (data as { results: any[] } | null)?.results ?? []
        merged.push(...rows)
      }
      // total/has_more reflect what was actually assembled — each role got
      // its own requested count, so there is no single list to "show more".
      if (!rpcError) rpcResult = { results: merged, total: merged.length, has_more: false }
    } else {
      // Drop filters the targeted role(s) can never satisfy. Without this a
      // stray player-only filter (e.g. a position bled in from the previous
      // turn) silently zeroes a club search — "Show all clubs" returned 0 on
      // prod while a NARROWER query returned 14. The compound branch above
      // already scoped per role; this is the same rule for single-role
      // searches, shared so the two cannot drift apart again.
      const scoped = scopeFiltersToRoles(
        {
          ...baseDiscoverParams,
          ...(effectiveRoles.length === 1 && effectiveRoles[0] === 'player' ? mustHaveOverlay : {}),
        },
        effectiveRoles,
      )
      droppedRoleFilters = scoped.dropped
      const { data, error } = await adminClient.rpc('discover_profiles', ({
        ...scoped.params,
        p_roles: effectiveRoles,
        // Phase 1b — the explicit count governs the first page; "Show more"
        // load-more requests (offset > 0) page in default-sized batches.
        p_limit: requestedOffset > 0 ? DEFAULT_RESULT_LIMIT : resolveResultLimit(query),
        p_offset: requestedOffset,
      } satisfies DiscoverProfilesParams as Database['public']['Functions']['discover_profiles']['Args']))
      rpcResult = data as { results: any[]; total: number; has_more: boolean } | null
      // No count here: the search may still widen (geo softening) before the answer.
      step('search', 'Searched profiles', 'done')
      step('write', 'Writing your answer')
      rpcError = error

      // ── Geographic softening ──────────────────────────────────────────
      // A geographic zero is usually true but useless: HOCKIA has thin
      // coverage outside a handful of countries, so "clubs near me" returns
      // nothing for a lot of real users while there are matches one country
      // away. Rather than hand back a blank grid, widen geography in bounded
      // steps — city, then region, then worldwide — stopping at the first
      // rung that finds anything, and say which rung we landed on.
      //
      // Every non-geographic filter is carried through untouched: a search
      // for goalkeepers under 25 stays a search for goalkeepers under 25.
      // Runs on load-more pages too, not just the first. A softened page 1
      // can report has_more, and "Show more" re-runs this whole path from
      // scratch — gating on offset 0 would send the narrow query again, get
      // the same zero, and dead-end the list. The ladder is deterministic, so
      // page 2 lands on the same rung page 1 did.
      if (!error && (rpcResult?.total ?? 0) === 0) {
        const origBaseCountryIds: number[] | null = scoped.params.p_base_country_ids ?? null
        const origBaseLocation: string | null = scoped.params.p_base_location ?? null
        const origCountryIds: number[] | null = scoped.params.p_country_ids ?? null
        const appliedCountryIds = [
          ...new Set([...(origBaseCountryIds ?? []), ...(origCountryIds ?? [])]),
        ]
        const geoScope = {
          countryIds: appliedCountryIds.length ? appliedCountryIds : null,
          hasSubCountry: !!origBaseLocation?.trim(),
        }

        // Resolve the searched countries → their names and region peers. Only
        // on the zero path, so this costs nothing on a normal search.
        let regionPeers: { regionLabel: string; countryIds: number[] } | null = null
        let countryLabel: string | null = null
        if (appliedCountryIds.length > 0) {
          const { data: searchedCountries } = await adminClient
            .from('countries').select('id, name, region').in('id', appliedCountryIds)
          const regions = [...new Set(
            (searchedCountries ?? []).map((c) => c.region).filter((r): r is string => !!r),
          )]
          countryLabel = (searchedCountries ?? []).map((c) => c.name).slice(0, 2).join(' / ') || null
          if (regions.length > 0) {
            const { data: peers } = await adminClient
              .from('countries').select('id').in('region', regions)
            if (peers?.length) {
              regionPeers = { regionLabel: regions.join(' and '), countryIds: peers.map((c) => c.id) }
            }
          }
        }

        // Widen only the country filters that were actually applied — handing
        // a region-wide list to a filter the user never set would ADD a
        // constraint while claiming to remove one.
        const widen = (orig: number[] | null, mode: 'original' | 'region' | 'none') =>
          mode === 'none'
            ? null
            : mode === 'region'
              ? (orig?.length && regionPeers ? regionPeers.countryIds : null)
              : orig

        for (const rung of buildSofteningLadder(geoScope, regionPeers)) {
          const { data: retryData, error: retryError } = await adminClient.rpc(
            'discover_profiles',
            ({
              ...scoped.params,
              p_base_location: rung.keepSubCountry ? origBaseLocation : null,
              p_base_country_ids: widen(origBaseCountryIds, rung.countryMode),
              p_country_ids: widen(origCountryIds, rung.countryMode),
              p_roles: effectiveRoles,
              // Mirror the main query's paging exactly, so a softened list
              // pages the same way an unsoftened one does.
              p_limit: requestedOffset > 0 ? DEFAULT_RESULT_LIMIT : resolveResultLimit(query),
              p_offset: requestedOffset,
            } satisfies DiscoverProfilesParams as Database['public']['Functions']['discover_profiles']['Args']),
          )
          // A failed retry must never replace an honest zero with an error —
          // stop widening and let the normal no-results path handle it.
          if (retryError) break
          const retry = retryData as { results: any[]; total: number; has_more: boolean } | null
          if ((retry?.total ?? 0) > 0) {
            rpcResult = retry
            geoSoftening = {
              step: rung.step,
              cityLabel: origBaseLocation,
              countryLabel,
              regionLabel: regionPeers?.regionLabel ?? null,
            }
            break
          }
        }
      }
    }

    if (rpcError) {
      captureException(rpcError, { functionName: 'nl-search', correlationId })
      // PR-3/PR-4: return 200 with kind=soft_error so the frontend renders
      // a calm <SoftErrorCard />. PR-4 adds variation: if the previous turn
      // was already a soft_error, the user gets a different message + chip
      // set so we don't show the same "I had trouble" copy twice.
      const isRepeatSoftError = recoveryContext?.last_kind === 'soft_error'
      const softErrorActions = isRepeatSoftError ? getRepeatedSoftErrorActions() : getSoftErrorActions()
      const softErrorMessage = isRepeatSoftError
        ? "That still didn't go through. Let's try a simpler path."
        : "I had trouble completing that search. Want to try again or broaden it?"
      fireAndForget(logDiscoveryEvent(adminClient, {
        user_id: user.id,
        role: userContext?.role ?? null,
        query_text: query,
        intent: 'error',
        parsed_filters: { _meta: { kind: 'soft_error', error_phase: 'rpc', repeated: isRepeatSoftError, suggested_actions_count: softErrorActions.length } } as any,
        result_count: 0,
        has_qualitative: false,
        llm_provider: llmProvider,
        response_time_ms: Date.now() - startTime,
        error_message: (rpcError as { message?: string })?.message ?? 'discover_profiles RPC failed',
        prompt_tokens: parseMeta.usage?.prompt_tokens ?? null,
        completion_tokens: parseMeta.usage?.completion_tokens ?? null,
        cached_tokens: parseMeta.usage?.cached_tokens ?? null,
        prompt_version: PROMPT_VERSION,
        fallback_used: false,
        retry_count: parseMeta.retry_count,
      }))
      return new Response(
        JSON.stringify({
          success: true,
          data: [],
          total: 0,
          has_more: false,
          parsed_filters: null,
          summary: null,
          ai_message: softErrorMessage,
          kind: 'soft_error' as ResponseKind,
          applied: null,
          suggested_actions: softErrorActions,
        }),
        { status: 200, headers: { ...headers, 'Content-Type': 'application/json' } }
      )
    }

    const result = rpcResult as { results: any[]; total: number; has_more: boolean }

    // Phase 4 — drop profiles the user has already seen in this chat. The
    // count message below uses result.results.length (post-filter), so the
    // headline stays honest. result.total stays as the DB-level match
    // count — has_more semantics are kept conservative.
    if (excludedIds.length > 0) {
      const excludedSet = new Set(excludedIds)
      result.results = result.results.filter((r: any) => !excludedSet.has(r?.id))
    }

    // Production audit B5 — two profiles with the same name + nationality
    // are almost always duplicate accounts of the same person (the platform
    // has a few in the wild). Keep one per (name + nationality), preferring
    // the richer profile by completeness. Defensive about missing fields:
    // rows without a usable name+nationality signature are kept as-is.
    {
      const seenIdentity = new Map<string, { idx: number; pct: number }>()
      const deduped: any[] = []
      for (const r of result.results as any[]) {
        const name = (r?.full_name ?? '').toString().toLowerCase().trim()
        const nat = r?.nationality_country_id
        if (!name || nat == null) { deduped.push(r); continue }
        const key = `${name}|${nat}`
        const pct = r?.profile_completeness_pct ?? 0
        const existing = seenIdentity.get(key)
        if (!existing) {
          seenIdentity.set(key, { idx: deduped.length, pct })
          deduped.push(r)
        } else if (pct > existing.pct) {
          deduped[existing.idx] = r
          seenIdentity.set(key, { idx: existing.idx, pct })
        }
      }
      result.results = deduped
    }

    // ── Result-aware AI message ──────────────────────────────────────
    // When the keyword router enforced a specific entity type, phrase the
    // empty/match copy in those terms ("no clubs found") rather than the
    // generic "no profiles found", and suggest broadening only when it
    // makes sense (e.g. drop the gender filter we auto-seeded).
    const entityNoun = enforcedRole === 'club' ? 'clubs'
      : enforcedRole === 'player' ? 'players'
      : enforcedRole === 'coach' ? 'coaches'
      : enforcedRole === 'brand' ? 'brands'
      : enforcedRole === 'umpire' ? 'umpires'
      : 'profiles'
    // Phase 3e — proper singular forms. The previous slice(-1) trick produced
    // "1 coache" because "coaches" → "coache" instead of "coach". Map-based
    // singularisation handles the -es words correctly.
    const ENTITY_SINGULAR: Record<string, string> = {
      clubs: 'club',
      players: 'player',
      coaches: 'coach',
      brands: 'brand',
      umpires: 'umpire',
      profiles: 'profile',
    }
    let aiMessage: string
    let noResultsFollowUpQuery: string | null = null
    let noResultsMeta: LLMCallMeta | null = null
    if (result.total === 0) {
      // Phase 3e — broaden hint references the auto-seeded category, not gender.
      const broadenHint = categorySource === 'context' && effectiveCategory
        ? ` I filtered by your category (${effectiveCategory.replace('_', ' ')}). Want me to broaden that?`
        : ''
      aiMessage = currentAiLanguage() === 'es'
        ? `No encontré ${entityPluralEs(entityNoun)} que coincidan.${categorySource === 'context' && effectiveCategory ? ` Filtré por tu categoría (${labelForInline(effectiveCategory)}). ¿Quieres que amplíe ese filtro?` : ''}`
        : `I couldn't find any ${entityNoun} matching that.${broadenHint}`
    } else {
      // Count the rows the user can actually see, not result.total (the
      // full match count). On a "Show more" load-more request the count is
      // cumulative — requestedOffset already-shown + this page — so the
      // headline message keeps pace with the growing list.
      const shown = requestedOffset + result.results.length
      const noun = shown === 1 ? (ENTITY_SINGULAR[entityNoun] ?? entityNoun) : entityNoun
      // Headline is the deterministic count phrase only. We *don't* append
      // llmResult.message here — the LLM phrases its own count at parse
      // time, before knowing what was returned, so the two can disagree
      // (audit found "I found 7" + "5 players found across..." stacked).
      //
      // Phase 6 (B11) — geographic narration. When the search constrained
      // by base-location (city or country), name it in the headline so the
      // owner sees what scope they're inside and can broaden if needed.
      // The chip strip already lists this filter; the headline mirror is
      // the one that gets read first.
      // geoLabel originates from the LLM parse of a user query; sanitize
      // before embedding into the chat bubble. The bubble renders as plain
      // text (no innerHTML) so HTML is already safe, but newlines and
      // chat-confusing characters (•, ─, etc.) would still render literally.
      // Restrict to letters / digits / spaces / common name punctuation
      // (- . , ' ()) and cap at 40 chars.
      const rawGeo = baseLocationText ?? (parsed.locations?.[0] ?? null)
      const geoLabel = rawGeo
        ? rawGeo.replace(/[^\p{L}\p{N}\s\-.,'()]/gu, '').trim().slice(0, 40) || null
        : null
      const esSearch = currentAiLanguage() === 'es'
      aiMessage = geoSoftening
        // The user's own scope was empty and we widened it. Say that plainly:
        // the unwidened phrasing below would name a place these results are
        // NOT in, which is precisely the grid-contradicts-the-copy defect
        // this area of the code keeps having to fix.
        ? describeSoftening(geoSoftening.step, {
            noun: esSearch ? entityPluralEs(entityNoun) : entityNoun,
            nounSingular: esSearch ? entitySingularEs(entityNoun) : ENTITY_SINGULAR[entityNoun] ?? entityNoun,
            count: shown,
            cityLabel: geoSoftening.cityLabel,
            countryLabel: geoSoftening.countryLabel,
            regionLabel: geoSoftening.regionLabel,
          })
        : esSearch
          ? (geoLabel
            ? `Encontré ${shown} ${shown === 1 ? entitySingularEs(entityNoun) : entityPluralEs(entityNoun)} con base en ${spanishPlaceName(geoLabel)}. Si quieres ampliar la zona, escribe "ampliar la ubicación".`
            : `Encontré ${shown} ${shown === 1 ? entitySingularEs(entityNoun) : entityPluralEs(entityNoun)} para tu búsqueda.`)
          : geoLabel
            ? `I found ${shown} ${noun} based in ${geoLabel}. Say "broaden the location" to widen this.`
            : `I found ${shown} ${noun} for you.`
    }

    // ── Phase 4 — proactive no-results diagnosis ─────────────────────
    // When a profile search returns 0 AND we have UserContext, run a
    // dedicated LLM pass that combines what was searched + why 0 likely
    // happened + concrete profile-gap diagnosis + acknowledgment of
    // strengths + one concrete follow-up offer. Replaces the templated
    // "I couldn't find any clubs matching that" with something
    // substantive. Failure is non-fatal — we keep the templated message.
    if (result.total === 0 && userContext) {
      try {
        const { result: noResultsResult, meta: nrMeta } = await composeNoResults({
          userQuery: query,
          searchCriteria: parsed,
          effectiveCategory,
          categorySource,
          entityNoun,
          userContext,
        })
        noResultsMeta = nrMeta
        if (noResultsResult.ai_message?.trim()) {
          aiMessage = noResultsResult.ai_message.trim()
        }
        if (noResultsResult.follow_up_query?.trim()) {
          noResultsFollowUpQuery = noResultsResult.follow_up_query.trim()
        }
      } catch (nrError) {
        // Compose pass is non-fatal — fall back to the templated message.
        captureException(nrError, { functionName: 'nl-search', correlationId, extra: { phase: 'compose_no_results' } })
      }
    }

    // ── Qualitative enrichment (opt-in, triggered by LLM) ───────────
    if (llmResult.include_qualitative && result.results.length > 0) {
      try {
        const topIds = result.results.slice(0, 5).map((r: any) => r.id).filter(Boolean)

        if (topIds.length > 0) {
          const [commentsRes, refsRes] = await Promise.all([
            adminClient
              .from('profile_comments')
              .select('profile_id, content, rating, author:profiles!profile_comments_author_profile_id_fkey(full_name, role)')
              .in('profile_id', topIds)
              .eq('status', 'visible')
              .order('created_at', { ascending: false })
              .limit(50),
            adminClient
              .from('profile_references')
              .select('requester_id, endorsement_text, relationship_type, endorser:profiles!profile_references_reference_id_fkey(full_name, role)')
              .in('requester_id', topIds)
              .eq('status', 'accepted')
              .order('accepted_at', { ascending: false })
              .limit(25),
          ])

          // Group by profile (max 10 comments, 5 references each)
          const commentsByProfile = new Map<string, any[]>()
          for (const c of (commentsRes.data || [])) {
            const arr = commentsByProfile.get(c.profile_id) || []
            if (arr.length < 10) { arr.push(c); commentsByProfile.set(c.profile_id, arr) }
          }

          const refsByProfile = new Map<string, any[]>()
          for (const r of (refsRes.data || [])) {
            const arr = refsByProfile.get(r.requester_id) || []
            if (arr.length < 5) { arr.push(r); refsByProfile.set(r.requester_id, arr) }
          }

          const qualData: ProfileQualitativeData[] = topIds.map((pid: string) => {
            const profile = result.results.find((r: any) => r.id === pid)
            return {
              profile_id: pid,
              full_name: profile?.full_name || null,
              role: profile?.role || 'unknown',
              position: profile?.position || null,
              comments: (commentsByProfile.get(pid) || []).map((c: any) => ({
                content: c.content,
                rating: c.rating,
                author_name: c.author?.full_name || null,
                author_role: c.author?.role || null,
              })),
              references: (refsByProfile.get(pid) || []).map((r: any) => ({
                endorsement_text: r.endorsement_text,
                relationship_type: r.relationship_type,
                endorser_name: r.endorser?.full_name || null,
                endorser_role: r.endorser?.role || null,
              })),
            }
          })

          const hasAnyData = qualData.some(p => p.comments.length > 0 || p.references.length > 0)
          if (hasAnyData) {
            step('write', 'Writing your answer')
            const { text: synthesis, meta } = await synthesizeQualitativeInsights(qualData, query)
            synthMeta = meta
            if (synthesis) aiMessage += `\n\n${synthesis}`
          }
        }
      } catch (qualError) {
        // Synthesis is opt-in enrichment; any failure (including provider
        // rate limit) is non-fatal. The user already has RPC results — we
        // just skip the qualitative summary for this response.
        captureException(qualError, { functionName: 'nl-search', correlationId, extra: { phase: 'synthesis' } })
      }
    }

    // ── Phase 6 — rule-based per-row fit_level (replaces composeShortlist) ─
    // The Phase 4 LLM shortlist pass produced non-deterministic tiers (same
    // candidate scored Strong / Good / Needs-info across re-runs) and a
    // summary_message that overrode the deterministic count phrase. Both
    // root-caused the production count-mismatch + tier-flip bugs (B13/B16).
    //
    // Replacement: a deterministic scorer + bio-credential scan (B14). All
    // returned rows already match the search criteria (hard filters in
    // discover_profiles), so this reflects PROFILE STRENGTH only. Same
    // input → same tier, every time. Zero LLM cost. Bio prose (World Cup /
    // NCAA / Pan Am) flows into both bullets and score, closing the
    // "real ceiling" gap where decorated profiles ranked behind weaker ones.
    //
    // Telemetry vars retained at zero — the next clean-up pass can drop the
    // shortlist_* columns from discovery_events once nothing reads them.
    // Annotated via `as` (not `: T = null`) so const-narrowing keeps the
    // `LLMCallMeta | null` union instead of collapsing to bare `null`, which
    // would make the optional-chained `shortlistMeta?.usage` accesses below
    // resolve their non-null branch to `never`. Runtime value stays null —
    // the shortlist LLM pass is retired and these telemetry fields stay zero.
    const shortlistMeta = null as LLMCallMeta | null
    const shortlistMalformed = false
    const shortlistByProfileId = new Map<string, unknown>()

    // Phase 3 / Phase 6 — batch-fetch career_history + bios for every
    // result profile (one query each). Highlights + fit_level both consume
    // them, so we share the maps. Non-fatal: a failure just leaves
    // highlights empty and fit_level at "needs_more_info" — never breaks
    // the response.
    const highlightsByProfileId = new Map<string, string[]>()
    const careerByUser = new Map<string, CareerRow[]>()
    const bioByUser = new Map<string, string | null>()
    const bioCredCountByUser = new Map<string, number>()
    try {
      const profileIds = result.results
        .map((r: any) => r?.id)
        .filter((id: unknown): id is string => typeof id === 'string')
      if (profileIds.length > 0) {
        // allSettled — one query failing must not poison the other. A
        // career_history failure would otherwise leave bios un-fetched and
        // collapse every row to "needs_more_info" silently.
        const [careerSettled, bioSettled] = await Promise.allSettled([
          adminClient
            .from('career_history')
            .select('user_id, entry_type, club_name, location_country, highlights, start_date, end_date')
            .in('user_id', profileIds),
          adminClient
            .from('profiles')
            .select('id, bio')
            .in('id', profileIds),
        ])
        if (careerSettled.status === 'fulfilled') {
          for (const row of ((careerSettled.value.data ?? []) as (CareerRow & { user_id: string })[])) {
            const arr = careerByUser.get(row.user_id) ?? []
            arr.push(row)
            careerByUser.set(row.user_id, arr)
          }
        } else {
          captureException(careerSettled.reason, { functionName: 'nl-search', correlationId, extra: { phase: 'career_fetch' } })
        }
        if (bioSettled.status === 'fulfilled') {
          for (const row of ((bioSettled.value.data ?? []) as { id: string; bio: string | null }[])) {
            bioByUser.set(row.id, row.bio ?? null)
            bioCredCountByUser.set(row.id, detectBioCredentials(row.bio).length)
          }
        } else {
          captureException(bioSettled.reason, { functionName: 'nl-search', correlationId, extra: { phase: 'bio_fetch' } })
        }
        for (const r of result.results) {
          if (r?.id) {
            const enriched = { ...r, bio: bioByUser.get(r.id) ?? null }
            highlightsByProfileId.set(r.id, buildProfileHighlights(careerByUser.get(r.id) ?? [], enriched))
          }
        }
      }
    } catch (highlightsError) {
      captureException(highlightsError, {
        functionName: 'nl-search',
        correlationId,
        extra: { phase: 'profile_highlights' },
      })
    }

    const augmentedResults = result.results.map((r: any) => {
      const highlights = r?.id ? highlightsByProfileId.get(r.id) : undefined
      const career = r?.id ? (careerByUser.get(r.id) ?? []) : []
      const bioCredCount = r?.id ? (bioCredCountByUser.get(r.id) ?? 0) : 0
      const fit_level = fitLevelForDiscoverResult(r, career, bioCredCount)
      const withHighlights = highlights && highlights.length > 0 ? { ...r, highlights } : r
      // International experience — three-tier provenance rides on each card.
      // 'verified' carries the matched career entry; 'self_described' is
      // always labelled as unverified; nationality-only rows can't appear
      // here at all (the restrict set excludes them by construction).
      if (intlActive && r?.id) {
        const prov = intlProvenance.get(r.id) ?? null
        return {
          ...withHighlights,
          fit_level,
          provenance: prov,
          provenance_label: prov === 'verified'
            ? (intlVerifiedLabel.get(r.id) ?? null)
            : prov === 'self_described'
              ? 'Mentions it in their bio (not verified)'
              : null,
        }
      }
      return { ...withHighlights, fit_level }
    })

    // Phase 1c — a compound multi-role search gets its own message: the
    // per-role breakdown ("2 players and 1 coach") can't be expressed
    // through enforcedRole's single noun. Set last so it also wins over any
    // composeShortlist summary_message applied above.
    if (isCompound && result.total > 0) {
      aiMessage = buildCompoundMessage(roleCounts, result.results)
    }

    // Production audit fix — the LLM parse often emits only one role for
    // a compound query ("3 players and 1 coach" → roles:['player']), so
    // the "Filters applied" chip strip missed Coach. Overwrite parsed.roles
    // with the actual roles searched so the chips match the results.
    if (isCompound) {
      parsed.roles = Array.from(new Set(roleCounts.map(rc => rc.role)))
    }

    // ── Phase 1A envelope: build applied + kind + suggested_actions ──────
    // The applied block summarizes what was actually searched in human-readable
    // form. The new frontend uses this for the no-results card; old frontend
    // ignores it. role_summary is the single field most likely to be embedded
    // verbatim into UI copy ("I searched for {role_summary} based on your
    // profile...").
    const ENTITY_PLURAL: Record<string, AppliedSearch['entity']> = {
      player: 'players',
      coach: 'coaches',
      club: 'clubs',
      brand: 'brands',
      umpire: 'umpires',
    }
    const appliedEntity = enforcedRole ? ENTITY_PLURAL[enforcedRole] ?? null : null
    const applied: AppliedSearch = {
      entity: appliedEntity,
      // Phase 3e — primary label is the hockey category. Legacy gender_label
      // is still populated for one cycle so frontends mid-deploy don't show
      // empty chips for adult_men/adult_women.
      category_label: effectiveCategory,
      gender_label: effectiveGender,
      location_label: baseLocationText,
      age: (parsed.min_age != null || parsed.max_age != null)
        ? { min: parsed.min_age, max: parsed.max_age }
        : undefined,
      role_summary: '',
    }
    applied.role_summary = currentAiLanguage() === 'es' ? buildRoleSummaryEs(applied) : buildRoleSummary(applied)

    const responseKind: ResponseKind = result.total === 0 ? 'no_results' : 'results'
    // Chips only on no_results in PR-1 (refine chips for results land in Package B).
    let suggestedActions: SuggestedAction[] = responseKind === 'no_results'
      ? getNoResultsActions(applied, userContext?.role ?? null)
      : []
    // Phase 4 — when the no-results compose pass produced a concrete
    // follow-up query, prepend it as the lead chip. The deterministic
    // catalog stays as supporting actions — but the LLM's contextual
    // suggestion ("Want me to search clubs in Spain anyway?") is the
    // most actionable and goes first.
    if (noResultsFollowUpQuery) {
      // Truncate the chip label to keep the strip tidy. The full query
      // still goes to the backend on tap.
      const label = noResultsFollowUpQuery.length > 38
        ? noResultsFollowUpQuery.slice(0, 35).trim() + '…'
        : noResultsFollowUpQuery
      const followUpAction: SuggestedAction = {
        label,
        intent: { type: 'free_text', query: noResultsFollowUpQuery },
      }
      suggestedActions = [followUpAction, ...suggestedActions].slice(0, 4)
    }

    // ── International experience: honesty contract (composed in CODE) ────
    // The LLM summary narrated the original bug ("Showing player profiles
    // from Argentina, searching for national team experience"), so for this
    // intent the message is assembled here and never delegated.
    if (intlActive && ie) {
      // Spanish (Spanish quality pass 2026-11-16): the same honesty contract,
      // composed in code too; the country in Spanish from its ISO code.
      const esIntl = currentAiLanguage() === 'es'
      const countryEs = intlCountryLabel ? countryNameEs(intlCountryCode, intlCountryLabel) : null
      const tournamentsText = ie.tournaments?.length ? ie.tournaments.map((k) => k.replace(/_/g, ' ')).join(' / ') : null
      const expEs = countryEs
        ? `experiencia verificada en la selección de ${countryEs}`
        : tournamentsText ? `experiencia verificada en ${tournamentsText}` : 'experiencia internacional verificada'
      const what = intlCountryLabel
        ? `${intlCountryLabel} national-team`
        : (ie.tournaments?.length
            ? ie.tournaments.map((k) => k.replace(/_/g, ' ')).join(' / ')
            : 'international')
      if (result.total > 0) {
        const vShown = result.results.filter((r: any) => intlProvenance.get(r?.id) === 'verified').length
        const sShown = result.results.filter((r: any) => intlProvenance.get(r?.id) === 'self_described').length
        const parts: string[] = []
        if (esIntl) {
          if (vShown > 0) parts.push(`${vShown} con ${expEs} en su trayectoria`)
          if (sShown > 0) parts.push(`${sShown} que ${sShown === 1 ? 'lo menciona' : 'lo mencionan'} en su biografía (sin verificar)`)
        } else {
          if (vShown > 0) parts.push(`${vShown} with verified ${what} experience in their career history`)
          if (sShown > 0) parts.push(`${sShown} who mention it in their bio (not verified)`)
        }
        aiMessage = parts.length
          ? (esIntl ? `Encontré ${parts.join(' y ')}.` : `Found ${parts.join(', and ')}.`)
          : aiMessage
      } else {
        let pivot = ''
        if (intlCountryIds?.length && intlCountryLabel) {
          try {
            const { data: cntData } = await adminClient.rpc('discover_profiles', ({
              ...baseDiscoverParams,
              p_restrict_profile_ids: null,
              p_nationality_country_ids: intlCountryIds,
              p_search_text: null,
              p_roles: effectiveRoles,
              p_limit: 1,
              p_offset: 0,
            } satisfies DiscoverProfilesParams as unknown as Database['public']['Functions']['discover_profiles']['Args']))
            const natTotal = (cntData as { total?: number } | null)?.total ?? 0
            if (natTotal > 0) {
              const nounEs = natTotal === 1 ? entitySingularEs(entityNoun) : entityPluralEs(entityNoun)
              pivot = esIntl
                ? ` En Hockia ${natTotal === 1 ? 'hay 1' : `hay ${natTotal}`} ${nounEs} de ${countryEs} (por nacionalidad). ¿Quieres ver esos perfiles?`
                : ` ${natTotal} ${intlCountryLabel} ${entityNoun} (by nationality) ${natTotal === 1 ? 'is' : 'are'} on HOCKIA. Want to see them?`
              const pivotAction: SuggestedAction = esIntl
                ? {
                  label: `Ver ${entityPluralEs(entityNoun)} de ${countryEs}`,
                  intent: { type: 'free_text', query: `${entityPluralEs(entityNoun)} de ${countryEs}` },
                }
                : {
                  label: `Show ${intlCountryLabel} ${entityNoun}`,
                  intent: { type: 'free_text', query: `${entityNoun} from ${intlCountryLabel}` },
                }
              suggestedActions = [pivotAction, ...suggestedActions].slice(0, 4)
            }
          } catch { /* pivot count is best-effort; the honest zero stands alone */ }
        }
        aiMessage = esIntl
          ? `Todavía no hay ${entityPluralEs(entityNoun)} con ${expEs} en Hockia.${pivot}`
          : `No ${entityNoun} with verified ${what} experience on HOCKIA yet.${pivot}`
      }
    }

    // ── Analytics logging ────────────────────────────────────────────────
    // Phase 0 enrichment: stash the routing decision into parsed_filters._meta
    // so we can prove (or disprove) that the keyword router is actually
    // overriding the LLM and producing entity-pure results.
    const parsedWithMeta = {
      ...parsed,
      _meta: {
        router_entity_type: intent.entity_type,
        router_confidence: intent.confidence,
        router_signals: intent.matched_signals,
        llm_selected_tool: llmSelectedTool,
        backend_forced_search: backendForcedSearch,
        forced_entity_type: backendForcedSearch ? intent.entity_type : null,
        forced_reason: forcedReason,
        enforced_role: enforcedRole,
        filter_source: filterSource,
        category_source: categorySource,
        gender_source: categorySource,  // alias kept for telemetry continuity
        effective_roles: effectiveRoles,
        effective_category: effectiveCategory,
        effective_gender: effectiveGender,
        // Phase 1A telemetry additions
        kind: responseKind,
        applied_role_summary: applied.role_summary,
        // Filters dropped because the targeted role(s) cannot satisfy them
        // (e.g. a position on a club search). Empty in the normal case; when
        // non-empty it explains on the admin Discovery screen why a query
        // returned different results than the raw parse implies.
        dropped_role_filters: droppedRoleFilters,
        // "clubs looking for forwards" — how many organisations had a matching
        // open vacancy. null when the query wasn't a recruiting search.
        recruiting_vacancy_publishers: recruitingRestrictIds
          ? (recruitingRestrictIds[0] === '00000000-0000-0000-0000-000000000000'
              ? 0
              : recruitingRestrictIds.length)
          : null,
        // Set when a geographic search found nothing in the user's own scope
        // and was widened. On the admin Discovery screen this separates "we
        // had nothing nearby" from "we had nothing at all" — two very
        // different coverage problems that both used to read as one zero.
        geo_softened_to: geoSoftening?.step ?? null,
        geo_softened_from: geoSoftening
          ? (geoSoftening.cityLabel ?? geoSoftening.countryLabel ?? null)
          : null,
        suggested_actions_count: suggestedActions.length,
        // Phase 4 MVP-A telemetry — shortlist composition
        shortlist_used: shortlistByProfileId.size > 0,
        shortlist_rows_returned: shortlistByProfileId.size,
        shortlist_malformed: shortlistMalformed,
        // Phase 4 — no-results compose telemetry
        no_results_composed: result.total === 0 && !!noResultsMeta,
        no_results_follow_up: noResultsFollowUpQuery !== null,
        // International-experience telemetry (design doc §11) — hit-rate on
        // this intent class is one SQL query over discovery_events.
        intl_active: intlActive,
        intl_binding_source: intlBindingSource,
        intl_verified_count: intlVerifiedCount,
        intl_self_described_count: intlSelfDescribedCount,
      },
    }
    fireAndForget(logDiscoveryEvent(adminClient, {
      user_id: user.id,
      role: userContext?.role ?? null,
      query_text: query,
      intent: 'search',
      parsed_filters: parsedWithMeta as any,
      result_count: result.total,
      has_qualitative: llmResult.include_qualitative === true && result.results.length > 0,
      llm_provider: llmProvider,
      response_time_ms: Date.now() - startTime,
      error_message: null,
      // Phase 4 — sum tokens across all 4 LLM passes (parse + synth +
      // shortlist + no_results) so cost-per-query stays comparable across
      // provider switches.
      prompt_tokens: sumNullable(sumNullable(sumNullable(parseMeta.usage?.prompt_tokens ?? null, synthMeta?.usage?.prompt_tokens ?? null), shortlistMeta?.usage?.prompt_tokens ?? null), noResultsMeta?.usage?.prompt_tokens ?? null),
      completion_tokens: sumNullable(sumNullable(sumNullable(parseMeta.usage?.completion_tokens ?? null, synthMeta?.usage?.completion_tokens ?? null), shortlistMeta?.usage?.completion_tokens ?? null), noResultsMeta?.usage?.completion_tokens ?? null),
      cached_tokens: sumNullable(sumNullable(sumNullable(parseMeta.usage?.cached_tokens ?? null, synthMeta?.usage?.cached_tokens ?? null), shortlistMeta?.usage?.cached_tokens ?? null), noResultsMeta?.usage?.cached_tokens ?? null),
      prompt_version: PROMPT_VERSION,
      fallback_used: false,
      retry_count: parseMeta.retry_count + (synthMeta?.retry_count ?? 0) + (shortlistMeta?.retry_count ?? 0) + (noResultsMeta?.retry_count ?? 0),
    }))

    // ── Response ────────────────────────────────────────────────────────
    return new Response(
      JSON.stringify({
        success: true,
        data: augmentedResults,
        total: result.total,
        has_more: result.has_more,
        parsed_filters: parsed,
        summary: scrubInternalValues(parsed.summary || `Found ${result.total} result${result.total === 1 ? '' : 's'}.`),
        ai_message: scrubInternalValues(aiMessage),
        // Phase 1A envelope additions (PR-1, additive only).
        kind: responseKind,
        applied,
        suggested_actions: suggestedActions,
        // Phase 4 audit — frontend uses this to skip the collapse-to-3
        // when the user explicitly asked for mixed roles ("3 players and
        // 1 coach"), so the headline count matches what's visible.
        is_compound: isCompound,
      }),
      { status: 200, headers: { ...headers, 'Content-Type': 'application/json' } }
    )

  } catch (error) {
    const err = error instanceof Error ? error : new Error('Unknown error')
    captureException(err, { functionName: 'nl-search', correlationId })

    // If all prerequisites were validated before the failure, attempt a
    // graceful keyword-search fallback. Covers LLM timeouts, provider
    // rate-limits, transient 5xx, and unexpected LLM errors alike.
    if (pendingQuery && pendingUserId && pendingAdminClient) {
      // PR-4 QA fix: keyword fallback only applies to search-shaped intents.
      // Knowledge / self_advice / self_profile / greeting / unknown intents
      // would land on a no_results card with unrelated chips ("Show all clubs"
      // for a "what is a penalty corner?" query). For those, return
      // soft_error directly so the user gets calm copy + retry chips.
      const NON_SEARCH_INTENTS = new Set(['knowledge', 'self_advice', 'self_profile', 'greeting'])
      if (pendingIntentEntityType && NON_SEARCH_INTENTS.has(pendingIntentEntityType)) {
        const softErrorActions = pendingIsRepeatSoftError
          ? getRepeatedSoftErrorActions()
          : getSoftErrorActions()
        const softErrorMessage = pendingIsRepeatSoftError
          ? "That still didn't go through. Let's try a simpler path."
          : "I had trouble generating that answer. Want to try again, or ask something else?"
        fireAndForget(logDiscoveryEvent(pendingAdminClient, {
          user_id: pendingUserId,
          role: pendingUserRole,
          query_text: pendingQuery,
          intent: 'error',
          parsed_filters: { _meta: { kind: 'soft_error', error_phase: 'llm_non_search', repeated: pendingIsRepeatSoftError, suggested_actions_count: softErrorActions.length, intent_entity_type: pendingIntentEntityType } } as any,
          result_count: 0,
          has_qualitative: false,
          llm_provider: llmProvider,
          response_time_ms: Date.now() - startTime,
          error_message: err.message,
          prompt_tokens: null,
          completion_tokens: null,
          cached_tokens: null,
          prompt_version: PROMPT_VERSION,
          fallback_used: false,
          retry_count: 0,
        }))
        return new Response(
          JSON.stringify({
            success: true,
            data: [],
            total: 0,
            has_more: false,
            parsed_filters: null,
            summary: null,
            ai_message: softErrorMessage,
            kind: 'soft_error' as ResponseKind,
            applied: null,
            suggested_actions: softErrorActions,
          }),
          { status: 200, headers: { ...headers, 'Content-Type': 'application/json' } }
        )
      }
      return runKeywordFallback({
        adminClient: pendingAdminClient,
        rawQuery: pendingQuery,
        userId: pendingUserId,
        userRole: pendingUserRole,
        startTime,
        llmProvider,
        originalError: err,
        parseRetryCount: 0,
        headers,
        correlationId,
        isRepeatSoftError: pendingIsRepeatSoftError,
        offset: pendingOffset,
      })
    }

    // Failed before the query was validated — nothing to fall back to.
    return new Response(
      JSON.stringify({ success: false, error: err.message }),
      { status: 500, headers: { ...headers, 'Content-Type': 'application/json' } }
    )
  }
}
