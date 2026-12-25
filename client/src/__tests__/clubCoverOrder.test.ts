import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'

// Fault 83 (2026-12-25): the club profile read the photos in the opposite order
// of the owner's photo screen, so the cover showed the oldest ones. This client
// really sorts, so the test follows what each hook asks for.
type Row = Record<string, string | number | boolean | null>
const db = vi.hoisted(() => ({ rows: [] as Record<string, string | number | boolean | null>[] }))

vi.mock('@/lib/supabase', () => {
  const from = (table: string) => {
    const orders: { column: string; ascending: boolean }[] = []
    let limit = Infinity
    const answer = () => {
      const data = [...(table === 'club_media' ? db.rows : [])].sort((a: Row, b: Row) => {
        for (const { column, ascending } of orders) {
          const [x, y] = [a[column] ?? 0, b[column] ?? 0]
          if (x !== y) return (x < y ? -1 : 1) * (ascending ? 1 : -1)
        }
        return 0
      })
      return { data: data.slice(0, limit), error: null }
    }
    const q: Record<string, unknown> = {
      select: () => q, eq: () => q,
      order: (column: string, o?: { ascending?: boolean }) => { orders.push({ column, ascending: o?.ascending ?? true }); return q },
      limit: (n: number) => { limit = n; return q },
      maybeSingle: async () => ({ data: null, error: null }),
      then: (ok: (v: unknown) => unknown) => Promise.resolve(answer()).then(ok),
    }
    return q
  }
  return { supabase: { from, rpc: vi.fn(async () => ({ data: [], error: null })) } }
})

import { useClubMedia } from '@/hooks/useClubMedia'
import { useClubProfileScrollData } from '@/hooks/useClubProfileScrollData'

const photo = (id: string, order_index: number | null, created_at: string): Row =>
  ({ id, file_url: `https://x/${id}.jpg`, caption: null, order_index, created_at, is_featured: false })

let club = 0
async function both() {
  const id = `club-${++club}` // the profile keeps a short cache per club
  const owner = renderHook(() => useClubMedia(id))
  const profile = renderHook(() => useClubProfileScrollData(id, null, false))
  await waitFor(() => { expect(owner.result.current.photos.length).toBeGreaterThan(0); expect(profile.result.current.photos.length).toBeGreaterThan(0) })
  return { owner: owner.result.current.photos.map((p) => p.id), profile: profile.result.current.photos.map((p) => p.id) }
}

describe('a club\'s cover shows the photos the club put first', () => {
  beforeEach(() => { db.rows = [] })

  it('in the same order as the owner\'s photo screen', async () => {
    db.rows = [photo('oldest', 0, '2026-01-01'), photo('first', 7, '2026-02-01'), photo('second', 3, '2026-03-01')]
    const r = await both()
    expect(r.owner).toEqual(['first', 'second', 'oldest'])
    expect(r.profile).toEqual(r.owner)
  })

  it('photos added together, with the same position, too', async () => {
    db.rows = [photo('a', 1, '2026-01-01'), photo('c', 1, '2026-01-03'), photo('b', 1, '2026-01-02')]
    const r = await both()
    expect(r.profile).toEqual(['c', 'b', 'a'])
    expect(r.profile).toEqual(r.owner)
  })

  it('a new photo reaches the cover of a club with more than six', async () => {
    db.rows = Array.from({ length: 8 }, (_, n) => photo(`p${n}`, n, `2026-01-0${n + 1}`))
    const r = await both()
    expect(r.profile[0]).toBe('p7')
    expect(r.profile).toEqual(r.owner.slice(0, 6))
  })
})
