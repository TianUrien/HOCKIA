import { cleanup, render, screen, within, waitFor, fireEvent } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

type Row = Record<string, unknown>
const db = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  fenced: new Set<string>(),
  failing: new Set<string>(),
  rpcs: [] as string[],
}))
const auth = vi.hoisted(() => ({ user: null as { id: string } | null, profile: null as Record<string, unknown> | null }))

// A small stand-in for PostgREST: just the filters World uses.
vi.mock('@/lib/supabase', () => {
  const from = (table: string) => {
    let rows = [...(db.tables[table] ?? [])]
    const failed = db.failing.has(table)
    const result = (one: boolean) => (failed ? { data: null, error: { message: 'down' } } : { data: one ? rows[0] ?? null : rows, error: null })
    const q: Record<string, unknown> = {
      select: () => q, order: () => q, returns: () => q,
      eq: (k: string, v: unknown) => { rows = rows.filter((r) => r[k] === v); return q },
      ilike: (k: string, v: string) => { rows = rows.filter((r) => String(r[k]).toLowerCase() === v.toLowerCase()); return q },
      in: (k: string, v: unknown[]) => { rows = rows.filter((r) => v.includes(r[k])); return q },
      or: (expr: string) => {
        const tests = expr.match(/\w+\.(?:eq\.[^,]+|in\.\([^)]*\))/g)!.map((part) => {
          const [, key, op, value] = part.match(/^(\w+)\.(eq|in)\.(.*)$/)!
          const values = op === 'in' ? value.slice(1, -1).split(',') : [value]
          return (r: Row) => values.includes(String(r[key]))
        })
        rows = rows.filter((r) => tests.some((t) => t(r)))
        return q
      },
      maybeSingle: () => { const p = Promise.resolve(result(true)); return Object.assign(p, { returns: () => p }) },
      then: (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve(result(false)).then(ok, no),
    }
    return q
  }
  return {
    supabase: {
      from,
      rpc: (name: string, args: Record<string, string>) => {
        db.rpcs.push(name)
        if (name === 'viewer_can_view_open_opportunity') return Promise.resolve({ data: !db.fenced.has(args.p_club_id), error: null })
        if (db.failing.has(name)) return Promise.resolve({ data: null, error: { message: 'down' } })
        return Promise.resolve({ data: (db.tables.world_clubs ?? []).filter((c) => String(c.club_name).toLowerCase().includes(args.p_query.toLowerCase())).map((c) => ({ id: c.id, country_name: 'Germany' })), error: null })
      },
    },
  }
})
vi.mock('@/lib/auth', () => ({ useAuthStore: (pick: (s: typeof auth) => unknown) => pick(auth) }))
vi.mock('@/components', () => ({ Header: () => null }))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() } }))

import { currentDetailBack } from '@/lib/edgeBack'
import WorldPage from '@/pages/WorldPage'
import WorldCountryPage from '@/pages/WorldCountryPage'
import WorldProvincePage from '@/pages/WorldProvincePage'
import WorldLeaguePage from '@/pages/WorldLeaguePage'
import WorldClubPage from '@/pages/WorldClubPage'
import { legacyWorldTarget, memberCategory, worldClubPath } from '@/lib/worldDirectory'

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const club = (n: number, name: string, extra: Row = {}): Row => ({
  id: uuid(n), club_name: name, avatar_url: null, country_id: 1, women_league_id: null, men_league_id: null, claimed_profile_id: null, claimed_profile: null, ...extra,
})
const claimed = (id: string, username: string | null = null) => ({ claimed_profile_id: id, claimed_profile: { id, username, avatar_url: null } })
const country = (id: number, code: string, name: string, clubs: number, leagues: number): Row => ({
  country_id: id, country_code: code, country_name: name, flag_emoji: null, total_clubs: clubs, total_leagues: leagues,
})

// Every visit has its own history key, as in the app.
let visit = 0
function open(path: string) {
  const router = createMemoryRouter([
    { path: '/world', element: <WorldPage /> },
    { path: '/world/clubs/:id', element: <WorldClubPage /> },
    { path: '/world/:countrySlug', element: <WorldCountryPage /> },
    { path: '/world/:countrySlug/leagues/:leagueId', element: <WorldLeaguePage /> },
    { path: '/world/:countrySlug/:provinceSlug', element: <WorldProvincePage /> },
    { path: '*', element: <p>elsewhere</p> },
  ], { initialEntries: [{ pathname: path.split('?')[0], search: path.includes('?') ? `?${path.split('?')[1]}` : '', key: `visit-${++visit}` }] })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>)
  return router
}
const names = (region: HTMLElement) => within(region).getAllByRole('link').map((a) => a.querySelector('.font-semibold')?.textContent)

