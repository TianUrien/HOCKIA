import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { logger } from '@/lib/logger'
import type { Vacancy } from '@/lib/supabase'
import { DEFAULT_EXPIRY_DAYS, pipelineOf, type Pipeline } from '@/lib/clubRecruiting'
import { dropScreenStills } from '@/lib/edgeBack'
import { heldDecision } from '@/lib/pendingDecisions'
import { forgetOnSessionEnd } from '@/lib/sessionMemory'

/**
 * Data for the club's Opportunities tab (Figma 04 Club 324:264, DEV NOTE
 * 327:547): the club's roles, each role's pipeline (pending → To review,
 * shortlisted, rejected → Declined, maybe, no_response → closed), the
 * pending applied_at dates for the amber notice, the expiry window from
 * application_response_settings. (The Shortlist count is the active role's
 * list — useRoleShortlist in hooks/useScouting.)
 */
export type ClubRole = Vacancy & {
  pipeline: Pipeline
  pendingAppliedAt: string[]
}

export interface ClubRolesData {
  loading: boolean
  open: ClubRole[]
  closed: ClubRole[]
  expiryDays: number
  refresh: () => void
}

type Loaded = Omit<ClubRolesData, 'refresh'>
interface AppRow { id: string; opportunity_id: string; status: string; applied_at: string | null }
interface Kept { clubId: string; roles: Vacancy[]; apps: AppRow[]; expiryDays: number }

/**
 * The last list read in this session. The screen opens with it at once, tabs
 * and counts included, while a fresh read runs behind: on Back, after a save
 * and on a tap on the tab alike (fault 66: grey placeholders for 0.4 s on every
 * visit, though the list had just been on screen). Whatever changes an opportunity or an application from inside it
 * writes the change here too, so the first frame is already right: a closed
 * opportunity showed as open for half a second (iPhone 2026-12-19). The swipe's
 * copies of the screens behind show the old one too, so they become placeholders.
 */
let kept: Kept | null = null
forgetOnSessionEnd(() => { kept = null })

/** An opportunity was saved, closed or reopened. One the list has not read yet joins it. */
export function patchKeptRole(id: string, patch: Partial<Vacancy>): void {
  dropScreenStills()
  if (!kept) return
  if (kept.roles.some((r) => r.id === id)) kept = { ...kept, roles: kept.roles.map((r) => (r.id === id ? { ...r, ...patch } : r)) }
  else if (patch.club_id === kept.clubId) kept = { ...kept, roles: [{ ...patch, id, created_at: new Date().toISOString() } as Vacancy, ...kept.roles] }
}

/** A draft was deleted. */
export function dropKeptRole(id: string): void {
  dropScreenStills()
  if (kept) kept = { ...kept, roles: kept.roles.filter((r) => r.id !== id) }
}

/** One application moved. */
export function patchKeptApplication(applicationId: string, status: string): void {
  dropScreenStills()
  if (kept) kept = { ...kept, apps: kept.apps.map((a) => (a.id === applicationId ? { ...a, status } : a)) }
}

/** Closing a role answers everyone still waiting on it. */
export function settleKeptApplications(roleId: string, from: readonly string[], to: string): void {
  dropScreenStills()
  if (kept) kept = { ...kept, apps: kept.apps.map((a) => (a.opportunity_id === roleId && from.includes(a.status) ? { ...a, status: to } : a)) }
}

function build({ roles, apps, expiryDays }: Kept): Loaded {
  const byRole = new Map<string, AppRow[]>()
  for (const a of apps) {
    // A decision inside its Undo window is not written yet: the club already made it.
    const held = heldDecision(a.id)
    const row = held ? { ...a, status: held.kind === 'decline' ? 'rejected' : held.status } : a
    byRole.set(a.opportunity_id, [...(byRole.get(a.opportunity_id) ?? []), row])
  }
  const withPipeline: ClubRole[] = roles.map((r) => {
    const rows = byRole.get(r.id) ?? []
    return {
      ...r,
      pipeline: pipelineOf(rows.map((x) => x.status)),
      pendingAppliedAt: rows.filter((x) => x.status === 'pending' && x.applied_at).map((x) => x.applied_at as string),
    }
  })
  return {
    loading: false,
    // Roles with applicants waiting first, oldest waiting first; then newest.
    // Drafts first (newest first), then open roles (Figma DEV NOTE 330:769:
    // drafts show under Open with a "Draft" pill).
    open: [
      ...withPipeline.filter((r) => r.status === 'draft').sort((a, b) => (b.updated_at ?? b.created_at ?? '').localeCompare(a.updated_at ?? a.created_at ?? '')),
      ...withPipeline.filter((r) => r.status === 'open').sort((a, b) => {
        const oa = a.pendingAppliedAt.length ? a.pendingAppliedAt.reduce((x, y) => (x < y ? x : y)) : null
        const ob = b.pendingAppliedAt.length ? b.pendingAppliedAt.reduce((x, y) => (x < y ? x : y)) : null
        if (oa && ob) return oa.localeCompare(ob)
        if (oa) return -1
        if (ob) return 1
        return (b.created_at ?? '').localeCompare(a.created_at ?? '')
      }),
    ],
    closed: withPipeline.filter((r) => r.status === 'closed'),
    expiryDays,
  }
}

export function useClubRoles(clubId: string | null | undefined): ClubRolesData {
  const [state, setState] = useState<Loaded>(() => (kept && kept.clubId === clubId ? build(kept) : { loading: true, open: [], closed: [], expiryDays: DEFAULT_EXPIRY_DAYS }))
  const [nonce, setNonce] = useState(0)
  const refresh = useCallback(() => setNonce((n) => n + 1), [])

  useEffect(() => {
    if (!clubId) return
    let cancelled = false
    void (async () => {
      const [{ data: roles, error }, { data: settings }] = await Promise.all([
        supabase.from('opportunities').select('*').eq('club_id', clubId).in('status', ['draft', 'open', 'closed']).order('created_at', { ascending: false }),
        supabase.from('application_response_settings').select('expiry_days').limit(1).maybeSingle(),
      ])
      if (error) logger.debug('[useClubRoles] roles failed', error)
      const list = (roles ?? []) as Vacancy[]
      const ids = list.map((r) => r.id)
      const { data: apps } = ids.length
        ? await supabase.from('opportunity_applications').select('id, opportunity_id, applicant_id, status, applied_at').in('opportunity_id', ids)
        : { data: [] as AppRow[] }
      if (cancelled) return
      const next: Kept = { clubId, roles: list, apps: (apps ?? []) as AppRow[], expiryDays: (settings as { expiry_days?: number } | null)?.expiry_days ?? DEFAULT_EXPIRY_DAYS }
      if (!error) kept = next
      setState(build(next))
    })().catch((err) => {
      logger.debug('[useClubRoles] failed', err)
      if (!cancelled) setState((s) => ({ ...s, loading: false }))
    })
    return () => { cancelled = true }
  }, [clubId, nonce])

  return { ...state, refresh }
}
