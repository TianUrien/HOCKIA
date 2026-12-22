import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { groupRoles, teamLines, teamTag, type PublicOpportunity } from '@/lib/landingRoles'
import esCommon from '@/locales/es/common.json'
import esEnums from '@/locales/es/enums.json'
import esLanding from '@/locales/es/landing.json'

/**
 * The public home page (third version, 2026-12-22): a banner, one door per
 * role, the clubs' crests, the clubs looking right now by country, one banner
 * per role, how a player and a club reach each other, both stores, and a page
 * that holds together whatever the reads return.
 */

const h = vi.hoisted(() => ({ native: { value: false }, invoke: vi.fn(), rpc: vi.fn(), from: vi.fn(), track: vi.fn(), signup: vi.fn() }))

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => h.native.value } }))
vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke: h.invoke }, rpc: h.rpc, from: h.from } }))
vi.mock('@/lib/auth', () => ({
  useAuthStore: () => ({ user: null, profile: null, profileStatus: 'missing', loading: false }),
}))
vi.mock('@/lib/contact', () => ({ useContactModal: () => vi.fn() }))
vi.mock('@/lib/logger', () => ({ logger: { debug: vi.fn(), error: vi.fn() } }))
vi.mock('@/lib/trackDbEvent', () => ({ trackDbEvent: h.track }))
vi.mock('@/lib/analytics', () => ({ trackSignupCtaClick: h.signup, trackCtaClick: vi.fn() }))
vi.mock('@/lib/nativeUi', () => ({ setStatusBarForBackground: vi.fn() }))

const row = (n: number, over: Partial<PublicOpportunity> = {}): PublicOpportunity => ({
  id: `r${n}`, title: '', position: 'forward', gender: 'Women',
  location: { city: 'Bologna', country: 'Italy' },
  club: { name: `Club ${n}`, logo_url: `https://cdn/${n}.png` },
  ...over,
})
const rows = (n: number) => Array.from({ length: n }, (_, i) => row(i + 1))

/** Everything the page asks for besides the opportunities: how many can play, the clubs and the brands. */
const club = (n: number, over: object = {}) => ({ id: `c${n}`, full_name: `Club ${n}`, avatar_url: `https://cdn/avatars/${n}/crest_fit_${n}.png`, ...over })
const query = (answer: unknown) => {
  const q: Record<string, unknown> = { then: (ok: (a: unknown) => unknown) => Promise.resolve(answer).then(ok) }
  for (const step of ['select', 'eq', 'not', 'order', 'limit']) q[step] = vi.fn(() => q)
  return q
}
const armCommunity = (clubs: object[] = [1, 2, 3, 4, 5].map((n) => club(n)), brands: object[] = [], total = 40) => {
  const read = query({ data: clubs, error: null })
  h.from.mockReturnValue(read)
  h.rpc.mockImplementation((name: string) => Promise.resolve({ data: name === 'get_brands' ? { brands } : { total, results: [] }, error: null }))
  return read
}

const arm = (data: PublicOpportunity[], total = data.length) => h.invoke.mockResolvedValue({ data: { data, meta: { total } }, error: null })

const Where = () => { const l = useLocation(); return <p data-testid="where">{l.pathname}{l.search}</p> }

async function renderLanding(path = '/') {
  const { default: Landing } = await import('@/pages/Landing')
  const view = render(<MemoryRouter initialEntries={[path]}><Landing /></MemoryRouter>)
  await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
  return view
}

/** Everything counts as in view: the numbers are read when their section is near. */
class InView {
  tell: (entries: { isIntersecting: boolean }[]) => void
  constructor(tell: InView['tell']) { this.tell = tell }
  observe() { this.tell([{ isIntersecting: true }]) }
  disconnect() {}
}

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', InView)
  arm([])
  armCommunity()
})
afterEach(() => {
  h.native.value = false
  delete (window as unknown as { __LANDING_ROLES__?: unknown }).__LANDING_ROLES__
  vi.clearAllMocks()
})