beforeEach(() => {
  auth.user = null
  auth.profile = null
  db.fenced.clear(); db.failing.clear(); db.rpcs.length = 0
  Element.prototype.scrollIntoView = vi.fn()
  window.scrollTo = vi.fn() as never
  window.history.replaceState(null, '')
  db.tables = {
    world_countries_with_directory: [country(2, 'IT', 'Italy', 0, 3), country(1, 'DE', 'Germany', 5, 2), country(3, 'AR', 'Argentina', 1, 0)],
    countries: [{ id: 1, code: 'DE', name: 'Germany', flag_emoji: null }, { id: 9, code: 'CL', name: 'Chile', flag_emoji: null }],
    world_provinces: [{ id: 7, name: 'North', slug: 'north', country_id: 1 }],
    world_leagues: [
      { id: 10, name: '1. Bundesliga', country_id: 1, province_id: null },
      { id: 11, name: 'Regional league', country_id: null, province_id: 7 },
      { id: 12, name: 'Empty league', country_id: 1, province_id: null },
    ],
    world_clubs: [
      club(1, 'Zebra HC', { women_league_id: 10, men_league_id: 10, ...claimed('p1', 'zebra') }),
      club(2, 'Alpha HC', { women_league_id: 10 }),
      club(3, 'Men Only HC', { men_league_id: 11 }),
      club(4, 'Hidden HC', { women_league_id: 10, claimed_profile_id: 'p-hidden', avatar_url: 'https://x/crest.png' }),
      club(5, 'Loose HC'),
    ],
    opportunities: [{ club_id: 'p1', status: 'open' }, { club_id: 'p1', status: 'open' }, { club_id: 'p1', status: 'closed' }],
  }
})

describe('World: countries', () => {
  it('lists the member’s country first, then A to Z, and countries without clubs last with no zero', async () => {
    auth.user = { id: 'me' }; auth.profile = { nationality_country_id: 1 }
    open('/world')
    expect(names(await screen.findByRole('region', { name: 'Your country' }))).toEqual(['Germany'])
    expect(names(screen.getByRole('region', { name: 'All countries' }))).toEqual(['Argentina', 'Germany'])
    expect(names(screen.getByRole('region', { name: 'Leagues only' }))).toEqual(['Italy'])
    expect(screen.getAllByText('5 clubs, 2 leagues')).toHaveLength(2)
    expect(document.body.textContent).not.toMatch(/\b0 (club|league)/)
  })

  it('searches countries without accents and clubs by name', async () => {
    open('/world')
    const field = await screen.findByRole('searchbox')
    await screen.findByRole('region', { name: 'All countries' })
    fireEvent.change(field, { target: { value: 'gérm' } })
    expect(names(screen.getByRole('region', { name: 'Countries' }))).toEqual(['Germany'])
    fireEvent.change(field, { target: { value: 'zebra' } })
    const clubs = await screen.findByRole('region', { name: 'Clubs' })
    expect(within(clubs).getByRole('link')).toHaveAttribute('href', '/clubs/zebra')
    fireEvent.change(field, { target: { value: 'zzzz' } })
    expect(await screen.findByText('No countries or clubs found')).toBeInTheDocument()
  })

  it('says it could not load, and tries again', async () => {
    db.failing.add('world_countries_with_directory')
    open('/world')
    const retry = await screen.findByRole('button', { name: 'Try again' })
    db.failing.clear()
    fireEvent.click(retry)
    expect(await screen.findByRole('region', { name: 'All countries' })).toBeInTheDocument()
  })

  it('a failed club search is an error, not "nothing found"', async () => {
    db.failing.add('search_world_clubs')
    open('/world')
    fireEvent.change(await screen.findByRole('searchbox'), { target: { value: 'zzzz' } })
    expect(await screen.findByText('We couldn’t load this')).toBeInTheDocument()
    expect(screen.queryByText('No countries or clubs found')).toBeNull()
  })
})

