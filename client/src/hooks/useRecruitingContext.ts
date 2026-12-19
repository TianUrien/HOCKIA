/**
 * useRecruitingContext — owner-scoped CRUD for the recruiting_context
 * table, backed by a shared zustand store.
 *
 * Sprint 2 of the recruitment intelligence layer. Lets clubs (and
 * eventually coaches) explicitly anchor their Fit / carousel filter /
 * grid sort to a target without changing their profile. Solves the
 * Mixed-club case from Sprint 1.
 *
 * Architecture:
 *   The store is shared across all consumers, so 20 ClubFitChip
 *   mounts trigger ONE fetch, not 20. The store auto-fetches on the
 *   first hook call (or when viewer changes) and re-fetches after
 *   any mutation.
 *
 *   Mutations go through Postgres RPCs (set_active_recruiting_context,
 *   create_active_recruiting_context). The RPCs do the deactivate-old
 *   + activate-new swap inside a single transaction, so partial
 *   failure and multi-tab races can't leave the owner with zero
 *   active contexts (which would silently break Fit + carousel
 *   filtering).
 *
 * Visibility:
 *   - Only clubs + coaches see / use this. The store skips the
 *     network fetch entirely for other roles so a player browsing
 *     `/community` doesn't issue a wasted SELECT per render.
 *
 * RLS contract (read this if changing the hook):
 *   - The hook reads `owner_id` from `useAuthStore().profile.id`,
 *     but the RPCs and RLS policies key off `auth.uid()`. These
 *     match because HOCKIA's `profiles.id` IS the auth.users.id
 *     (set at auth.ts when the profile is created). If a future
 *     migration ever decouples them, every recruiting_context
 *     write will silently 403.
 */

import { dropScreenStills } from '@/lib/edgeBack'
import { useEffect, useLayoutEffect, useMemo } from 'react'
import { create } from 'zustand'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/lib/auth'
import { isRecruitingViewer } from '@/lib/recruiterAccess'
import { reportSupabaseError } from '@/lib/sentryHelpers'
import { tCommon } from '@/i18n/ns/common'
import type { Database } from '@/lib/database.types'

export type RecruitingContextRow = Database['public']['Tables']['recruiting_context']['Row'] & {
  /** The linked role's status (embedded on fetch; round 6). Only an OPEN
   *  role can be a screen's fallback context. Absent on locally built rows. */
  opportunity_status?: string | null
}
export type RecruitingContextType = 'club' | 'opportunity' | 'custom'
export type RecruitingTargetCategory = 'Men' | 'Women' | 'Mixed'

export type RecruitingViewKind = 'player' | 'coach' | null
export type KindNone = { player: boolean; coach: boolean }
const NO_KIND_NONE: KindNone = { player: false, coach: false }

/** The kind of people a context ranks: coach roles rank coaches; player roles
 *  and saved searches (no target_role) rank players. */
export function contextKind(row: { target_role?: string | null }): 'player' | 'coach' {
  return row.target_role === 'coach' ? 'coach' : 'player'
}

/**
 * The context a screen of `kind` uses (founder ruling 2026-09-27, round 6):
 * the stored active context when it is of that kind; when the stored active
 * context is of the OTHER kind, the most recently used context of an OPEN role
 * of this kind (the other screen's context is left untouched; none → none) — unless "No context" was
 * picked here. No stored active context → none (a cleared context stays
 * cleared). kind null → the stored active context, whatever its kind.
 */
export function effectiveContextRow<T extends { id: string; is_active: boolean; type?: string | null; target_role?: string | null; opportunity_status?: string | null; updated_at?: string | null; created_at?: string | null }>(
  rows: T[],
  kind: RecruitingViewKind,
  kindNone: KindNone | null | undefined = NO_KIND_NONE,
): T | null {
  const active = rows.find((r) => r.is_active) ?? null
  if (!active) return null
  const ts = (r: T) => `${r.updated_at ?? ''}|${r.created_at ?? ''}`
  // The fallback must be an OPEN role of this kind (founder 2026-09-27):
  // closed / draft roles and saved searches never stand in; none → no context.
  const fallback = (k: 'player' | 'coach') =>
    rows.filter((r) => contextKind(r) === k && r.type === 'opportunity' && r.opportunity_status === 'open').sort((a, b) => (ts(a) < ts(b) ? 1 : ts(a) > ts(b) ? -1 : 0))[0] ?? null
  // A stored role context whose role is no longer open counts as no context
  // of that kind (Club v2 QA round 9): fall back like round 6. Rows built
  // locally (status unknown) are taken as they are.
  if (isStaleRoleContext(active)) {
    const k = kind ?? contextKind(active)
    return kindNone?.[k] ? null : fallback(k)
  }
  if (!kind) return active
  if (contextKind(active) === kind) return active
  if (kindNone?.[kind]) return null
  return fallback(kind)
}

/** A role context whose role is known and no longer open (closed, draft, gone). */
export function isStaleRoleContext(row: { type?: string | null; opportunity_status?: string | null }): boolean {
  return row.type === 'opportunity' && row.opportunity_status !== undefined && row.opportunity_status !== 'open'
}

/** The active row for the current screen kind (store selector). */
export function selectActiveRow(s: { rows: RecruitingContextRow[]; viewKind?: RecruitingViewKind; kindNone?: KindNone }): RecruitingContextRow | null {
  return effectiveContextRow(s.rows, s.viewKind ?? null, s.kindNone)
}

