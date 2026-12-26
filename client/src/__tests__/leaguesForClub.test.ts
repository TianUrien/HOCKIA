import { expect, it, vi } from 'vitest'

const REGIONS = [{ id: 1, name: 'Norte' }, { id: 2, name: 'Sur' }]
const h = vi.hoisted(() => ({ regions: [] as { id: number; name: string }[], or: vi.fn(), eq: vi.fn() }))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      if (table === 'world_provinces') return { select: () => ({ eq: async () => ({ data: h.regions, error: null }) }) }
      const rows = { data: [{ id: 10, name: 'Nacional', province_id: null }, { id: 11, name: 'Liga', province_id: 1 }, { id: 12, name: 'Liga', province_id: 2 }], error: null }
      const q = { or: (e: string) => { h.or(e); return q }, eq: (k: string, v: number) => { h.eq(k, v); return q }, order: () => q, then: (ok: (v: unknown) => unknown) => Promise.resolve(rows).then(ok) }
      return { select: () => q }
    },
  },
}))
import { fetchLeaguesForClub } from '@/lib/clubRegistration'

it('asks for the leagues of the country and of its regions: a regional league can lack its country', async () => {
  h.regions = REGIONS
  const leagues = await fetchLeaguesForClub({ countryId: 34, provinceId: null })
  expect(h.or).toHaveBeenCalledWith('country_id.eq.34,province_id.in.(1,2)')
  expect(leagues).toEqual([{ id: 10, name: 'Nacional', region: null }, { id: 11, name: 'Liga', region: 'Norte' }, { id: 12, name: 'Liga', region: 'Sur' }])
})
it('a club with a region is not offered the leagues of another one', async () => {
  h.regions = REGIONS
  expect((await fetchLeaguesForClub({ countryId: 34, provinceId: 1 })).map((l) => l.id)).toEqual([10, 11])
})
it('a country without regions asks only for its own', async () => {
  h.regions = []
  await fetchLeaguesForClub({ countryId: 5, provinceId: null })
  expect(h.eq).toHaveBeenCalledWith('country_id', 5)
})