describe('landing copy and ways in', () => {
  it('opens with the opportunities and gives each role a door', async () => {
    arm(rows(10), 40)
    await renderLanding()
    // scripts/prerender-landing.mjs checks the built page for the first line.
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Find your next hockey club.')
    const hero = within(screen.getByTestId('hero'))
    expect(hero.getByRole('link', { name: 'See 40 opportunities' })).toHaveAttribute('href', '/opportunities')
    expect(hero.getByRole('link', { name: 'Create your profile' })).toHaveAttribute('href', '/signup')
    const doors = within(screen.getByRole('navigation', { name: 'What do you do in hockey?' })).getAllByRole('link')
    expect(doors.map((d) => d.textContent)).toEqual(['I play', 'I run a club', 'I coach', 'I umpire', 'I have a brand'])
    // Each door leads to that role's banner.
    for (const d of doors) expect(document.querySelector(d.getAttribute('href')!)).not.toBeNull()
  })

  it('every sign-up link goes to /signup and is counted with its place', async () => {
    await renderLanding()
    for (const [name, place] of [['Join free', 'nav'], ['Create your profile', 'hero'], ["Create your club's profile", 'club'], ['Create your coach profile', 'coach'], ['Create a profile', 'closing_cta']]) {
      const [link] = screen.getAllByRole('link', { name })
      expect(link).toHaveAttribute('href', '/signup')
      fireEvent.click(link)
      expect(h.signup).toHaveBeenLastCalledWith(`landing_${place}`)
      expect(h.track).toHaveBeenCalledWith('cta_click', undefined, undefined, { cta: 'create_profile', location: place })
    }
    expect(screen.getByRole('link', { name: 'Log in' })).toHaveAttribute('href', '/signin')
  })

  it('has no em dash, middle dot or gendered pronoun', async () => {
    arm(rows(10))
    const { container } = await renderLanding()
    expect(container.textContent).not.toMatch(/[—–·•]/)
    expect(container.textContent).not.toMatch(/\b(his|her|him)\b/i)
  })

  it('offers both stores at the top and at the end on the web, and not inside the app', async () => {
    const web = await renderLanding()
    expect(within(screen.getByTestId('hero')).getByRole('link', { name: /App Store/i })).toBeInTheDocument()
    expect(within(screen.getByTestId('hero')).getByRole('link', { name: /Google Play/i })).toBeInTheDocument()
    expect(web.container.querySelectorAll('[data-store-badges]')).toHaveLength(2)
    web.unmount()
    vi.resetModules()
    h.native.value = true
    await renderLanding()
    expect(screen.queryByRole('link', { name: /App Store/i })).not.toBeInTheDocument()
  })
})