export interface CreateContextInput {
  type?: RecruitingContextType
  target_category: RecruitingTargetCategory | null
  competition_id?: number | null
  region?: string | null
  opportunity_id?: string | null
  label?: string | null
}

export interface UpdateContextInput {
  target_category?: RecruitingTargetCategory | null
  competition_id?: number | null
  region?: string | null
  label?: string | null
  /** Saved-search criteria (Club v2 D1.23 "New context" — the Post a role
   *  step-1 fields). The opportunity RPC copies these from the role; a custom
   *  context writes them here (owner-only RLS on recruiting_context). */
  target_role?: 'player' | 'coach' | null
  target_position?: string | null
  target_level?: string | null
  target_specialists?: string[]
  position_required?: boolean
  level_required?: boolean
  specialists_required?: boolean
}

const UPDATE_KEYS = [
  'target_category', 'competition_id', 'region', 'label',
  'target_role', 'target_position', 'target_level', 'target_specialists',
  'position_required', 'level_required', 'specialists_required',
] as const satisfies readonly (keyof UpdateContextInput)[]

export interface ActivateOpportunityContextInput {
  opportunityId: string
  target: RecruitingTargetCategory | null
  region: string | null
  label: string | null
}

export interface UseRecruitingContextResult {
  /** The active context for the current screen kind (see effectiveContextRow). */
  active: RecruitingContextRow | null
  /** Per-kind "No context" picks (local; see the store). */
  kindNone: KindNone
  available: RecruitingContextRow[]
  loading: boolean
  /** True until this recruiter's first read has answered (or failed, or taken
   *  3 s): a screen must not say "Not set" before that. Never true again
   *  afterwards, and never for someone who does not recruit. */
  pending: boolean
  error: string | null
  /** Switch the active context via atomic RPC. */
  activate: (id: string) => Promise<void>
  /** Insert a new context and make it active, via atomic RPC. */
  create: (input: CreateContextInput) => Promise<RecruitingContextRow | null>
  /** Find-or-create + activate a context scoped to an opportunity.
   *  Idempotent; safe to call on every render of an opportunity-owner
   *  surface. Server-side ownership check guards against orphaned rows. */
  activateForOpportunity: (input: ActivateOpportunityContextInput) => Promise<RecruitingContextRow | null>
  /** Update fields on a context (does not change activation state).
   *  Only fields explicitly present in `input` are patched. */
  update: (id: string, input: UpdateContextInput) => Promise<void>
  /** Delete a context. If it's the active one, no other becomes active —
   *  caller decides what to do next (re-seed, etc). */
  remove: (id: string) => Promise<void>
  /** Deactivate the currently active context (no row deleted). The
   *  owner is left with zero active contexts — Community / Fit /
   *  carousel revert to "no scope applied". This is the user-facing
   *  "Clear" action: opt-out without losing the saved row. */
  clearActive: () => Promise<void>
  /** Manual refetch — used after external changes (e.g., another tab). */
  refresh: () => Promise<void>
  /** Clear the last error (call after toast dismissal). */
  clearError: () => void
}

interface RecruitingContextStoreState {
  ownerId: string | null
  /** Viewer's role; gates whether the store ever issues a fetch.
   *  null means "viewer not loaded / no role yet"; non-recruiters
   *  (players, candidate coaches, brands, umpires) also stay null after
   *  the eligibility check fails. 'coach' is only ever set for a coach
   *  who recruits for a team (founder ruling 2026-09-26). */
  eligibleRole: 'club' | 'coach' | null
  rows: RecruitingContextRow[]
  loading: boolean
  /** The owner whose first read answered, failed or ran out of time. */
  answeredFor: string | null
  error: string | null
  /** Set on the first fetch attempt for a given owner so consumers
   *  can avoid re-triggering it from every mount. */
  fetchedForOwner: string | null
  /** `coachRecruitsForTeam` = the viewer's profiles.coach_recruits_for_team.
   *  A coach is eligible ONLY when it is true (mirrors SQL is_recruiter). */
  setViewer: (
    ownerId: string | null,
    role: string | null | undefined,
    coachRecruitsForTeam?: boolean | null,
  ) => void
  /** Idempotent fetch trigger — safe to call from multiple effects in
   *  the same render commit; only the first wins. */
  ensureFetched: () => Promise<void>
  refresh: () => Promise<void>
  activate: (id: string) => Promise<void>
  clearActive: () => Promise<void>
  create: (input: CreateContextInput) => Promise<RecruitingContextRow | null>
  activateForOpportunity: (input: ActivateOpportunityContextInput) => Promise<RecruitingContextRow | null>
  update: (id: string, input: UpdateContextInput) => Promise<void>
  remove: (id: string) => Promise<void>
  clearError: () => void
  /** The club closed / reopened one of its roles (RoleActions, desktop
   *  Opportunities tab): patch the role status onto its context and, when a
   *  closed role was the stored active context, make the newest open role of
   *  that kind active (else none) — so no screen keeps ranking for a closed
   *  role (Club v2 QA round 9). */
  roleStatusChanged: (opportunityId: string, status: string) => Promise<void>
  /** Which kind of role the current screen ranks (founder ruling
   *  2026-09-27, round 6): Players tab / Find players / Shortlist = 'player',
   *  Coaches tab = 'coach', anything else = null (the stored active row,
   *  unchanged). Set by useRecruitingViewKind; never written to the DB. */
  viewKind: RecruitingViewKind
  /** "No context" picked on a screen of this kind while the stored active
   *  context belongs to the OTHER kind — kept local so the other screen's
   *  context is never cleared. */
  kindNone: KindNone
  setViewKind: (kind: RecruitingViewKind) => void
}

