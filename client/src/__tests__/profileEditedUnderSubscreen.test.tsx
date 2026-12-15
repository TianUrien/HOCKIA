/**
 * On the phone the profile stays mounted under a pushed sub-screen, so an edit
 * made there has to reach it: quietly, without emptying what is on screen.
 */
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

type Answer = { data: unknown; error: unknown; count?: number }
const db = vi.hoisted(() => ({
  career: { data: [] as unknown, error: null as unknown },
  careerReads: 0,
  hold: null as Promise<void> | null,
  references: { data: [] as unknown, error: null as unknown },
  referenceReads: 0,
}))

vi.mock('@/lib/supabase', () => {
  const from = (table: string) => {
    const q: Record<string, unknown> = {}
    for (const m of ['select', 'in', 'order', 'eq', 'limit']) q[m] = () => q
    q.then = (ok: (r: Answer) => unknown, no: (e: unknown) => unknown) => {
      if (table !== 'career_history') return Promise.resolve({ data: [], error: null, count: 0 }).then(ok, no)
      db.careerReads += 1
      return (db.hold ?? Promise.resolve()).then(() => db.career).then(ok, no)
    }
    return q
  }
  const rpc = (name: string) => {
    if (name === 'get_profile_references') { db.referenceReads += 1; return Promise.resolve(db.references) }
    return Promise.resolve({ data: [], error: null })
  }
  return { supabase: { from, rpc } }
})
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), debug: vi.fn(), warn: vi.fn(), info: vi.fn() } }))
vi.mock('@/lib/auth', () => {
  const state = { user: { id: 'me' }, profile: { id: 'me', role: 'player' } }
  return { useAuthStore: (sel?: (s: typeof state) => unknown) => (sel ? sel(state) : state) }
})
vi.mock('@/lib/trackDbEvent', () => ({ trackDbEvent: vi.fn() }))

import { clearProfileScrollCache, useProfileEdited, useProfileScrollData } from '@/hooks/useProfileScrollData'
import { useTrustedReferences } from '@/hooks/useTrustedReferences'

const row = (club: string) => ({ id: club, club_name: club, entry_type: 'club', world_club: null })
const reference = (id: string) => ({ id, relationship_type: 'coach', endorsement_text: id, accepted_at: '2026-01-01', reference_profile: null })

beforeEach(() => {
  clearProfileScrollCache('p1')
  db.career = { data: [row('Old HC')], error: null }
  db.careerReads = 0
  db.hold = null
  db.references = { data: [reference('r1')], error: null }
  db.referenceReads = 0
})

describe('the profile under a sub-screen', () => {
  it('re-reads after an edit and keeps the old content until the new arrives', async () => {
    const { result } = renderHook(() => useProfileScrollData('p1'))
    await waitFor(() => expect(result.current.career[0]?.clubName).toBe('Old HC'))
    let release = () => {}
    db.hold = new Promise((r) => { release = r })
    db.career = { data: [row('New HC')], error: null }
    act(() => clearProfileScrollCache('p1'))
    await waitFor(() => expect(db.careerReads).toBe(2))
    expect(result.current.loading).toBe(false)
    expect(result.current.career[0].clubName).toBe('Old HC')
    await act(async () => { release() })
    await waitFor(() => expect(result.current.career[0].clubName).toBe('New HC'))
  })

  it('a failed re-read does not empty the profile', async () => {
    const { result } = renderHook(() => useProfileScrollData('p1'))
    await waitFor(() => expect(result.current.career).toHaveLength(1))
    db.career = { data: null, error: { message: 'x' } }
    act(() => clearProfileScrollCache('p1'))
    await waitFor(() => expect(db.careerReads).toBe(2))
    await act(async () => { await Promise.resolve() })
    expect(result.current.career[0].clubName).toBe('Old HC')
    expect(result.current.loading).toBe(false)
  })

  it('several edits in a row count once, another profile and an unmounted one not at all', async () => {
    const on = vi.fn()
    const { unmount } = renderHook(() => useProfileEdited('p1', on))
    act(() => { clearProfileScrollCache('p1'); clearProfileScrollCache('p1'); clearProfileScrollCache('p2') })
    await waitFor(() => expect(on).toHaveBeenCalledTimes(1))
    unmount()
    clearProfileScrollCache('p1')
    await new Promise((r) => setTimeout(r, 200))
    expect(on).toHaveBeenCalledTimes(1)
  })

  it('a reference changed in one screen reaches the profile, without placeholders', async () => {
    const profile = renderHook(() => useTrustedReferences('p1'))
    const desk = renderHook(() => useTrustedReferences('me'))
    await waitFor(() => expect(profile.result.current.acceptedReferences).toHaveLength(1))
    await waitFor(() => expect(desk.result.current.loading).toBe(false))
    const seen: boolean[] = []
    db.references = { data: [reference('r1'), reference('r2')], error: null }
    await act(async () => { await desk.result.current.respondToRequest({ referenceId: 'r2', accept: true }) })
    seen.push(profile.result.current.loading)
    await waitFor(() => expect(profile.result.current.acceptedReferences).toHaveLength(2))
    expect(seen).toEqual([false])
  })
})