describe('the clubs looking right now', () => {
  it('shows one country at a time, and every position opens its opportunity', async () => {
    arm([row(1), row(2, { location: { city: 'Cork', country: 'Ireland' } }), row(3, { position: 'goalkeeper' })])
    await renderLanding()
    const clubs = within(screen.getByTestId('open-clubs'))
    expect(clubs.getAllByRole('heading').map((c) => c.textContent)).toEqual(['Club 1', 'Club 3'])
    expect(clubs.getByRole('link', { name: "Goalkeeper, Women's, Club 3" })).toHaveAttribute('href', '/opportunities/r3')
    expect(screen.getByRole('link', { name: 'See all 2 in Italy' })).toHaveAttribute('href', '/opportunities/in/italy')
    fireEvent.click(screen.getByRole('button', { name: 'Ireland 1' }))
    expect(within(screen.getByTestId('open-clubs')).getAllByRole('heading').map((c) => c.textContent)).toEqual(['Club 2'])
    expect(screen.getByRole('button', { name: 'Ireland 1' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('counts them and their countries, and only claims countries it has read', async () => {
    arm([row(1), row(2, { location: { city: 'Cork', country: 'Ireland' } })])
    const all = await renderLanding()
    expect(screen.getByRole('heading', { name: '2 open now, in 2 countries.' })).toBeInTheDocument()
    all.unmount()
    arm([row(1), row(2, { location: { city: 'Cork', country: 'Ireland' } })], 240)
    await renderLanding()
    expect(screen.getByRole('heading', { name: '240 open now.' })).toBeInTheDocument()
  })

  it('says what a club offers only when all its openings offer it', async () => {
    arm([row(1, { benefits: ['flights', 'housing', 'equipment'] }), row(2, { club: row(1).club, benefits: ['housing'], position: 'defender' })])
    await renderLanding()
    expect(screen.getByText('Offers housing')).toBeInTheDocument()
  })

  it('holds the space while loading', async () => {
    h.invoke.mockReturnValue(new Promise(() => {}))
    await renderLanding()
    expect(screen.getByTestId('roles-loading').children).toHaveLength(5)
    expect(screen.getByRole('link', { name: 'See opportunities' })).toBeInTheDocument()
  })

  it.each([
    ['a failed read', { data: null, error: new Error('boom') }],
    ['nothing open', { data: { data: [], meta: { total: 0 } }, error: null }],
  ])('%s leaves the section out', async (_, answer) => {
    h.invoke.mockResolvedValue(answer)
    await renderLanding()
    expect(screen.queryByTestId('roles-loading')).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /open now/i })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'See opportunities' })).toBeInTheDocument()
  })

  it('starts from what is baked into the page, and keeps it when the live reads fail', async () => {
    ;(window as unknown as { __LANDING_ROLES__?: unknown }).__LANDING_ROLES__ = {
      countries: groupRoles(rows(4)), total: 33, clubs: 4, complete: false,
      players: 7,
      community: { clubs: [1, 2, 3, 4].map((n) => ({ id: `c${n}`, name: `Club ${n}`, crestUrl: 'https://cdn/x.png' })), clubTotal: 9, brands: [] },
    }
    h.invoke.mockResolvedValue({ data: null, error: new Error('boom') })
    h.rpc.mockResolvedValue({ data: null, error: new Error('boom') })
    h.from.mockReturnValue(query({ data: null, error: new Error('boom') }))
    await renderLanding()
    expect(screen.getAllByTestId('open-role')).toHaveLength(4)
    expect(screen.getByRole('link', { name: 'See 33 opportunities' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '7 players are open to play.' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '9 clubs on Hockia' })).toBeInTheDocument()
  })
})

describe('groupRoles', () => {
  it('a club once per city, its state left out, countries with most openings first', () => {
    const list = groupRoles([
      row(1, { location: { city: 'Cork', country: 'Ireland' } }),
      row(2, { location: { city: 'Melbourne VIC', country: 'Australia' } }),
      row(3, { location: { city: 'Melbourne', country: 'Australia' }, club: { name: 'CLUB 2', logo_url: null } }),
    ])
    expect(list.map((c) => [c.name, c.total, c.clubs.map((club) => [club.name, club.city, club.roles.length])])).toEqual([
      ['Australia', 2, [['Club 2', 'Melbourne', 2]]], ['Ireland', 1, [['Club 1', 'Cork', 1]]],
    ])
  })

  it('an opening with no club is listed without a name, a crest or a place in the club count', async () => {
    arm([row(1), row(2, { position: 'head_coach', club: { name: 'Unknown Club', logo_url: 'https://cdn/photo.png' }, location: { city: 'Seoul', country: 'South Korea' } })])
    await renderLanding()
    fireEvent.click(screen.getByRole('button', { name: 'South Korea 1' }))
    const card = screen.getByTestId('open-clubs')
    expect(card).toHaveTextContent('A team in Seoul')
    expect(card).not.toHaveTextContent('Unknown Club')
    expect(card.querySelector('img')).toBeNull()
  })

  it('a team shows each position once, its newest opening first', () => {
    const [italy] = groupRoles([row(1), row(2, { club: row(1).club }), row(3, { club: row(1).club, position: null, title: 'Assistant coach', gender: null })])
    expect(teamLines(italy.clubs[0].roles)).toEqual([
      { team: "Women's", roles: [{ id: 'r1', label: 'Forward' }] },
      { team: null, roles: [{ id: 'r3', label: 'Assistant coach' }] },
    ])
  })
})