/** Recruiters only (founder ruling 2026-09-26 — Fit counts ONLY coaches who
 *  recruit): a club, or a coach with coach_recruits_for_team === true. Same
 *  rule as isRecruitingViewer / SQL public.is_recruiter. A candidate coach
 *  never fetches or uses recruiting contexts. */
function eligibleRecruiterRole(
  role: string | null | undefined,
  coachRecruitsForTeam: boolean | null | undefined,
): 'club' | 'coach' | null {
  if (!isRecruitingViewer({ role, coach_recruits_for_team: coachRecruitsForTeam })) return null
  return role === 'club' ? 'club' : 'coach'
}

/** Monotonic fetch token. Every doFetch call increments this and
 *  captures the value; when the network response lands, the handler
 *  compares against the latest value and discards itself if a newer
 *  fetch has been issued in the meantime. Prevents a stale
 *  ensureFetched response from overwriting a post-mutation refresh()
 *  that landed first (concurrent fetches racing back to the client).
 */
let latestFetchToken = 0

/** How long a screen may wait for the first read before it shows itself without a context. */
const CONTEXT_WAIT_MS = 3000

/** Shared fetch implementation used by both ensureFetched (first-mount)
 *  and refresh (forced). Writes results into the store via the
 *  injected setter so caller-specific state (loading, fetchedForOwner)
 *  is decoupled from the network call itself. Stale responses
 *  (token !== latestFetchToken) are discarded silently. */
async function doFetch(
  ownerId: string,
  set: (partial: Partial<RecruitingContextStoreState>) => void,
): Promise<void> {
  const myToken = ++latestFetchToken
  const { data, error: fetchError } = await supabase
    .from('recruiting_context')
    .select('*, opportunity:opportunities!recruiting_context_opportunity_id_fkey(status)')
    .eq('owner_id', ownerId)
    .order('is_active', { ascending: false })
    .order('created_at', { ascending: false })
  if (myToken !== latestFetchToken) return
  if (fetchError) {
    reportSupabaseError('useRecruitingContext.fetch', fetchError)
    set({ error: tCommon('savedLists.contextsLoadFailed'), loading: false, answeredFor: ownerId })
    return
  }
  // Flatten the embedded role status onto the row (round 6: fallback
  // contexts must be open roles).
  const rows = ((data ?? []) as (RecruitingContextRow & { opportunity?: { status?: string | null } | null })[]).map(({ opportunity, ...r }) => ({
    ...r,
    opportunity_status: opportunity?.status ?? null,
  }))
  set({ rows, loading: false, answeredFor: ownerId })
}

/** Exported for unit tests. Production code should use the
 *  `useRecruitingContext()` / `useActiveRecruitingTarget()` hooks
 *  below — direct store access bypasses the auth-store sync. */
