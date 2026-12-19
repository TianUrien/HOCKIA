import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'

// Back from a role's applicants opened the club's list on skeletons, shorter
// than the list, so the place was lost (iPhone 2026-12-19).
const reads = vi.hoisted(() => ({ hold: false, error: null as null | { message: string } }))
vi.mock('@/lib/supabase', () => {
  const rows: Record<string, unknown> = {
    opportunities: [{ id: 'r1', club_id: 'club1', status: 'open', created_at: '2026-06-02' }],
    application_response_settings: { expiry_days: 14 },
    opportunity_applications: [],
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

  it('opens with the list already read, for the same club and on Back only', async () => {
    const { useClubRoles } = await import('@/hooks/useClubRoles')
    const first = renderHook(() => useClubRoles('club1'))
    await waitFor(() => expect(first.result.current.loading).toBe(false))
    first.unmount()
    reads.hold = true
    const back = renderHook(() => useClubRoles('club1', true)).result.current
    expect(back.loading).toBe(false)
    expect(back.open.map((r) => r.id)).toEqual(['r1'])
    expect(renderHook(() => useClubRoles('club1')).result.current.loading).toBe(true)
    expect(renderHook(() => useClubRoles('club2', true)).result.current.open).toEqual([])
  })

  it('does not keep a failed read', async () => {
    const { useClubRoles } = await import('@/hooks/useClubRoles')
    reads.error = { message: 'down' }
    const first = renderHook(() => useClubRoles('club1'))
    await waitFor(() => expect(first.result.current.loading).toBe(false))
    expect(renderHook(() => useClubRoles('club1', true)).result.current.loading).toBe(true)
  })
})
