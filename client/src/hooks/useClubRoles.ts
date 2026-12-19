import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { logger } from '@/lib/logger'
import type { Vacancy } from '@/lib/supabase'
import { DEFAULT_EXPIRY_DAYS, pipelineOf, type Pipeline } from '@/lib/clubRecruiting'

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
/** The last list read, for Back only: it opens at its full height while a fresh read runs. */
let last: { clubId: string; state: Loaded } | null = null

export function useClubRoles(clubId: string | null | undefined, back = false): ClubRolesData {
  const [state, setState] = useState<Loaded>(() => (back && last && last.clubId === clubId ? last.state : { loading: true, open: [], closed: [], expiryDays: DEFAULT_EXPIRY_DAYS }))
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
        ? await supabase.from('opportunity_applications').select('opportunity_id, applicant_id, status, applied_at').in('opportunity_id', ids)
        : { data: [] as { opportunity_id: string; applicant_id: string; status: string; applied_at: string | null }[] }
      if (cancelled) return
      const byRole = new Map<string, { status: string; applied_at: string | null }[]>()
      for (const a of (apps ?? []) as { opportunity_id: string; applicant_id: string; status: string; applied_at: string | null }[]) {
        const arr = byRole.get(a.opportunity_id) ?? []
        arr.push(a)
        byRole.set(a.opportunity_id, arr)
      }
      const withPipeline: ClubRole[] = list.map((r) => {
        const rows = byRole.get(r.id) ?? []
        return {
          ...r,
          pipeline: pipelineOf(rows.map((x) => x.status)),
          pendingAppliedAt: rows.filter((x) => x.status === 'pending' && x.applied_at).map((x) => x.applied_at as string),
        }
      })
      const next: Loaded = {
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
        expiryDays: (settings as { expiry_days?: number } | null)?.expiry_days ?? DEFAULT_EXPIRY_DAYS,
      }
      if (!error) last = { clubId, state: next }
      setState(next)
    })().catch((err) => {
      logger.debug('[useClubRoles] failed', err)
      if (!cancelled) setState((s) => ({ ...s, loading: false }))
    })
    return () => { cancelled = true }
  }, [clubId, nonce])

  return { ...state, refresh }
}