describe('World: country', () => {
  it('shows national leagues, each region, then clubs in no league; an empty league does not open', async () => {
    open('/world/de')
    expect(names(await screen.findByRole('region', { name: 'National' }))).toEqual(['1. Bundesliga'])
    expect(screen.getByText('3 women’s teams, 1 men’s team')).toBeInTheDocument()
    expect(names(screen.getByRole('region', { name: 'North' }))).toEqual(['Regional league'])
    expect(names(screen.getByRole('region', { name: 'More clubs' }))).toEqual(['Loose HC'])
    expect(screen.getByText('No clubs listed yet')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Empty league/ })).toBeNull()
  })

  it('a region’s old address opens the country at that region', async () => {
    const router = open('/world/de/north')
    await screen.findByRole('region', { name: 'North' })
    expect(router.state.location.pathname + router.state.location.search).toBe('/world/de?region=north')
    await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalled())
  })

  it('without leagues the clubs are the whole screen', async () => {
    db.tables.world_leagues = []
    db.tables.world_clubs = [club(5, 'Loose HC'), club(6, 'Other HC')]
    open('/world/ar')
    db.tables.world_clubs.forEach((c) => { c.country_id = 3 })
    expect(await screen.findByRole('link', { name: 'Loose HC' })).toBeInTheDocument()
    expect(screen.queryByText('More clubs')).toBeNull()
    expect(screen.queryByText('On Hockia')).toBeNull()
  })

  it('a country by name goes to its code; one we do not have yet says so; an unknown one too', async () => {
    const router = open('/world/germany')
    await waitFor(() => expect(router.state.location.pathname).toBe('/world/de'))
    open('/world/cl')
    expect(await screen.findByText('Chile isn’t in World yet')).toBeInTheDocument()
    open('/world/nowhere')
    expect(await screen.findByText('Country not found')).toBeInTheDocument()
  })
})