describe('the community', () => {
  const crests = () => within(screen.getByTestId('club-strip')).getAllByRole('link').map((l) => [l.getAttribute('aria-label'), l.getAttribute('href')])

  it('shows the crests of the clubs, each one leading to its page, and reads organisations only', async () => {
    const read = armCommunity()
    await renderLanding()
    expect(screen.getByRole('heading', { name: '5 clubs on Hockia' })).toBeInTheDocument()
    expect(crests()).toEqual([1, 2, 3, 4, 5].map((n) => [`Club ${n}`, `/clubs/id/c${n}`]))
    expect(read.select).toHaveBeenCalledWith('id, full_name, avatar_url')
    expect((read.eq as ReturnType<typeof vi.fn>).mock.calls).toEqual([['role', 'club'], ['onboarding_completed', true], ['is_test_account', false]])
    expect(read.not).toHaveBeenCalledWith('full_name', 'ilike', 'hockia%')
  })

  it('counts a club without a crest and does not draw it; a photo of people is not a crest', async () => {
    armCommunity([...[1, 2, 3, 4].map((n) => club(n)), club(6, { avatar_url: null }), club(7, { avatar_url: 'https://cdn/avatars/7/avatar_1787552406048.jpg' })])
    arm([row(1, { club: { name: 'Photo HC', logo_url: 'https://cdn/avatars/7/avatar_1787552406048.jpg' } })])
    await renderLanding()
    expect(screen.getByRole('heading', { name: '6 clubs on Hockia' })).toBeInTheDocument()
    expect(crests()).toHaveLength(4)
    expect(screen.getByTestId('open-clubs')).toHaveTextContent('Photo HC')
    expect(document.querySelector('img[src*="1787552406048"]')).toBeNull()
  })

  it('leaves the strip out until there are enough crests, or when the read fails', async () => {
    armCommunity([club(1), club(2)])
    const few = await renderLanding()
    expect(screen.queryByTestId('club-strip')).not.toBeInTheDocument()
    few.unmount()
    h.from.mockReturnValue(query({ data: null, error: new Error('boom') }))
    await renderLanding()
    expect(screen.queryByTestId('club-strip')).not.toBeInTheDocument()
  })

  it('counts the players open to play and reads no person', async () => {
    await renderLanding()
    expect(screen.getByRole('heading', { name: '40 players are open to play.' })).toBeInTheDocument()
    expect(h.rpc).toHaveBeenCalledWith('discover_profiles', { p_roles: ['player'], p_availability: 'open_to_play', p_limit: 0 })
  })

  it('stands without the number when the read fails', async () => {
    h.rpc.mockResolvedValue({ data: null, error: new Error('boom') })
    await renderLanding()
    expect(screen.getByRole('heading', { name: 'Players are open to play.' })).toBeInTheDocument()
  })

  it('shows brand logos once there are a few, never Hockia\'s own', async () => {
    const brand = (n: number, name = `Brand ${n}`) => ({ id: `b${n}`, name, logo_url: `https://cdn/logo-${n}.png` })
    armCommunity(undefined, [brand(1), brand(2), brand(3), brand(4), brand(5, 'HOCKIA')])
    await renderLanding()
    expect(document.getElementById('brands')!.querySelectorAll('img[src*="logo-"]')).toHaveLength(4)
  })
})