export const useRecruitingContextStore = create<RecruitingContextStoreState>((set, get) => ({
  ownerId: null,
  eligibleRole: null,
  rows: [],
  // Start in `loading: true` so the very first render (before the
  // ensureFetched effect runs) doesn't flash the empty-state chip
  // for clubs that DO have an auto-seeded context.
  loading: true,
  answeredFor: null,
  error: null,
  fetchedForOwner: null,
  viewKind: null,
  kindNone: NO_KIND_NONE,

  setViewKind: (kind) => {
    if (get().viewKind !== kind) set({ viewKind: kind })
  },

  setViewer: (ownerId, role, coachRecruitsForTeam) => {
    const eligibleRole = eligibleRecruiterRole(role, coachRecruitsForTeam)
    const current = get()
    if (current.ownerId === ownerId && current.eligibleRole === eligibleRole) return
    set({
      ownerId,
      eligibleRole,
      rows: [],
      answeredFor: null,
      error: null,
      fetchedForOwner: null,
      kindNone: NO_KIND_NONE,
      // Non-eligible viewers will never trigger a fetch, so flip
      // loading off immediately to unblock UI that gates on it.
      loading: Boolean(ownerId && eligibleRole),
    })
  },

  ensureFetched: async () => {
    const { ownerId, eligibleRole, fetchedForOwner } = get()
    if (!ownerId || !eligibleRole) return
    // The synchronous claim below is what makes double-mount safe.
    // If a concurrent caller in the same render commit already
    // claimed (fetchedForOwner === ownerId), bail — the in-flight
    // fetch will populate rows.
    if (fetchedForOwner === ownerId) return
    set({ fetchedForOwner: ownerId, loading: true, error: null })
    const limit = setTimeout(() => { if (get().ownerId === ownerId) set({ answeredFor: ownerId }) }, CONTEXT_WAIT_MS)
    await doFetch(ownerId, set)
    clearTimeout(limit)
  },

  refresh: async () => {
    // Force re-fetch (mutation aftermath, manual user refresh,
    // cross-tab sync). Bypasses the ensureFetched guard.
    const { ownerId, eligibleRole } = get()
    if (!ownerId || !eligibleRole) {
      set({ rows: [], loading: false, fetchedForOwner: null })
      return
    }
    set({ loading: true, error: null, fetchedForOwner: ownerId })
    await doFetch(ownerId, set)
  },

  activate: async (id) => {
    const { ownerId, eligibleRole, refresh } = get()
    if (!ownerId || !eligibleRole) return
    // Optimistic local flip — move the active highlight to the picked
    // row the instant the user taps, before the RPC round-trips. This
    // is what makes context selection feel immediate: the chip + picker
    // update with zero perceptible delay, and the trailing refresh()
    // silently reconciles against server truth. On failure we refresh()
    // to roll back to the real state.
    set((s) => {
      const row = s.rows.find((r) => r.id === id)
      return {
        rows: s.rows.map((r) => ({ ...r, is_active: r.id === id })),
        kindNone: row ? { ...s.kindNone, [contextKind(row)]: false } : s.kindNone,
      }
    })
    // Atomic RPC — deactivate-others + activate-target in one txn.
    // Failure rolls back the deactivate, so the owner is never left
    // with zero active contexts.
    const { error: rpcError } = await supabase.rpc('set_active_recruiting_context', {
      p_id: id,
    })
    if (rpcError) {
      reportSupabaseError('useRecruitingContext.activate', rpcError)
      // Reconcile the optimistic flip back to server truth FIRST (refresh
      // resets error:null at its start), THEN surface the error so it
      // survives for the toast/sheet.
      await refresh()
      set({ error: tCommon('savedLists.contextSwitchFailed') })
      return
    }
    await refresh()
  },

  clearActive: async () => {
    const { ownerId, eligibleRole, refresh, viewKind, rows, kindNone } = get()
    if (!ownerId || !eligibleRole) return
    // "No context" on a Players screen while the stored context is a coach
    // role (or the reverse): keep the other screen's context — only this
    // kind goes to "No context" (round 6).
    const stored = rows.find((r) => r.is_active)
    if (viewKind && stored && contextKind(stored) !== viewKind) {
      set({ kindNone: { ...kindNone, [viewKind]: true } })
      return
    }
    // Plain UPDATE flipping is_active=false. Safe under multi-tab:
    // we only deactivate; the partial unique index allows zero
    // actives. No RPC needed because we never create or activate.
    const { error: updateError } = await supabase
      .from('recruiting_context')
      .update({ is_active: false })
      .eq('owner_id', ownerId)
      .eq('is_active', true)
    if (updateError) {
      reportSupabaseError('useRecruitingContext.clearActive', updateError)
      set({ error: tCommon('savedLists.contextClearFailed') })
      return
    }
    // Optimistic local flip so the chip + sheet update immediately,
    // even if the trailing refresh() fails (e.g., transient network).
    // The server is authoritative and refresh will reconcile when it
    // succeeds; this just guarantees UI doesn't lag the user's tap.
    set((s) => ({
      rows: s.rows.map((r) => (r.is_active ? { ...r, is_active: false } : r)),
    }))
    await refresh()
  },

  create: async (input) => {
    const { ownerId, eligibleRole, refresh } = get()
    if (!ownerId || !eligibleRole) return null
    // Atomic RPC — deactivate existing actives + insert new active
    // row in one txn. Multi-tab races resolve to "last writer wins"
    // with no zero-actives state.
    const { data, error: rpcError } = await supabase.rpc(
      'create_active_recruiting_context',
      {
        p_type: input.type ?? 'custom',
        p_target_category: input.target_category as string,
        p_competition_id: (input.competition_id ?? null) as number,
        p_region: (input.region ?? null) as string,
        p_opportunity_id: (input.opportunity_id ?? null) as string,
        p_label: (input.label ?? null) as string,
      },
    )
    if (rpcError) {
      reportSupabaseError('useRecruitingContext.create', rpcError)
      set({ error: tCommon('savedLists.contextSaveFailed') })
      return null
    }
    await refresh()
    return (data as RecruitingContextRow) ?? null
  },

  activateForOpportunity: async ({ opportunityId, target, region, label }) => {
    const { ownerId, eligibleRole, refresh } = get()
    if (!ownerId || !eligibleRole) return null
    // Optimistic local flip — deactivate every other row and activate
    // the matching opportunity row if it already exists locally, so the
    // highlight moves the instant the user taps. For a brand-new opp
    // scope (no local row yet) this just clears the old active; the
    // trailing refresh() brings the freshly-created row in. Keeps the
    // picker from dimming-and-snapping while the RPC round-trips.
    set((s) => ({
      rows: s.rows.map((r) => ({ ...r, is_active: r.opportunity_id === opportunityId })),
      kindNone: NO_KIND_NONE,
    }))
    // Atomic find-or-create + activate RPC. The server enforces
    // ownership of the opportunity and dedupes via the partial
    // unique index on (owner_id, opportunity_id).
    const { data, error: rpcError } = await supabase.rpc(
      'activate_opportunity_recruiting_context',
      {
        p_opportunity_id: opportunityId,
        p_target_category: target as string,
        p_region: (region ?? null) as string,
        p_label: (label ?? null) as string,
      },
    )
    if (rpcError) {
      reportSupabaseError('useRecruitingContext.activateForOpportunity', rpcError)
      // Reconcile the optimistic flip first (refresh resets error:null),
      // then surface the error so it survives.
      await refresh()
      set({ error: tCommon('savedLists.contextScopeFailed') })
      return null
    }
    await refresh()
    return (data as RecruitingContextRow) ?? null
  },

  update: async (id, input) => {
    const { ownerId, eligibleRole, refresh } = get()
    if (!ownerId || !eligibleRole) return
    // Strip undefined keys so we never accidentally clobber columns
    // the caller didn't mean to touch. Null is preserved — callers
    // use null to explicitly clear a field.
    const patch: Database['public']['Tables']['recruiting_context']['Update'] = {}
    for (const key of UPDATE_KEYS) if (key in input) Object.assign(patch, { [key]: input[key] })
    if (Object.keys(patch).length === 0) return

    const { error: updateError } = await supabase
      .from('recruiting_context')
      .update(patch)
      .eq('owner_id', ownerId)
      .eq('id', id)
    if (updateError) {
      reportSupabaseError('useRecruitingContext.update', updateError)
      set({ error: tCommon('savedLists.contextUpdateFailed') })
      return
    }
    await refresh()
  },

  remove: async (id) => {
    const { ownerId, eligibleRole, refresh } = get()
    if (!ownerId || !eligibleRole) return
    const { error: deleteError } = await supabase
      .from('recruiting_context')
      .delete()
      .eq('owner_id', ownerId)
      .eq('id', id)
    if (deleteError) {
      reportSupabaseError('useRecruitingContext.remove', deleteError)
      set({ error: tCommon('savedLists.contextDeleteFailed') })
      return
    }
    await refresh()
  },

  clearError: () => set({ error: null }),

  roleStatusChanged: async (opportunityId, status) => {
    dropScreenStills()
    const { ownerId, eligibleRole, rows, refresh, activate } = get()
    if (!ownerId || !eligibleRole) return
    const hit = rows.filter((r) => r.opportunity_id === opportunityId)
    if (!hit.length) return
    const wasActive = status !== 'open' ? hit.find((r) => r.is_active) ?? null : null
    const patched = rows.map((r) => (r.opportunity_id === opportunityId ? { ...r, opportunity_status: status } : r))
    set({ rows: patched })
    if (!wasActive) return
    // Like any other closed role (round 6 rule): the newest OPEN role of the
    // same kind takes over, else no context — persisted so every screen agrees.
    const next = effectiveContextRow(patched, contextKind(wasActive))
    if (next) { await activate(next.id); return }
    set((s) => ({ rows: s.rows.map((r) => (r.id === wasActive.id ? { ...r, is_active: false } : r)) }))
    const { error: updateError } = await supabase
      .from('recruiting_context')
      .update({ is_active: false })
      .eq('owner_id', ownerId)
      .eq('id', wasActive.id)
    if (updateError) reportSupabaseError('useRecruitingContext.roleStatusChanged', updateError)
    await refresh()
  },
}))

