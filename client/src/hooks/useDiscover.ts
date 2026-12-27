import { create } from 'zustand'
import { supabase } from '@/lib/supabase'
import { logger } from '@/lib/logger'
import { reportSupabaseError } from '@/lib/sentryHelpers'
import { useAuthStore } from '@/lib/auth'
import { currentLanguage } from '@/i18n'
import { aiAllowed, allDone, applyStep, streamNlSearch, type AiStep } from '@/lib/aiStream'
import { useHockiaAiSheet, type AiScreen, type AiScreenKind } from '@/components/hockiaAi/hockiaAiSheetStore'
import { chatKind, chatSummary, chatTitle, forStorage, loadChat, saveChat } from '@/lib/aiChats'
import { uuid } from '@/lib/uuid'

/** Invoke nl-search, refreshing the session ONCE on a 401 then retrying. A native
 *  Capacitor session can go stale after the app is backgrounded (the refresh
 *  timer is suspended), so the first call may send an expired token and the edge
 *  function's getUser() returns 401. Refreshing + retrying self-heals it instead
 *  of surfacing "I had trouble connecting". A genuinely dead session (refresh
 *  throws) falls through to the normal error path. */
export async function invokeNlSearch(input: Record<string, unknown>) {
  if (!(await aiAllowed())) return { data: null, error: new Error('ai_consent_declined') }
  // The member's interface language: Hockia AI answers in it.
  const body = { ...input, locale: currentLanguage() }
  let res = await supabase.functions.invoke('nl-search', { body })
  const status = (res.error as { context?: Response } | null)?.context?.status
  if (res.error && status === 401) {
    await supabase.auth.refreshSession().catch(() => { /* dead session → retry 401s → normal error path */ })
    res = await supabase.functions.invoke('nl-search', { body })
  }
  return res
}

/**
 * Hockia AI opened from one opening's applicants screen (or an applicant
 * under it): nl-search answers people questions from those applicants first,
 * with "Search all of Hockia" one tap away (founder ruling 2026-11-30).
 */
const APPLICANTS_PATH = /^\/dashboard\/opportunities\/([^/]+)\/applicants(?:\/[^/]+)?\/?$/
export function applicantsContextFor(pathname: string): { applicants_context?: { opportunity_id: string } } {
  const m = APPLICANTS_PATH.exec(pathname)
  return m ? { applicants_context: { opportunity_id: decodeURIComponent(m[1]) } } : {}
}
/** The screen the sheet is opened over (slice 5), sent while the context chip is on. Old servers ignore it. */
export function screenField(screen: AiScreen | null): { screen?: AiScreenKind } {
  return screen ? { screen: screen.kind } : {}
}
function currentScreenField() {
  return screenField(useHockiaAiSheet.getState().screen)
}
function currentApplicantsContext() {
  return typeof window === 'undefined' ? {} : applicantsContextFor(window.location.pathname)
}

export interface DiscoverResult {
  id: string
  full_name: string | null
  username: string | null
  avatar_url: string | null
  role: string
  position: string | null
  secondary_position: string | null
  gender: string | null
  /** Phase 3e — hockey-category fields piped through the discover_profiles RPC. */
  playing_category: string | null
  coaching_categories: string[] | null
  umpiring_categories: string[] | null
  age: number | null
  nationality_country_id: number | null
  nationality2_country_id: number | null
  nationality_name: string | null
  nationality2_name: string | null
  flag_emoji: string | null
  flag_emoji2: string | null
  base_location: string | null
  base_country_name: string | null
  current_club: string | null
  current_world_club_id: string | null
  open_to_play: boolean
  open_to_coach: boolean
  open_to_opportunities: boolean
  accepted_reference_count: number
  career_entry_count: number
  accepted_friend_count: number
  last_active_at: string | null
  coach_specialization: string | null
  coach_specialization_custom: string | null
  // Phase 6 — rule-based per-row fit tier. Replaces the Phase 4 LLM
  // compose_shortlist pass: deterministic, no LLM call, applied to every
  // returned row. The card uses this to render the fit-level pill.
  fit_level?: 'strong_match' | 'possible_match' | 'needs_more_info'
  // Phase 3 — rule-based Journey highlights (national-team selection, club
  // experience, references, stated achievements). Up to 4, shown in the
  // result card's expanded drawer. Absent when the profile has no Journey.
  highlights?: string[]
  /** International-experience provenance (only present when that filter is
   * active). 'verified' = career_history entry; 'self_described' = bio
   * mention, never presented as verified. */
  provenance?: 'verified' | 'self_described' | null
  provenance_label?: string | null
  // Phase 4 MVP-B — World directory club row. When result_type is
  // 'world_club', the row represents an entry from the World directory
  // (a global field-hockey club registry) rather than a claimed HOCKIA
  // profile. result_type defaults to 'profile' when absent. Claimed
  // world_clubs link to a profile via claimed_profile_id; unclaimed ones
  // navigate to the country directory page.
  result_type?: 'profile' | 'world_club'
  claimed?: boolean
  claimed_profile_id?: string | null
  league_name?: string | null
  province_name?: string | null
  country_code?: string | null
}

