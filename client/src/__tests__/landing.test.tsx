import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pickRoles, roleText, startMonth, teamTag, type PublicOpportunity } from '@/lib/landingRoles'
import esCommon from '@/locales/es/common.json'
import esEnums from '@/locales/es/enums.json'
import esLanding from '@/locales/es/landing.json'

/**
 * The public home page ("Night", founder choice 2026-12-20): two doors
 * (players, clubs), both stores, a list of real opportunities, and a page that
 * holds together whatever the read returns.
 */

const h = vi.hoisted(() => ({ native: { value: false }, invoke: vi.fn(), track: vi.fn(), signup: vi.fn() }))

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => h.native.value } }))
vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke: h.invoke } } }))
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

const arm = (data: PublicOpportunity[], total = data.length) => h.invoke.mockResolvedValue({ data: { data, meta: { total } }, error: null })

const Where = () => { const l = useLocation(); return <p data-testid="where">{l.pathname}{l.search}</p> }

async function renderLanding(path = '/') {
  const { default: Landing } = await import('@/pages/Landing')
  const view = render(<MemoryRouter initialEntries={[path]}><Landing /></MemoryRouter>)
  await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
  return view
}

beforeEach(() => {
  arm([])
})
afterEach(() => {
  h.native.value = false
  delete (window as unknown as { __LANDING_ROLES__?: unknown }).__LANDING_ROLES__
  vi.clearAllMocks()
})

describe('landing copy and ways in', () => {
  it('names both audiences and gives each a door', async () => {
    arm(rows(10), 40)
    await renderLanding()
    // scripts/prerender-landing.mjs checks the built page for the first line.
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Find your next hockey club.')
    const hero = within(screen.getByTestId('hero'))
    expect(hero.getByRole('link', { name: 'See 40 opportunities' })).toHaveAttribute('href', '/opportunities')
    expect(hero.getByRole('link', { name: 'I run a club' })).toHaveAttribute('href', '#clubs')
    expect(document.getElementById('clubs')).not.toBeNull()
  })

  it('every sign-up link goes to /signup and is counted with its place', async () => {
    await renderLanding()
    for (const [name, place] of [['Join free', 'nav'], ['Create your profile', 'players'], ["Create your club's profile", 'clubs'], ['Create a profile', 'closing_cta']]) {
      const link = screen.getByRole('link', { name })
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

describe('the open opportunities', () => {
  it('each row opens its opportunity and reads in order', async () => {
    arm(rows(8))
    await renderLanding()
    const list = screen.getAllByTestId('open-role')
    expect(list).toHaveLength(6)
    expect(list[0]).toHaveAttribute('href', '/opportunities/r1')
    expect(list[0]).toHaveTextContent("Forwardat Club 1Women's, Bologna, Italy")
  })

  it('counts them and their countries, and only claims countries it has read', async () => {
    arm([row(1), row(2, { location: { city: 'Cork', country: 'Ireland' } })])
    const all = await renderLanding()
    expect(screen.getByRole('heading', { name: '2 open now, in 2 countries.' })).toBeInTheDocument()
    all.unmount()
    arm(rows(2), 240)
    await renderLanding()
    expect(screen.getByRole('heading', { name: '240 open now.' })).toBeInTheDocument()
  })

  it('holds the space while loading', async () => {
    h.invoke.mockReturnValue(new Promise(() => {}))
    await renderLanding()
    expect(screen.getByTestId('roles-loading').children).toHaveLength(6)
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

  it('starts from the list baked into the page, and keeps it when the live read fails', async () => {
    ;(window as unknown as { __LANDING_ROLES__?: unknown }).__LANDING_ROLES__ = { roles: pickRoles(rows(4)), total: 33, countries: 1 }
    h.invoke.mockResolvedValue({ data: null, error: new Error('boom') })
    await renderLanding()
    expect(screen.getAllByTestId('open-role')).toHaveLength(4)
    expect(screen.getByRole('link', { name: 'See 33 opportunities' })).toBeInTheDocument()
  })
})

describe('pickRoles', () => {
  it('one club per country first, then more clubs, never the same club twice', () => {
    const spain = row(7, { location: { city: 'Madrid', country: 'Spain' } })
    expect(pickRoles([...rows(6), spain]).map((r) => r.id)).toEqual(['r1', 'r7', 'r2', 'r3', 'r4', 'r5'])
    expect(pickRoles([row(1), row(9, { club: { name: 'CLUB 1', logo_url: null } })])).toHaveLength(1)
  })

  it('a club with several open shows the position listed least', () => {
    const list = pickRoles([row(1), row(2), row(5, { position: 'goalkeeper', club: row(2).club })])
    expect(list.map((r) => roleText(r).position)).toEqual(['Forward', 'Goalkeeper'])
  })

  it('clubs without a crest go last; a publisher without a club never shows', () => {
    const list = pickRoles([row(1, { club: { name: 'No Crest HC', logo_url: null } }), row(2, { club: { name: 'Unknown Club', logo_url: null } }), row(3)])
    expect(list.map((r) => r.clubName)).toEqual(['Club 3', 'No Crest HC'])
  })

  it('leaves out what is missing', () => {
    const [role] = pickRoles([row(1, { position: null, title: 'Assistant coach', gender: null, location: { city: ' ', country: 'Spain' } })])
    expect(roleText(role)).toEqual({ position: 'Assistant coach', detail: 'Spain', starts: null })
  })
})

it('a start date shows as a month, and not once it has passed', () => {
  const now = new Date(2026, 11, 20)
  expect(['2027-02-01', '2026-12-01', '2026-11-30', null, 'soon'].map((d) => startMonth(d, now))).toEqual(['Feb 2027', 'Dec 2026', null, null, null])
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
    expect(screen.getByRole('heading', { name: '2 abiertas, en 2 países.' })).toBeInTheDocument()
    expect(screen.getAllByTestId('open-role').map((r) => r.textContent)).toEqual([
      'Delantero/aen Club 1Damas, Bologna, Italia', 'Arquero/aen Club 2Caballeros, Cork, Irlanda',
    ])
    expect(container.querySelectorAll('img[src^="/landing/es/"]')).toHaveLength(2)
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
