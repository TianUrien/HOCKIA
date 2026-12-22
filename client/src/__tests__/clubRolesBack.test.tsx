import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'

// Back from a role's applicants opened the club's list on skeletons, shorter
// than the list, so the place was lost (iPhone 2026-12-19).
const reads = vi.hoisted(() => ({ hold: false, error: null as null | { message: string } }))
vi.mock('@/lib/supabase', () => {
  const rows: Record<string, unknown> = {
    opportunities: [{ id: 'r1', club_id: 'club1', status: 'open', created_at: '2026-06-02' }],
    application_response_settings: { expiry_days: 14 },
    opportunity_applications: [{ id: 'a1', opportunity_id: 'r1', applicant_id: 'p1', status: 'pending', applied_at: '2026-06-03' }, { id: 'a2', opportunity_id: 'r1', applicant_id: 'p2', status: 'shortlisted', applied_at: '2026-06-03' }],
  }
  const query = (table: string) => {
    const q: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'in', 'order', 'limit', 'maybeSingle']) q[m] = () => q
    q.then = (ok: (v: unknown) => unknown) => (reads.hold ? new Promise(() => undefined) : Promise.resolve({ data: reads.error ? null : rows[table], error: reads.error })).then(ok)
    return q
  }
  return { supabase: { from: query } }
})

describe('the club list on Back', () => {
  beforeEach(() => { vi.resetModules(); reads.hold = false; reads.error = null })

  it('opens with the list already read, on any visit, for the same club only (fault 66)', async () => {
    const { useClubRoles } = await import('@/hooks/useClubRoles')
    const first = renderHook(() => useClubRoles('club1'))
    await waitFor(() => expect(first.result.current.loading).toBe(false))
    first.unmount()
    reads.hold = true
    // A tap on the tab is a plain mount: no placeholders, tabs and counts included.
    const again = renderHook(() => useClubRoles('club1')).result.current
    expect(again.loading).toBe(false)
    expect(again.open.map((r) => r.id)).toEqual(['r1'])
    const other = renderHook(() => useClubRoles('club2')).result.current
    expect(other.loading).toBe(true)
    expect(other.open).toEqual([])
  })

  it('forgets the list when the session ends', async () => {
    const { useClubRoles } = await import('@/hooks/useClubRoles')
    const { forgetSessionMemory } = await import('@/lib/sessionMemory')
    const first = renderHook(() => useClubRoles('club1'))
    await waitFor(() => expect(first.result.current.loading).toBe(false))
    first.unmount()
    reads.hold = true
    forgetSessionMemory()
    expect(renderHook(() => useClubRoles('club1')).result.current.loading).toBe(true)
  })

  it('does not keep a failed read', async () => {
    const { useClubRoles } = await import('@/hooks/useClubRoles')
    reads.error = { message: 'down' }
    const first = renderHook(() => useClubRoles('club1'))
    await waitFor(() => expect(first.result.current.loading).toBe(false))
    expect(renderHook(() => useClubRoles('club1')).result.current.loading).toBe(true)
  })

  // A closed opportunity showed as open for half a second on Back (iPhone 2026-12-19).
  const loaded = async () => {
    const mod = await import('@/hooks/useClubRoles')
    const first = renderHook(() => mod.useClubRoles('club1'))
    await waitFor(() => expect(first.result.current.loading).toBe(false))
    first.unmount()
    reads.hold = true
    return { ...mod, back: () => renderHook(() => mod.useClubRoles('club1')).result.current }
  }

  it('a closed opportunity is already closed, and an answered one already counted', async () => {
    const { back, patchKeptRole, settleKeptApplications } = await loaded()
    patchKeptRole('r1', { status: 'closed', closed_reason: 'filled' })
    settleKeptApplications('r1', ['pending', 'shortlisted'], 'filled')
    expect(back().open).toEqual([])
    expect(back().closed[0]).toMatchObject({ id: 'r1', pipeline: { toReview: 0, filled: 2 }, pendingAppliedAt: [] })
    patchKeptRole('r1', { status: 'open' })
    expect(back().open).toHaveLength(1)
  })

  it('a decision on an applicant, an edit, a new opportunity and a deleted draft are there too', async () => {
    const { back, dropKeptRole, patchKeptRole } = await loaded()
    const { patchRoleApplicantStatus } = await import('@/hooks/useRoleApplicants')
    patchRoleApplicantStatus('r1', 'a1', 'shortlisted')
    expect(back().open[0].pipeline).toMatchObject({ toReview: 0, shortlisted: 2 })
    patchKeptRole('r1', { title: 'New title' })
    expect(back().open[0].title).toBe('New title')
    patchKeptRole('r2', { club_id: 'club1', status: 'draft' })
    patchKeptRole('r3', { club_id: 'another', status: 'open' })
    expect(back().open.map((r) => r.id)).toEqual(['r2', 'r1'])
    dropKeptRole('r2')
    expect(back().open.map((r) => r.id)).toEqual(['r1'])
  })

  it('a decision inside its Undo window counts, though the server does not have it yet', async () => {
    const { holdDecision, undoDecision } = await import('@/lib/pendingDecisions')
    const { back } = await loaded()
    holdDecision({ kind: 'decline', applicationId: 'a1', reason: 'other', message: 'm' })
    expect(back().open[0].pipeline).toMatchObject({ toReview: 0, declined: 1 })
    undoDecision('a1')
    expect(back().open[0].pipeline).toMatchObject({ toReview: 1, declined: 0 })
  })
})