/** Reset on sign-out / account switch. setViewer(null, null) drops the
 *  previous owner's recruiting rows, so B never sees A's active recruiting
 *  scope/target flash on the first community/dashboard render. Called from
 *  clearLocalSession. */
export function clearRecruitingContext(): void {
  useRecruitingContextStore.getState().setViewer(null, null)
}

/**
 * Hook wrapper around the shared store. Keeps the store's viewer in
 * sync with the auth store and triggers the first fetch on mount.
 * Safe to call from many components — only the first call per owner
 * actually issues a network request.
 */
export function useRecruitingContext(): UseRecruitingContextResult {
  const { profile: viewer } = useAuthStore()
  const viewerId = viewer?.id ?? null
  const viewerRole = viewer?.role ?? null
  const viewerRecruits = viewer?.coach_recruits_for_team ?? null

  const rows = useRecruitingContextStore((s) => s.rows)
  const loading = useRecruitingContextStore((s) => s.loading)
  const answeredFor = useRecruitingContextStore((s) => s.answeredFor)
  const error = useRecruitingContextStore((s) => s.error)
  const setViewer = useRecruitingContextStore((s) => s.setViewer)
  const ensureFetched = useRecruitingContextStore((s) => s.ensureFetched)
  const refresh = useRecruitingContextStore((s) => s.refresh)
  const activate = useRecruitingContextStore((s) => s.activate)
  const clearActive = useRecruitingContextStore((s) => s.clearActive)
  const createCtx = useRecruitingContextStore((s) => s.create)
  const activateForOpportunity = useRecruitingContextStore((s) => s.activateForOpportunity)
  const update = useRecruitingContextStore((s) => s.update)
  const remove = useRecruitingContextStore((s) => s.remove)
  const clearError = useRecruitingContextStore((s) => s.clearError)

  useEffect(() => {
    setViewer(viewerId, viewerRole, viewerRecruits)
  }, [viewerId, viewerRole, viewerRecruits, setViewer])

  useEffect(() => {
    void ensureFetched()
  }, [viewerId, viewerRole, viewerRecruits, ensureFetched])

  const viewKind = useRecruitingContextStore((s) => s.viewKind)
  const kindNone = useRecruitingContextStore((s) => s.kindNone)
  const active = effectiveContextRow(rows, viewKind, kindNone)

  return {
    active,
    kindNone,
    available: rows,
    loading,
    pending: isRecruitingViewer(viewer) && answeredFor !== viewerId,
    error,
    activate,
    clearActive,
    create: createCtx,
    activateForOpportunity,
    update,
    remove,
    refresh,
    clearError,
  }
}

/**
 * Map an `opportunity_gender` enum value to the recruiting_context
 * target_category. Girls/Boys collapse into Women/Men respectively
 * because the Fit math's target=Women already accepts girls players
 * (and Men accepts boys). Mixed and the adult categories pass through.
 * Returns null on unknown / null input so the caller can keep the
 * context's target empty rather than guessing a wrong scope.
 */
