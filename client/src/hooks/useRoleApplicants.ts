import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { logger } from '@/lib/logger'
import type { Vacancy } from '@/lib/supabase'
import { applicationRole, type ApplicationFactsRow, type ApplicationRole } from '@/lib/applicationRole'
import { DEFAULT_EXPIRY_DAYS, fitOrNull, fitTarget, type FitComponents, type FitState } from '@/lib/clubRecruiting'
import { heldDecision } from '@/lib/pendingDecisions'
import { patchKeptApplication } from '@/hooks/useClubRoles'
import { tRecruiting } from '@/i18n/ns/recruiting'

/**
 * Applicants of one role for its publishing club (Figma 04 Club ·
 * Applicants 324:411, DEV NOTE 327:555). Fit comes from compute_club_fit,
 * which only answers for the owning club or coach (hotfix 2026-09-24) —
 * this hook is only mounted on the club's own screens.
 */
export interface Applicant {
  applicationId: string
  status: string
  appliedAt: string | null
  updatedAt: string | null
  metadata: Record<string, unknown>
  viewed: boolean
  /** D3.4: the application came from an invite (opportunity_applications.invite_id). */
  invited: boolean
  fit: { state: FitState; components: FitComponents } | null
  /**
   * Two roles (2027-01): the side this application was sent with, whether the
   * person still has it, and their other role. `person.role` and the facts
   * under it already follow that side; this adds the mark, the tile and the
   * copy note. Null for an applicant that is not a person with a role.
   */
  asRole?: ApplicationRole | null
  person: {
    id: string
    fullName: string
    avatarUrl: string | null
    role: string | null
    position: string | null
    secondaryPosition: string | null
    nationalityCountryId: number | null
    nationality2CountryId: number | null
    baseLocation: string | null
    playingCategory: string | null
    lastActiveAt: string | null
    currentClub: string | null
    currentWorldClubId: string | null
  }
}

export interface RoleApplicants {
  loading: boolean
  error: string | null
  role: Vacancy | null
  applicants: Applicant[]
  expiryDays: number
  refresh: () => void
  /** Optimistic local status change (held decision) without a refetch. */
  setLocalStatus: (applicationId: string, status: string) => void
}

type Row = {
  id: string; status: string; applied_at: string | null; updated_at: string | null; metadata: unknown; invite_id?: string | null
  applicant: {
    id: string; full_name: string | null; avatar_url: string | null; role: string | null; position: string | null; secondary_position: string | null
    nationality_country_id: number | null; nationality2_country_id: number | null; base_location: string | null; playing_category: string | null
    last_active_at: string | null; current_club: string | null; current_world_club_id: string | null
    coach_specialization: string | null; coach_specialization_custom: string | null; coach_other_specializations: string[] | null; coaching_categories: string[] | null
  } | null
}

const cache = new Map<string, { at: number; value: Omit<RoleApplicants, 'refresh' | 'setLocalStatus' | 'loading' | 'error'> }>()
const TTL = 30_000

// Decisions are held for the Undo window before they're written, so the list
// reflects them locally: a patch updates the cache and every mounted list.
const listeners = new Set<(roleId: string, applicationId: string, status: string) => void>()

export function patchRoleApplicantStatus(roleId: string, applicationId: string, status: string): void {
  patchKeptApplication(applicationId, status)
  const hit = cache.get(roleId)
  if (hit) {
    hit.value = { ...hit.value, applicants: hit.value.applicants.map((a) => (a.applicationId === applicationId ? { ...a, status, updatedAt: new Date().toISOString() } : a)) }
    hit.at = Date.now()
  }
  listeners.forEach((fn) => fn(roleId, applicationId, status))
}

/** Mark an application opened by this club (drops its "New" dot). */
export function markRoleApplicantViewed(roleId: string, applicationId: string): void {
  const hit = cache.get(roleId)
  if (hit) hit.value = { ...hit.value, applicants: hit.value.applicants.map((a) => (a.applicationId === applicationId ? { ...a, viewed: true } : a)) }
}

/** The last loaded list whatever its age — for picking the next applicant to
 *  review (Club speed CS7); held decisions are already patched into it. */