export interface ParsedFilters {
  roles?: string[]
  positions?: string[]
  /** @deprecated Phase 3e — superseded by target_category. The backend
   * accepts both for one cycle so a stale frontend keeps working. */
  gender?: string
  /** Phase 3e — hockey-category filter. One of adult_women, adult_men,
   * girls, boys, mixed. */
  target_category?: string
  min_age?: number
  max_age?: number
  eu_passport?: boolean
  nationalities?: string[]
  locations?: string[]
  availability?: string
  min_references?: number
  min_career_entries?: number
  leagues?: string[]
  countries?: string[]
  coach_specializations?: string[]
  text_query?: string
  sort_by?: string
  summary?: string
}

// ── Phase 1A response envelope (shipped with PR-1 backend) ──────────────

export type ResponseKind =
  | 'text'                  // generic chat reply — knowledge / greeting / self-advice
  | 'results'               // search returned matches
  | 'no_results'            // search ran, returned zero
  | 'soft_error'            // transient failure — calm UI (wired in PR-3)
  | 'clarifying_question'   // medium-confidence intent (wired in PR-4)
  | 'canned_redirect'       // opportunity / product redirects
  | 'recommendation'        // Phase 5 — owner recruitment recommendations
  | 'opportunity_results'   // open roles a player / coach can apply to
  | 'cap_reached'           // daily question cap hit — HTTP 200, no LLM call, data empty

export interface AppliedSearch {
  entity: 'clubs' | 'players' | 'coaches' | 'brands' | 'umpires' | null
  /** Phase 3e — primary category label. Optional so old responses without
   * the field still type-check (the chip falls back to gender_label). */
  category_label?: string | null
  /** @deprecated Phase 3e — superseded by category_label but kept on the
   * wire for one cycle for back-compat. */
  gender_label: string | null
  location_label: string | null
  age?: { min?: number; max?: number }
  /** Human-readable summary the UI drops verbatim into copy. */
  role_summary: string
}

export type SuggestedActionIntent =
  | { type: 'free_text'; query: string; /** The prompt in the member's language, for their bubble. */ shown?: string }
  | { type: 'retry' }
  | { type: 'clear' }
  /** Client-only (Hockia AI v2): leave the chat for an in-app route. The
   *  message components navigate; the store never does. */
  | { type: 'navigate'; route: string }

export interface SuggestedAction {
  label: string
  intent: SuggestedActionIntent
}

export interface ClarifyingOption {
  label: string
  routed_query: string
  /** One line on what picking it does (choice card, 2026-10-18). */
  description?: string
  /** Hockia AI's suggestion: listed first, badged "Recommended". */
  recommended?: boolean
}

/** Platform-help CTA — an explicit in-app destination the assistant
 *  resolved from the HOCKIA feature map. Rendered as a navigation button
 *  by CannedRedirectCard. */
export interface DiscoverCta {
  label: string
  route: string
}

/**
 * Phase 5 — one recommended applicant from the owner's own pipeline. The
 * bullets are rule-based on the backend; every line is traceable to a
 * specific data point on the applicant's profile.
 */
