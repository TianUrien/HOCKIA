import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
const OLD = '11111111-1111-4111-8111-111111111111'; const KEPT = '22222222-2222-4222-8222-222222222222'
const db = vi.hoisted(() => ({ rows: {} as Record<string, Record<string, unknown> | null> }))
vi.mock('@/lib/supabase', () => ({ supabase: { from: (table: string) => {
  let id = ''
  const q = { select: () => q, eq: (_c: string, v: string) => { id = String(v); return q }, in: () => Promise.resolve({ data: [] }), maybeSingle: () => q, returns: () => q, then: (done: (r: unknown) => unknown) => Promise.resolve({ data: db.rows[`${table}:${id}`] ?? null, error: null }).then(done) }
  return q
} } }))
import handler from '../../api/world-page'
import { fetchWorldClub } from '@/lib/worldDirectory'

describe('the link of a club that was merged', () => {
  beforeEach(() => { vi.stubEnv('VITE_SUPABASE_URL', 'https://db.test'); vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'k') })
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); db.rows = {} })
  const ask = (moved: unknown[] | number) => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url.endsWith('/app.html') ? new Response('<html><head></head><body><div id="root"></div></body></html>')
      : url.includes('world_club_redirects') ? (typeof moved === 'number' ? new Response('', { status: moved }) : Response.json(moved)) : Response.json([])))
    return handler(new Request(`https://hockia.test/api/world-page?club=${OLD}`))
  }
  it('the server answers with a permanent redirect', async () => {
    const res = await ask([{ club_id: KEPT }])
    expect(res.status).toBe(301); expect(res.headers.get('location')).toBe(`https://hockia.test/world/clubs/${KEPT}`)
  })
  it('an unknown club, or a database without the table yet, stays not found', async () => {
    for (const moved of [[], 404]) { const res = await ask(moved); expect(res.status).toBe(200); expect(await res.text()).toContain('unknown-club') }
  })
  it('the app opens the one that stayed', async () => {
    db.rows[`world_club_redirects:${OLD}`] = { club_id: KEPT }
    db.rows[`world_clubs:${KEPT}`] = { id: KEPT, club_name: 'Club', country_id: null, women_league_id: null, men_league_id: null }
    expect((await fetchWorldClub(OLD))?.club.id).toBe(KEPT)
    db.rows = {}; expect(await fetchWorldClub(OLD)).toBeNull()
  })
})