export function cachedRoleApplicants(roleId: string): Applicant[] | null {
  return cache.get(roleId)?.value.applicants ?? null
}

export function peekRoleApplicants(roleId: string) {
  const hit = cache.get(roleId)
  return hit && Date.now() - hit.at < TTL ? hit.value : null
}

/**
 * The two reads of lib/applicationRole. Both are fenced on the server (hidden
 * profiles, blocked pairs, only the publisher or the applicant). A failure
 * leaves the list as it was before two roles: everyone read by their profile.
 */
export async function readApplicationRoles(applicationIds: string[]): Promise<ApplicationFactsRow[]> {
  if (!applicationIds.length) return []
  const out: ApplicationFactsRow[] = []
  for (let i = 0; i < applicationIds.length; i += 200) {
    const { data, error } = await supabase.rpc('get_application_role_facts' as never, { p_application_ids: applicationIds.slice(i, i + 200) } as never)
    if (error) { logger.debug('[applicationRoles] read failed', error); return [] }
    out.push(...((data ?? []) as unknown as ApplicationFactsRow[]))
  }
  return out
}
export async function readExtraRoles(profileIds: string[]): Promise<{ profile_id: string; role: string }[]> {
  const ids = [...new Set(profileIds)]
  if (!ids.length) return []
  const out: { profile_id: string; role: string }[] = []
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabase.rpc('get_profile_extra_roles' as never, { p_ids: ids.slice(i, i + 200) } as never)
    if (error) { logger.debug('[extraRoles] read failed', error); return [] }
    out.push(...((data ?? []) as unknown as { profile_id: string; role: string }[]))
  }
  return out
}