export function opportunityGenderToTarget(
  gender: string | null | undefined,
): RecruitingTargetCategory | null {
  switch (gender) {
    case 'Men':
    case 'Boys':
      return 'Men'
    case 'Women':
    case 'Girls':
      return 'Women'
    case 'Mixed':
      return 'Mixed'
    default:
      return null
  }
}

/**
 * Lightweight selector — returns just the active target category,
 * or null when not set / not yet loaded. Used by useClubFit so the
 * Fit math can honor an explicit ContextSwitcher override without
 * pulling the full hook (which subscribes to the entire rows list
 * and would re-render every chip on any list mutation).
 *
 * Like useRecruitingContext, this triggers ensureFetched — but the
 * store's idempotent guard means concurrent calls from many
 * ClubFitChip mounts produce ONE network request, not N.
 */
export function useActiveRecruitingTarget(): RecruitingTargetCategory | null {
  const { profile: viewer } = useAuthStore()
  const viewerId = viewer?.id ?? null
  const viewerRole = viewer?.role ?? null
  const viewerRecruits = viewer?.coach_recruits_for_team ?? null

  const setViewer = useRecruitingContextStore((s) => s.setViewer)
  const ensureFetched = useRecruitingContextStore((s) => s.ensureFetched)
  const target = useRecruitingContextStore((s) => {
    const row = selectActiveRow(s)
    return (row?.target_category ?? null) as RecruitingTargetCategory | null
  })

  useEffect(() => {
    setViewer(viewerId, viewerRole, viewerRecruits)
  }, [viewerId, viewerRole, viewerRecruits, setViewer])

  useEffect(() => {
    void ensureFetched()
  }, [viewerId, viewerRole, viewerRecruits, ensureFetched])

  return target
}

/**
 * Companion to useActiveRecruitingTarget — returns the active
 * context's sought ROLE ('player' | 'coach' | … | null), derived
 * server-side from the linked opportunity's opportunity_type
 * (migration 20260529180000). NULL for club / custom contexts,
 * which are treated as player-seeking by consumers.
 *
 * Used by useClubFit to gate fit labels: Club Fit only does
 * player-fit math, so a coach-seeking context must produce NO fit
 * chip (rather than mislabel players as "Possible fit" for a coach
 * opportunity — the trust bug this fixes).
 *
 * Same shared-store subscription as useActiveRecruitingTarget, so it
 * adds no extra network fetch.
 */
export function useActiveRecruitingTargetRole(): string | null {
  const { profile: viewer } = useAuthStore()
  const viewerId = viewer?.id ?? null
  const viewerRole = viewer?.role ?? null
  const viewerRecruits = viewer?.coach_recruits_for_team ?? null

  const setViewer = useRecruitingContextStore((s) => s.setViewer)
  const ensureFetched = useRecruitingContextStore((s) => s.ensureFetched)
  const role = useRecruitingContextStore((s) => {
    const row = selectActiveRow(s)
    return (row?.target_role ?? null) as string | null
  })

  useEffect(() => {
    setViewer(viewerId, viewerRole, viewerRecruits)
  }, [viewerId, viewerRole, viewerRecruits, setViewer])

  useEffect(() => {
    void ensureFetched()
  }, [viewerId, viewerRole, viewerRecruits, ensureFetched])

  return role
}

/** Active scope's sought player POSITION (opportunity_position text) or
 *  null. Phase 2: drives the position_match component in computeClubFit
 *  so a goalkeeper scope ranks goalkeepers first. Same store-read +
 *  ensure-fetched pattern as the role selector. */
export function useActiveRecruitingTargetPosition(): string | null {
  const { profile: viewer } = useAuthStore()
  const viewerId = viewer?.id ?? null
  const viewerRole = viewer?.role ?? null
  const viewerRecruits = viewer?.coach_recruits_for_team ?? null

  const setViewer = useRecruitingContextStore((s) => s.setViewer)
  const ensureFetched = useRecruitingContextStore((s) => s.ensureFetched)
  const position = useRecruitingContextStore((s) => {
    const row = selectActiveRow(s)
    return (row?.target_position ?? null) as string | null
  })

  useEffect(() => {
    setViewer(viewerId, viewerRole, viewerRecruits)
  }, [viewerId, viewerRole, viewerRecruits, setViewer])

  useEffect(() => {
    void ensureFetched()
  }, [viewerId, viewerRole, viewerRecruits, ensureFetched])

  return position
}

/** Whether the active scope requires an EU passport (Phase 2D). Derived
 *  server-side from the linked opportunity's eu_passport_required. When
 *  true on a player scope, Community applies a HARD EU-eligibility filter
 *  (players with no nationality on file are kept). Same store-read +
 *  ensure-fetched pattern as the other scope selectors. */
export function useActiveRecruitingEuRequired(): boolean {
  const { profile: viewer } = useAuthStore()
  const viewerId = viewer?.id ?? null
  const viewerRole = viewer?.role ?? null
  const viewerRecruits = viewer?.coach_recruits_for_team ?? null

  const setViewer = useRecruitingContextStore((s) => s.setViewer)
  const ensureFetched = useRecruitingContextStore((s) => s.ensureFetched)
  const euRequired = useRecruitingContextStore((s) => {
    const row = selectActiveRow(s)
    return Boolean(row?.eu_required)
  })

  useEffect(() => {
    setViewer(viewerId, viewerRole, viewerRecruits)
  }, [viewerId, viewerRole, viewerRecruits, setViewer])

  useEffect(() => {
    void ensureFetched()
  }, [viewerId, viewerRole, viewerRecruits, ensureFetched])

  return euRequired
}