export interface RecommendationRow {
  applicant_id: string
  applicant_name: string | null
  applicant_role: string
  applicant_avatar_url: string | null
  opening_id: string
  opening_title: string
  opening_position: string
  /** DB triage value: pending | shortlisted | maybe. Never 'rejected' here
   *  — the ranker excludes those. */
  triage: 'pending' | 'shortlisted' | 'maybe'
  /** User-facing label shown on the Applicants screen
   *  (Unsorted / Top pick / Maybe). */
  triage_label: string
  fit_level: 'strong_match' | 'possible_match' | 'needs_more_info'
  bullets: string[]
  /** Up to one neutral caveat — the most notable signal MISSING on a
   *  recommended applicant. Shown after the positive bullets so the owner
   *  sees what the AI weighed and what it didn't. */
  caveats?: string[]
  /** Path to the applicant's public profile — wired to the "Review
   *  applicant" CTA. */
  navigate_to: string
}

/**
 * One open role returned to a player / coach asking Hockia AI for roles.
 * Every field is display-ready (labels, never enum values) and nothing
 * scores the viewer — no match level, applicant count or reply time.
 */
export interface OpportunityResultItem {
  id: string
  title: string
  position_label: string | null
  category_label: string | null
  location_label: string | null
  organization: string | null
  logo_url: string | null
  benefit_labels: string[]
  deadline: string | null
  navigate_to: string
  /** League of the publishing club when known (not sent today; the row
   *  falls back to location_label). */
  league_label?: string | null
}

export interface DiscoverResponse {
  success: boolean
  data: DiscoverResult[]
  total: number
  has_more: boolean
  parsed_filters: ParsedFilters | null
  summary: string | null
  ai_message: string
  error?: string

  // Phase 1A (PR-1 backend / PR-2 frontend) — all optional, additive.
  kind?: ResponseKind
  applied?: AppliedSearch | null
  suggested_actions?: SuggestedAction[]
  clarifying_options?: ClarifyingOption[]
  /** Platform-help — explicit navigation CTA (canned_redirect responses). */
  cta?: DiscoverCta | null
  /** Compound multi-role search ("2 players and 1 coach") — the UI uses
   *  this to skip the collapse-to-3, so the headline count matches what's
   *  visible. */
  is_compound?: boolean
  /** Phase 5 — recommendation cards for the recruitment intent. */
  recommendations?: RecommendationRow[]
  /** Phase 5 — single-line nudge about other openings worth visiting. */
  secondary_note?: string | null
  /** Candidate role search — open roles the viewer can apply to. */
  opportunities?: OpportunityResultItem[]
  /** Candidate role search — human-readable labels of what was searched. */
  opportunity_filters?: string[]
  /** Candidate role search — size of the open-role pool the answer came
   *  from ("From N open roles"). Absent when unknown. */
  open_roles_total?: number
}

// ── Chat message types ──────────────────────────────────────────────────

export interface DiscoverChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  /** A prepared prompt as the member read it (their language). `content` is the English prompt Hockia AI reads. */
  shown?: string
  results?: DiscoverResult[]
  parsed_filters?: ParsedFilters | null
  total?: number
  /** Phase 1b — backend has further results past what's currently loaded. */
  has_more?: boolean
  /** Phase 1b — the query that produced this results message; "Show more"
   *  replays it with an offset to page in the next distinct batch. */
  search_query?: string
  /** Phase 1b — a "Show more" fetch is currently in flight for this message. */
  loading_more?: boolean
  /** Compound multi-role search — frontend suppresses the collapse-to-3
   *  so every requested role is visible. */
  is_compound?: boolean
  /** Phase 5 — recommendation cards for an owner-recruitment response. */
  recommendations?: RecommendationRow[]
  /** Phase 5 — optional nudge below the cards ("you also have N pending
   *  applicants on your Midfielder opening — want me to surface those?"). */
  secondary_note?: string | null
  /** Candidate role search — open roles + the searched-for labels. */
  opportunities?: OpportunityResultItem[]
  opportunity_filters?: string[]
  open_roles_total?: number
  timestamp: number
  status: 'sending' | 'complete' | 'error'
  error?: string

  // Phase 1A — set on assistant messages when the backend supplied them.
  kind?: ResponseKind
  applied?: AppliedSearch | null
  suggested_actions?: SuggestedAction[]
  clarifying_options?: ClarifyingOption[]
  cta?: DiscoverCta | null
}

interface HistoryTurn {
  role: 'user' | 'assistant'
  content: string
}

/**
 * Collect IDs of every profile the user has already seen in this
 * conversation. Passed to nl-search as `excluded_ids` so a follow-up
 * search ("show me different players") returns genuinely new faces
 * instead of re-surfacing the first answer. Capped at 30 to keep the
 * request body small.
 */