describe('the five roles, and how they reach each other', () => {
  it('shows the three steps in order and says what is a sample', async () => {
    await renderLanding()
    expect(within(screen.getByTestId('touch-steps')).getAllByRole('heading').map((s) => s.textContent)).toEqual(['Apply with your profile.', 'The club reads it.', 'Then you talk.'])
    expect(screen.getByText(/Hockia HC, the application and the messages are a sample/)).toBeInTheDocument()
  })

  it('has one banner per role, in order', async () => {
    await renderLanding()
    expect(within(screen.getByTestId('role-banners')).getAllByRole('heading').map((r) => r.textContent)).toEqual([
      'Show clubs who you are.', '40 players are open to play.', 'Find a team, or build yours.', 'Your matches, on record.', 'Reach people who play.',
    ])
  })
})

it('team names are possessive', () => {
  expect(['Women', 'Men', 'Girls', 'Boys', 'Mixed', null].map(teamTag)).toEqual(["Women's", "Men's", "Girls'", "Boys'", 'Mixed', null])
})

describe('in Spanish', () => {
  // The page reads "native or web" once, at import: start from the web.
  beforeEach(() => { vi.resetModules() })
  afterEach(async () => {
    vi.unstubAllGlobals()
    localStorage.clear()
    await (await import('@/i18n')).setLanguage('en')
  })
  const spanish = async () => {
    const catalogs: Record<string, unknown> = { common: esCommon, enums: esEnums, landing: esLanding }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const ns = Object.keys(catalogs).find((n) => String(url).includes(`/${n}`))
      return new Response(JSON.stringify(ns ? catalogs[ns] : {}), { status: 200 })
    }))
    await (await import('@/i18n')).setLanguage('es')
  }

  it('reads in Spanish from the headline to the list, with its own app screens', async () => {
    await spanish()
    arm([row(1), row(2, { position: 'goalkeeper', gender: 'Men', location: { city: 'Cork', country: 'Ireland' } })])
    const { container } = await renderLanding('/es')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Encuentra tu próximo club de hockey.')
    expect(screen.getByRole('heading', { name: '2 abiertas ahora, en 2 países.' })).toBeInTheDocument()
    expect(screen.getByTestId('open-role')).toHaveAccessibleName('Delantero/a, Damas, Club 1')
    fireEvent.click(screen.getByRole('button', { name: 'Irlanda 1' }))
    expect(screen.getByTestId('open-role')).toHaveAccessibleName('Arquero/a, Caballeros, Club 2')
    expect(screen.getByRole('heading', { name: '40 personas listas para jugar.' })).toBeInTheDocument()
    const screens = [...container.querySelectorAll('img')].map((i) => i.getAttribute('src') ?? '').filter((src) => !src.includes('/role-') && /\/landing\/.*(club|player|coach|umpire|brand|profile)/.test(src))
    expect(screens.length).toBeGreaterThan(7)
    expect(screens.every((src) => src.startsWith('/landing/es/'))).toBe(true)
    expect(container.textContent).not.toMatch(/[—–·•]/)
    expect(screen.getByRole('link', { name: 'Inicio de Hockia' })).toHaveAttribute('href', '/es')
    expect(screen.getByRole('link', { name: 'Para clubes' })).toHaveAttribute('href', '/es#clubs')
  })

  it('a Spanish reader who follows a link to "/" lands on the Spanish address', async () => {
    await spanish()
    const { default: Landing } = await import('@/pages/Landing')
    render(<MemoryRouter initialEntries={['/?utm=x']}><Routes><Route path="/" element={<Landing />} /><Route path="/es" element={<Where />} /></Routes></MemoryRouter>)
    expect(screen.getByTestId('where')).toHaveTextContent('/es?utm=x')
  })
})

it('each language is a link to its own address, and choosing one is remembered', async () => {
  await renderLanding()
  const [top] = screen.getAllByRole('link', { name: /Español/ })
  expect(top).toHaveAttribute('href', '/es')
  expect(top).toHaveAttribute('hreflang', 'es')
  top.addEventListener('click', (e) => e.preventDefault())
  fireEvent.click(top)
  expect(localStorage.getItem('hockia.uiLanguage')).toBe('es')
  localStorage.clear()
  expect(screen.getByRole('link', { name: 'English' })).toHaveAttribute('aria-current', 'true')
})