/** The active scope's per-criterion MUST-HAVE flags (Phase 3). Each is
 *  derived server-side from the linked opportunity's `*_required` column.
 *  A must-have criterion that EXPLICITLY mismatches hard-caps the candidate
 *  to "Out of scope" in the recruiter verdict (a blank candidate field
 *  stays neutral). All false on a custom / profile-derived scope. The lens
 *  hooks (useClubFit reads position+specialists, useInterest reads the
 *  other four) and the direct-compute Community surfaces consume this. */
export interface RecruitingMustHaves {
  position: boolean
  level: boolean
  compensation: boolean
  location: boolean
  availability: boolean
  specialists: boolean
}

export function useActiveRecruitingMustHaves(): RecruitingMustHaves {
  const { profile: viewer } = useAuthStore()
  const viewerId = viewer?.id ?? null
  const viewerRole = viewer?.role ?? null
  const viewerRecruits = viewer?.coach_recruits_for_team ?? null

  const setViewer = useRecruitingContextStore((s) => s.setViewer)
  const ensureFetched = useRecruitingContextStore((s) => s.ensureFetched)

  // Read each flag as a PRIMITIVE off the active row — a fresh object from
  // the store selector would change identity every render and loop forever
  // (same hazard noted on the specialists selector). The object is assembled
  // once below via useMemo over the six stable booleans.
  const position = useRecruitingContextStore((s) => Boolean(selectActiveRow(s)?.position_required))
  const level = useRecruitingContextStore((s) => Boolean(selectActiveRow(s)?.level_required))
  const compensation = useRecruitingContextStore((s) => Boolean(selectActiveRow(s)?.compensation_required))
  const location = useRecruitingContextStore((s) => Boolean(selectActiveRow(s)?.location_required))
  const availability = useRecruitingContextStore((s) => Boolean(selectActiveRow(s)?.availability_required))
  const specialists = useRecruitingContextStore((s) => Boolean(selectActiveRow(s)?.specialists_required))

  useEffect(() => {
    setViewer(viewerId, viewerRole, viewerRecruits)
  }, [viewerId, viewerRole, viewerRecruits, setViewer])

  useEffect(() => {
    void ensureFetched()
  }, [viewerId, viewerRole, viewerRecruits, ensureFetched])

  return useMemo(
    () => ({ position, level, compensation, location, availability, specialists }),
    [position, level, compensation, location, availability, specialists],
  )
}

/** Active scope's opportunity location_country (raw text) or null
 *  (Phase 2.2). Drives the Interested-lens mobility match. Same
 *  store-read + ensure-fetched pattern as the other scope selectors. */
export function useActiveRecruitingTargetLocation(): string | null {
  const { profile: viewer } = useAuthStore()
  const viewerId = viewer?.id ?? null
  const viewerRole = viewer?.role ?? null
  const viewerRecruits = viewer?.coach_recruits_for_team ?? null

  const setViewer = useRecruitingContextStore((s) => s.setViewer)
  const ensureFetched = useRecruitingContextStore((s) => s.ensureFetched)
  const location = useRecruitingContextStore((s) => {
    const row = selectActiveRow(s)
    return (row?.target_location_country ?? null) as string | null
  })

  useEffect(() => {
    setViewer(viewerId, viewerRole, viewerRecruits)
  }, [viewerId, viewerRole, viewerRecruits, setViewer])

  useEffect(() => {
    void ensureFetched()
  }, [viewerId, viewerRole, viewerRecruits, ensureFetched])

  return location
}

/** Stable empty-array reference for the no-scope path (see selector note). */
const EMPTY_SPECIALISTS: readonly string[] = []

/** Active scope's sought specialist skills (opportunity
 *  specialist_skills_wanted) or [] (Phase 3.2). Folds into the Fit-lens
 *  role (position_match) component. */
export function useActiveRecruitingTargetSpecialists(): string[] {
  const { profile: viewer } = useAuthStore()
  const viewerId = viewer?.id ?? null
  const viewerRole = viewer?.role ?? null
  const viewerRecruits = viewer?.coach_recruits_for_team ?? null

  const setViewer = useRecruitingContextStore((s) => s.setViewer)
  const ensureFetched = useRecruitingContextStore((s) => s.ensureFetched)
  // Return a STABLE empty array on the no-scope path — a fresh `[]` each
  // render would change the store snapshot every time and loop forever
  // (Max update depth). The row's own array is a stable reference.
  const specialists = useRecruitingContextStore((s) => {
    const row = selectActiveRow(s)
    return (row?.target_specialists ?? EMPTY_SPECIALISTS) as string[]
  })

  useEffect(() => {
    setViewer(viewerId, viewerRole, viewerRecruits)
  }, [viewerId, viewerRole, viewerRecruits, setViewer])

  useEffect(() => {
    void ensureFetched()
  }, [viewerId, viewerRole, viewerRecruits, ensureFetched])

  return specialists
}

/** Active scope's opportunity start_date (ISO date string) or null
 *  (Phase 2.2). Drives the Interested-lens availability check. */