function collectShownProfileIds(messages: DiscoverChatMessage[]): string[] {
  const ids = new Set<string>()
  for (const m of messages) {
    if (m.role !== 'assistant' || m.kind !== 'results' || !m.results) continue
    for (const r of m.results) {
      if (typeof r.id === 'string') ids.add(r.id)
    }
  }
  return Array.from(ids).slice(-30)
}

// ── Zustand store — persists across navigation ──────────────────────────

interface DiscoverChatStore {
  messages: DiscoverChatMessage[]
  isPending: boolean
  /** Live steps of the question in flight (nl-search event stream); kept,
   *  all done, until the next question so the sheet can fade them out. */
  steps: AiStep[]
  /** The assistant message whose text is still being revealed word by word. */
  revealId: string | null
  finishReveal: () => void
  /** `extra` joins the request body, e.g. a role question: { mode: 'role_ask', opportunity_id } (handoff B4).
   *  `meta.roleLabel` names the role in the chat history row ("Lazio Hockey"). */
  sendMessage: (query: string, extra?: Record<string, unknown>, meta?: { roleLabel?: string; shown?: string }) => Promise<void>
  /** Saved conversation this chat writes to (handoff C2 history); null until the first answer. */
  chatId: string | null
  /** The role a role chat is about, for its history row. */
  chatRoleLabel: string | null
  /** Show a saved chat again; following questions continue it. A role chat keeps its role label. */
  openChat: (id: string, roleLabel?: string | null) => Promise<void>
  /**
   * Phase 1A — submit a structured action (chip tap). Free-text intents
   * become a new user message + LLM round-trip. `retry` resubmits the most
   * recent user query. `clear` empties the chat.
   */
  submitAction: (intent: SuggestedActionIntent) => void
  /**
   * Phase 1b — "Show more": append the next distinct batch of results to an
   * existing results message via offset pagination. Does not touch the
   * global `isPending` flag — it drives a per-message `loading_more` state
   * so the composer and the main thread stay interactive.
   */
  loadMore: (messageId: string) => Promise<void>
  clearChat: () => void
  /** The context chip's ✕ (rebrand page 17): this conversation stops using
   *  the screen or goal context; the goal is no longer read server-side. */
  contextOff: boolean
  setContextOff: (off: boolean) => void
  /** The goal chip is showing (set by the sheet). The server reads the
   *  member's private goal only then: a goal the member can't see never
   *  shapes their answers, and ✕ turns it off for every request of the chat. */
  goalOn: boolean
  setGoalOn: (on: boolean) => void
}

/** Request field for the member's goal: absent means "use it" (older native
 *  clients never send it), so every other chat says use_goal: false. */
export function goalField(goalOn: boolean): { use_goal?: false } {
  return goalOn ? {} : { use_goal: false }
}

/** Serialised saves so a fast second answer never creates a second row. */
let saveQueue: Promise<unknown> = Promise.resolve()

function persistChat(get: () => DiscoverChatStore, set: (p: Partial<DiscoverChatStore>) => void) {
  if (!useAuthStore.getState().user) return
  saveQueue = saveQueue.then(async () => {
    const { messages, chatId, chatRoleLabel } = get()
    const stored = forStorage(messages)
    if (!stored.some((m) => m.role === 'assistant')) return
    try {
      const id = await saveChat(chatId, {
        kind: chatKind(stored, chatRoleLabel !== null),
        title: chatTitle(stored),
        summary: chatRoleLabel ?? chatSummary(stored),
        messages: stored,
      })
      // Cleared or switched while saving: don't attach the old row to the new chat.
      if (get().messages.length && get().chatId === chatId) set({ chatId: id })
    } catch (err) {
      logger.warn('[useDiscoverChat] could not save the chat', err)
    }
  })
}