describe('World: league', () => {
  it('opens on women, clubs on Hockia first, with their open opportunities', async () => {
    open('/world/de/leagues/10')
    const on = await screen.findByRole('region', { name: 'On Hockia' })
    expect(names(on)).toEqual(['Zebra HC'])
    expect(within(on).getByText('2 open opportunities')).toBeInTheDocument()
    expect(names(screen.getByRole('region', { name: 'More clubs' }))).toEqual(['Alpha HC', 'Hidden HC'])
    expect(screen.getByRole('tab', { name: 'Women' })).toHaveAttribute('aria-selected', 'true')
    expect(document.body.textContent).not.toMatch(/Unclaimed|Claimed|Active/)
    expect(screen.getByText('Germany', { selector: 'p' })).toBeInTheDocument()
    // The page is the track's usual grey: here the track is one step darker.
    expect(screen.getByRole('tablist')).toHaveClass('bg-surface-muted-pressed')
    // Ink 2 on that track is under 4.5 to 1.
    expect(screen.getByRole('tab', { name: 'Men' })).toHaveClass('text-ink-1')
  })

  it('a hidden club is a club not on Hockia: no profile link, no crest, no opportunities', async () => {
    db.tables.opportunities.push({ club_id: 'p-hidden', status: 'open' })
    open('/world/de/leagues/10')
    const row = await screen.findByRole('link', { name: 'Hidden HC' })
    expect(row).toHaveAttribute('href', `/world/clubs/${uuid(4)}`)
    expect(row.querySelector('img')).toBeNull()
  })

  it('a club behind a block shows no opportunities, even one the member applied to', async () => {
    auth.user = { id: 'me' }
    db.fenced.add('p1')
    open('/world/de/leagues/10')
    await screen.findByRole('region', { name: 'On Hockia' })
    expect(screen.queryByText(/open opportunit/)).toBeNull()
  })

  it('opens on the member’s own category, and a link’s category wins', async () => {
    auth.profile = { role: 'player', playing_category: 'adult_men' }
    open('/world/de/leagues/10')
    expect(await screen.findByRole('tab', { name: 'Men' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByText('Alpha HC')).toBeNull()
    cleanup()
    open('/world/de/leagues/10?gender=women')
    expect(await screen.findByRole('tab', { name: 'Women' })).toHaveAttribute('aria-selected', 'true')
  })

  it('a league with one category has no control and says how many teams', async () => {
    open('/world/de/leagues/11')
    expect(await screen.findByText('1 men’s team')).toBeInTheDocument()
    // A regional league says where it is, in the document title too: names repeat inside a country.
    expect(screen.getByText('North, Germany')).toBeInTheDocument()
    expect(document.title).toContain('North, Germany')
    expect(screen.queryByRole('tab')).toBeNull()
    expect(screen.queryByText('More clubs')).toBeNull()
  })
})

describe('World: club', () => {
  it('its leagues say the category, and the region when there is one', async () => {
    db.tables.world_clubs.push(club(9, 'Both HC', { women_league_id: 10, men_league_id: 11 }))
    open(`/world/clubs/${uuid(9)}`)
    expect(await screen.findByRole('link', { name: /Regional league/ })).toHaveTextContent('Men, North')
    expect(screen.getByRole('link', { name: /1\. Bundesliga/ })).toHaveTextContent(/Women$/)
  })

  it('"National" is a heading on the country page, never a place', async () => {
    db.tables.world_provinces = [{ id: 8, name: 'National', slug: 'national', country_id: 1 }]
    db.tables.world_leagues = [{ id: 13, name: 'Hockey One', country_id: 1, province_id: 8 }]
    db.tables.world_clubs = [club(9, 'Both HC', { women_league_id: 13, men_league_id: 13 })]
    open('/world/de')
    expect(await screen.findByRole('region', { name: 'National' })).toBeInTheDocument()
    cleanup()
    open('/world/de/leagues/13')
    expect(await screen.findByText('Germany', { selector: 'p' })).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('National')
    cleanup()
    open(`/world/clubs/${uuid(9)}`)
    expect((await screen.findAllByRole('link', { name: /Hockey One/ })).map((a) => a.textContent)).toEqual([expect.stringMatching(/Women$/), expect.stringMatching(/Men$/)])
    expect(document.body.textContent).not.toContain('National')
  })

  it('a club not on Hockia can be shared', async () => {
    const share = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'share', { value: share, configurable: true })
    open(`/world/clubs/${uuid(2)}`)
    // A visitor can also register it (clubRegisterFromLink.test.tsx).
    expect(await screen.findByText('Is this your club?')).toBeInTheDocument()
    expect(screen.getByTestId('world-crest-shield')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Share this club' }))
    expect(share).toHaveBeenCalledWith({ title: 'Alpha HC', url: `${window.location.origin}/world/clubs/${uuid(2)}` })
    Reflect.deleteProperty(navigator, 'share')
  })

  it('a club on Hockia keeps its public page for visitors, and opens the profile from inside the app', async () => {
    open(`/world/clubs/${uuid(1)}`)
    expect(await screen.findByRole('link', { name: 'View profile' })).toHaveAttribute('href', '/clubs/zebra')
    window.history.replaceState({ idx: 2 }, '')
    const router = open(`/world/clubs/${uuid(1)}`)
    await waitFor(() => expect(router.state.location.pathname).toBe('/clubs/zebra'))
  })

  it('a wrong address says the club was not found', async () => {
    open('/world/clubs/not-an-id')
    expect(await screen.findByText('Club not found')).toBeInTheDocument()
  })
})

describe('World: swipe back', () => {
  it('names the screen behind when opened in the app, none after a link', async () => {
    for (const path of ['/world/de', '/world/de/leagues/10']) {
      open(path)
      await screen.findByRole('heading', { level: 1 })
      window.history.replaceState({ idx: 2 }, '')
      expect(currentDetailBack()?.target()).toBe(-1)
      window.history.replaceState({ idx: 0 }, '')
      expect(currentDetailBack()?.target()).toBeNull()
      cleanup()
    }
  })
})

describe('World: addresses and categories', () => {
  it('old links go to the new screens', () => {
    expect(legacyWorldTarget('ar', 'salta', '')).toBe('/world/ar?region=salta')
    expect(legacyWorldTarget('ar', 'salta', '?league=5&gender=men')).toBe('/world/ar/leagues/5?gender=men')
    expect(legacyWorldTarget('ar', undefined, '?club=abc')).toBe('/world/clubs/abc')
    expect(legacyWorldTarget('ar', undefined, '?region=salta')).toBeNull()
  })
  it('only one clear category counts as the member’s own', () => {
    expect(memberCategory({ role: 'player', playing_category: 'girls' })).toBe('women')
    expect(memberCategory({ role: 'coach', coaching_categories: ['adult_men', 'adult_women'] })).toBeNull()
    expect(memberCategory({ role: 'club' })).toBeNull()
  })
  it('a club always opens somewhere', () => {
    expect(worldClubPath({ id: 'c', profile: { id: 'p', username: null } })).toBe('/clubs/id/p')
    expect(worldClubPath({ id: 'c', profile: null })).toBe('/world/clubs/c')
  })
})