export function useActiveRecruitingTargetStartDate(): string | null {
  const { profile: viewer } = useAuthStore()
  const viewerId = viewer?.id ?? null
  const viewerRole = viewer?.role ?? null
  const viewerRecruits = viewer?.coach_recruits_for_team ?? null

  const setViewer = useRecruitingContextStore((s) => s.setViewer)
  const ensureFetched = useRecruitingContextStore((s) => s.ensureFetched)
  const startDate = useRecruitingContextStore((s) => {
    const row = selectActiveRow(s)
    return (row?.target_start_date ?? null) as string | null
  })

  useEffect(() => {
    setViewer(viewerId, viewerRole, viewerRecruits)
  }, [viewerId, viewerRole, viewerRecruits, setViewer])

  useEffect(() => {
    void ensureFetched()
  }, [viewerId, viewerRole, viewerRecruits, ensureFetched])

  return startDate
}

/** Active scope's opportunity level_sought (#4a:
 *  elite/high_performance/competitive/development) or null. Drives the
 *  Interested-lens level-alignment check (#4b). */
export function useActiveRecruitingTargetLevel(): string | null {
  const { profile: viewer } = useAuthStore()
  const viewerId = viewer?.id ?? null
  const viewerRole = viewer?.role ?? null
  const viewerRecruits = viewer?.coach_recruits_for_team ?? null

  const setViewer = useRecruitingContextStore((s) => s.setViewer)
  const ensureFetched = useRecruitingContextStore((s) => s.ensureFetched)
  const level = useRecruitingContextStore((s) => {
    const row = selectActiveRow(s)
    return (row?.target_level ?? null) as string | null
  })

  useEffect(() => {
    setViewer(viewerId, viewerRole, viewerRecruits)
  }, [viewerId, viewerRole, viewerRecruits, setViewer])

  useEffect(() => {
    void ensureFetched()
  }, [viewerId, viewerRole, viewerRecruits, ensureFetched])

  return level
}

/** Active scope's opportunity compensation (#4a:
 *  paid/unpaid_development/either) or null. Drives the Interested-lens
 *  compensation-alignment check (#4b). */
export function useActiveRecruitingTargetCompensation(): string | null {
  const { profile: viewer } = useAuthStore()
  const viewerId = viewer?.id ?? null
  const viewerRole = viewer?.role ?? null
  const viewerRecruits = viewer?.coach_recruits_for_team ?? null

  const setViewer = useRecruitingContextStore((s) => s.setViewer)
  const ensureFetched = useRecruitingContextStore((s) => s.ensureFetched)
  const compensation = useRecruitingContextStore((s) => {
    const row = selectActiveRow(s)
    return (row?.target_compensation ?? null) as string | null
  })

  useEffect(() => {
    setViewer(viewerId, viewerRole, viewerRecruits)
  }, [viewerId, viewerRole, viewerRecruits, setViewer])

  useEffect(() => {
    void ensureFetched()
  }, [viewerId, viewerRole, viewerRecruits, ensureFetched])

  return compensation
}

/** Whether the viewer has ANY active recruiting context (opportunity or
 *  custom). The #5 verdict uses this to label the lead "for your scope"
 *  (an explicit scope the recruiter chose) vs "general fit" (no active
 *  context → profile-derived defaults). More robust than inferring scope
 *  from level/compensation/location being set — a coach opening, or a
 *  minimal opening, can be active with none of those populated. */
export function useHasActiveRecruitingScope(): boolean {
  const { profile: viewer } = useAuthStore()
  const viewerId = viewer?.id ?? null
  const viewerRole = viewer?.role ?? null
  const viewerRecruits = viewer?.coach_recruits_for_team ?? null

  const setViewer = useRecruitingContextStore((s) => s.setViewer)
  const ensureFetched = useRecruitingContextStore((s) => s.ensureFetched)
  const hasActive = useRecruitingContextStore((s) => selectActiveRow(s) !== null)

  useEffect(() => {
    setViewer(viewerId, viewerRole, viewerRecruits)
  }, [viewerId, viewerRole, viewerRecruits, setViewer])

  useEffect(() => {
    void ensureFetched()
  }, [viewerId, viewerRole, viewerRecruits, ensureFetched])

  return hasActive
}

/** Active scope's recruitment problem (#4a: replace_player / raise_level /
 *  best_available / young_talent / leadership / urgent) or null. Drives the
 *  #6 verdict re-weighting — the problem reshapes how the four lenses
 *  combine into the recommendation. */
export function useActiveRecruitingTargetProblem(): string | null {
  const { profile: viewer } = useAuthStore()
  const viewerId = viewer?.id ?? null
  const viewerRole = viewer?.role ?? null
  const viewerRecruits = viewer?.coach_recruits_for_team ?? null

  const setViewer = useRecruitingContextStore((s) => s.setViewer)
  const ensureFetched = useRecruitingContextStore((s) => s.ensureFetched)
  const problem = useRecruitingContextStore((s) => {
    const row = selectActiveRow(s)
    return (row?.target_problem ?? null) as string | null
  })

  useEffect(() => {
    setViewer(viewerId, viewerRole, viewerRecruits)
  }, [viewerId, viewerRole, viewerRecruits, setViewer])

  useEffect(() => {
    void ensureFetched()
  }, [viewerId, viewerRole, viewerRecruits, ensureFetched])

  return problem
}

/**
 * Declares which kind of role the mounted screen ranks (round 6): 'player'
 * on the Players tab / Find players / Shortlist, 'coach' on the Coaches tab.
 * Every active-context selector then reads that kind's context; reset on
 * unmount so other screens see the stored context.
 */
export function useRecruitingViewKind(kind: RecruitingViewKind): void {
  const setViewKind = useRecruitingContextStore((s) => s.setViewKind)
  useLayoutEffect(() => {
    setViewKind(kind)
    return () => setViewKind(null)
  }, [kind, setViewKind])
}