export const useDiscoverChat = create<DiscoverChatStore>((set, get) => ({
  messages: [],
  isPending: false,
  steps: [],
  revealId: null,
  chatId: null,
  chatRoleLabel: null,
  contextOff: false,
  setContextOff: (contextOff) => set({ contextOff }),
  goalOn: false,
  setGoalOn: (goalOn) => set({ goalOn }),
  finishReveal: () => set({ revealId: null }),

  sendMessage: async (query: string, extra?: Record<string, unknown>, meta?: { roleLabel?: string; shown?: string }) => {
    const trimmed = query.trim()
    if (!trimmed || get().isPending) return
    if (!(await aiAllowed())) return
    if (meta?.roleLabel && !get().messages.length) set({ chatRoleLabel: meta.roleLabel })

    const userMsg: DiscoverChatMessage = {
      id: uuid(),
      role: 'user',
      content: trimmed,
      ...(meta?.shown && meta.shown.trim() !== trimmed ? { shown: meta.shown.trim() } : {}),
      timestamp: Date.now(),
      status: 'complete',
    }

    const assistantId = uuid()
    const assistantPlaceholder: DiscoverChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      timestamp: Date.now(),
      status: 'sending',
    }

    set(s => ({
      messages: [...s.messages, userMsg, assistantPlaceholder],
      isPending: true,
      steps: [],
      revealId: null,
    }))

    // Build history from completed messages (last 10 turns)
    const history: HistoryTurn[] = get()
      .messages.filter(m => m.status === 'complete')
      .map(m => ({ role: m.role, content: m.content }))
      .slice(-10)

    // PR-3/PR-4 — recovery_context.
    //
    // user_role is ALWAYS included so the backend's clarifying-question
    // detector (PR-4) can pick a role-aware option set on the very first
    // turn (no prior failure required). Without this, vague queries from
    // a logged-in player get the generic "Clubs/Players/Coaches/Opportunities"
    // option set instead of the player-tailored one.
    //
    // last_kind / last_applied are only populated when the previous
    // assistant turn was a no_results or soft_error — that's what gates
    // the recovery short-circuit (LLM bypass).
    const userRole = useAuthStore.getState().profile?.role ?? null
    const lastAssistant = [...get().messages].reverse().find(m => m.role === 'assistant' && m.status === 'complete')
    const recoveryContext: {
      user_role: string | null
      last_kind?: ResponseKind
      last_applied?: AppliedSearch | null
    } = { user_role: userRole }
    if (lastAssistant?.kind === 'no_results' || lastAssistant?.kind === 'soft_error') {
      recoveryContext.last_kind = lastAssistant.kind
      recoveryContext.last_applied = lastAssistant.applied ?? null
    }

    try {
      const excludedIds = collectShownProfileIds(get().messages)
      // Live steps over Server-Sent Events (2026-10-17); a function without
      // the stream mode answers plain JSON and the same envelope is read.
      const { data, error } = await streamNlSearch(
        { query: trimmed, history, recovery_context: recoveryContext, excluded_ids: excludedIds, ...goalField(get().goalOn), ...(get().contextOff ? {} : { ...currentApplicantsContext(), ...currentScreenField() }), ...(extra ?? {}) },
        (e) => set(s => ({ steps: applyStep(s.steps, e) })),
      )

      if (error) throw new Error(error.message || 'Search failed')

      const result = data as DiscoverResponse
      if (!result.success) {
        throw new Error(result.error || 'Search failed')
      }

      set(s => ({
        messages: s.messages.map(m =>
          m.id === assistantId
            ? {
                ...m,
                content: result.ai_message,
                results: result.data,
                parsed_filters: result.parsed_filters,
                total: result.total,
                has_more: result.has_more,
                search_query: trimmed,
                is_compound: result.is_compound,
                recommendations: result.recommendations,
                secondary_note: result.secondary_note,
                opportunities: result.opportunities,
                opportunity_filters: result.opportunity_filters,
                open_roles_total: result.open_roles_total,
                status: 'complete' as const,
                // Phase 1A — persist the structured envelope so the dispatcher
                // can render the right component. All optional; old rows
                // (no kind on response) fall through to text rendering.
                kind: result.kind,
                applied: result.applied,
                suggested_actions: result.suggested_actions,
                clarifying_options: result.clarifying_options,
                cta: result.cta,
              }
            : m
        ),
        steps: allDone(s.steps),
        revealId: assistantId,
      }))
      persistChat(get, set)
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Unknown error'
      logger.error('[useDiscoverChat] Error:', errMsg)
      reportSupabaseError('discovery', err, { query_length: trimmed.length })
      set(s => ({
        messages: s.messages.map(m =>
          m.id === assistantId
            ? {
                ...m,
                content: errMsg || 'Something went wrong. Please try again.',
                status: 'error' as const,
                error: errMsg,
              }
            : m
        ),
      }))
    } finally {
      set({ isPending: false })
    }
  },

  submitAction: (intent: SuggestedActionIntent) => {
    // Discriminated-union switch with an explicit unknown-type warning so a
    // future intent type added to the backend catalog before the frontend
    // ships an update doesn't disappear silently. Default branch logs to
    // Sentry-feeding logger so we see it in dashboards.
    switch (intent.type) {
      case 'free_text':
        if (intent.shown && intent.shown !== intent.query) get().sendMessage(intent.query, undefined, { shown: intent.shown })
        else get().sendMessage(intent.query)
        return
      case 'retry': {
        const lastUserMsg = [...get().messages].reverse().find(m => m.role === 'user')
        if (lastUserMsg?.shown) get().sendMessage(lastUserMsg.content, undefined, { shown: lastUserMsg.shown })
        else if (lastUserMsg) get().sendMessage(lastUserMsg.content)
        return
      }
      case 'clear':
        get().clearChat()
        return
      case 'navigate':
        // Handled by the message components (they hold the router). Reaching
        // the store means a chip was wired without a navigator — surface it.
        logger.warn('[useDiscoverChat] navigate intent reached the store — chip will no-op', { route: intent.route })
        return
      default: {
        const exhaustive: never = intent
        logger.warn('[useDiscoverChat] unknown action intent — chip will no-op', { intent: exhaustive })
        return
      }
    }
  },

  loadMore: async (messageId: string) => {
    if (get().isPending) return
    const msg = get().messages.find(m => m.id === messageId)
    if (!msg || msg.role !== 'assistant' || !msg.search_query || msg.loading_more) return

    // Offset = how many results are already loaded. nl-search pages past
    // them and returns a default-sized batch.
    const offset = (msg.results ?? []).length

    set(s => ({
      messages: s.messages.map(m =>
        m.id === messageId ? { ...m, loading_more: true } : m,
      ),
    }))

    const history: HistoryTurn[] = get()
      .messages.filter(m => m.status === 'complete')
      .map(m => ({ role: m.role, content: m.content }))
      .slice(-10)
    const userRole = useAuthStore.getState().profile?.role ?? null

    const excludedIds = collectShownProfileIds(get().messages)
    try {
      const { data, error } = await invokeNlSearch({
        query: msg.search_query,
        history,
        recovery_context: { user_role: userRole },
        offset,
        excluded_ids: excludedIds,
        ...goalField(get().goalOn),
        ...(get().contextOff ? {} : { ...currentApplicantsContext(), ...currentScreenField() }),
      })
      if (error) throw new Error(error.message || 'Failed to load more results')

      const result = data as DiscoverResponse
      if (!result.success) throw new Error(result.error || 'Failed to load more results')

      set(s => ({
        messages: s.messages.map(m => {
          if (m.id !== messageId) return m
          // A load-more re-parse should return another results page. If it
          // drifted (no_results / soft_error), keep the message intact and
          // just stop offering more.
          if (result.kind && result.kind !== 'results') {
            return { ...m, has_more: false, loading_more: false }
          }
          // De-dupe by id — a re-parse drift must never surface a repeat.
          const seen = new Set((m.results ?? []).map(r => r.id))
          const fresh = (result.data ?? []).filter(r => !seen.has(r.id))
          return {
            ...m,
            // Refresh the headline so its count keeps pace with the now-
            // larger list ("I found 7 players" after expanding from 5).
            content: result.ai_message || m.content,
            results: [...(m.results ?? []), ...fresh],
            total: result.total,
            has_more: result.has_more,
            loading_more: false,
          }
        }),
      }))
      persistChat(get, set)
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Unknown error'
      logger.error('[useDiscoverChat] loadMore error:', errMsg)
      reportSupabaseError('discovery', err, { query_length: msg.search_query?.length ?? 0 })
      set(s => ({
        messages: s.messages.map(m =>
          m.id === messageId ? { ...m, loading_more: false } : m,
        ),
      }))
    }
  },

  openChat: async (id: string, roleLabel: string | null = null) => {
    if (get().isPending) return
    const messages = await loadChat(id)
    set({ messages, chatId: id, chatRoleLabel: roleLabel, steps: [], revealId: null, isPending: false, contextOff: false })
  },

  clearChat: () => set({ messages: [], isPending: false, chatId: null, chatRoleLabel: null, steps: [], revealId: null, contextOff: false }),
}))