export function useRoleApplicants(roleId: string | null | undefined, clubId: string | null | undefined): RoleApplicants {
  const seeded = roleId ? peekRoleApplicants(roleId) : null
  const [state, setState] = useState<Omit<RoleApplicants, 'refresh' | 'setLocalStatus'>>({
    loading: !seeded, error: null, role: seeded?.role ?? null, applicants: seeded?.applicants ?? [], expiryDays: seeded?.expiryDays ?? DEFAULT_EXPIRY_DAYS,
  })
  const [nonce, setNonce] = useState(0)
  const refresh = useCallback(() => { if (roleId) cache.delete(roleId); setNonce((n) => n + 1) }, [roleId])
  const setLocalStatus = useCallback((applicationId: string, status: string) => {
    if (roleId) patchRoleApplicantStatus(roleId, applicationId, status)
  }, [roleId])

  useEffect(() => {
    const fn = (rid: string, applicationId: string, status: string) => {
      if (rid !== roleId) return
      setState((s) => ({ ...s, applicants: s.applicants.map((a) => (a.applicationId === applicationId ? { ...a, status, updatedAt: new Date().toISOString() } : a)) }))
    }
    listeners.add(fn)
    return () => { listeners.delete(fn) }
  }, [roleId])

  useEffect(() => {
    if (!roleId || !clubId) return
    let cancelled = false
    void (async () => {
      const [{ data: role, error: roleErr }, { data: rows, error: appErr }, { data: settings }] = await Promise.all([
        supabase.from('opportunities').select('*').eq('id', roleId).eq('club_id', clubId).maybeSingle(),
        supabase
          .from('opportunity_applications')
          .select(`id, status, applied_at, updated_at, metadata, invite_id,
            applicant:applicant_id ( id, full_name, avatar_url, role, position, secondary_position, nationality_country_id, nationality2_country_id, base_location, playing_category, last_active_at, current_club, current_world_club_id, coach_specialization, coach_specialization_custom, coach_other_specializations, coaching_categories )`)
          .eq('opportunity_id', roleId),
        supabase.from('application_response_settings').select('expiry_days').limit(1).maybeSingle(),
      ])
      if (cancelled) return
      if (roleErr || appErr) logger.debug('[useRoleApplicants] read failed', roleErr ?? appErr)
      if (!role) { setState((s) => ({ ...s, loading: false, error: tRecruiting('roleApplicants.notFound') })); return }
      // Withdrawn applications are readable since the D4 re-check (2026-10-02):
      // they sit under Closed, read-only, with no fit computed for them.
      const list = ((rows ?? []) as unknown as Row[]).filter((r) => r.applicant)
      const ids = list.map((r) => r.id)
      const target = fitTarget((role as Vacancy).gender)
      // One fit read for the whole list (compute_club_fit_batch, 2026-10-20):
      // closed and withdrawn applications get no fit, so they are not asked for.
      const fitWanted = target ? list.filter((r) => r.status !== 'no_response' && r.status !== 'withdrawn' && r.status !== 'filled') : []
      const [{ data: views }, { data: fitRows }, sentRows, extraRows] = await Promise.all([
        ids.length ? supabase.from('application_views').select('application_id').eq('viewer_id', clubId).in('application_id', ids) : Promise.resolve({ data: [] }),
        fitWanted.length
          ? supabase.rpc('compute_club_fit_batch', { p_owner_id: clubId, p_player_ids: fitWanted.map((r) => r.applicant!.id), p_target: target as string, p_region: null as unknown as string, p_opportunity_id: roleId })
          : Promise.resolve({ data: [] }),
        readApplicationRoles(ids),
        readExtraRoles(list.map((r) => r.applicant!.id)),
      ])
      if (cancelled) return
      const sentById = new Map(sentRows.map((r) => [r.application_id, r]))
      const extraByPerson = new Map(extraRows.map((r) => [r.profile_id, r]))
      const viewed = new Set(((views ?? []) as { application_id: string }[]).map((v) => v.application_id))
      const fitByPlayer = new Map(((fitRows ?? []) as { player_id: string; state: FitState; components: FitComponents }[]).map((f) => [f.player_id, { state: f.state, components: f.components }]))
      const fitById = new Map(fitWanted.map((r) => [r.id, fitOrNull(fitByPlayer.get(r.applicant!.id))] as const))
      const applicants: Applicant[] = list.map((r) => {
        const a = r.applicant!
        const sent = sentById.get(r.id) ?? null
        const asRole = applicationRole({ profile: a, sent, extra: extraByPerson.get(a.id) })
        const side = asRole?.side
        // A removed role has no fit to show (design, 31 December): its flag and
        // facts are no longer theirs to compare.
        const fit = asRole && !asRole.isLive ? null : fitById.get(r.id) ?? null
        return {
          applicationId: r.id,
          status: r.status,
          appliedAt: r.applied_at,
          updatedAt: r.updated_at,
          metadata: r.metadata && typeof r.metadata === 'object' && !Array.isArray(r.metadata) ? (r.metadata as Record<string, unknown>) : {},
          viewed: viewed.has(r.id),
          invited: !!r.invite_id,
          fit,
          asRole,
          person: {
            id: a.id, fullName: a.full_name?.trim() || tRecruiting('roleApplicants.memberFallback'), avatarUrl: a.avatar_url,
            // By the side applied with: the kind of the opportunity, not profiles.role.
            role: side?.role ?? a.role, position: side ? side.position : a.position, secondaryPosition: side ? side.secondaryPosition : a.secondary_position,
            nationalityCountryId: a.nationality_country_id, nationality2CountryId: a.nationality2_country_id, baseLocation: a.base_location,
            playingCategory: side ? side.playingCategory : a.playing_category, lastActiveAt: a.last_active_at,
            currentClub: side ? side.clubName : a.current_club, currentWorldClubId: side ? side.clubId : a.current_world_club_id,
          },
        }
      })
      for (const a of applicants) {
        const held = heldDecision(a.applicationId)
        if (held) a.status = held.kind === 'decline' ? 'rejected' : held.status
      }
      const value = { role: role as Vacancy, applicants, expiryDays: (settings as { expiry_days?: number } | null)?.expiry_days ?? DEFAULT_EXPIRY_DAYS }
      cache.set(roleId, { at: Date.now(), value })
      setState({ loading: false, error: null, ...value })
    })().catch((err) => {
      logger.debug('[useRoleApplicants] failed', err)
      if (!cancelled) setState((s) => ({ ...s, loading: false, error: tRecruiting('roleApplicants.loadFailed') }))
    })
    return () => { cancelled = true }
  }, [roleId, clubId, nonce])

  return { ...state, refresh, setLocalStatus }
}
