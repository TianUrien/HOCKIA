/**
 * iPhone check of 1.3.30, fault 29: Back to an opportunity (from the club's
 * profile, the publisher's profile, Messages) landed at its top, not where the
 * member was reading. The page now keeps its place, on the phone.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ROLE_ID = '11111111-1111-4111-8111-111111111111'

const mocks = vi.hoisted(() => ({ single: vi.fn(), from: vi.fn() }))

// The page reads the opportunity's flag from the countries list (fault 58).
vi.mock('@/hooks/useCountries', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/useCountries')>()),
  useCountries: () => ({ countries: [], loading: false, getCountryById: () => undefined }),
}))
vi.mock('@/lib/supabase', () => {
  const chain = { select: () => chain, eq: () => chain, single: mocks.single, maybeSingle: () => Promise.resolve({ data: null, error: null }) }
  mocks.from.mockImplementation(() => chain)
  return { supabase: { from: mocks.from } }
})
vi.mock('@/lib/auth', () => ({
  useAuthStore: (sel?: (s: unknown) => unknown) => {
    const state = { user: null, profile: null }
    return sel ? sel(state) : state
  },
}))
vi.mock('@/components/Header', () => ({ default: () => null }))
vi.mock('@/components/ApplyToOpportunityModal', () => ({ default: () => null }))
vi.mock('@/components/SignInPromptModal', () => ({ default: () => null }))
vi.mock('@/components/OpportunityJsonLd', () => ({ default: () => null }))
vi.mock('@/components/opportunities/OwnApplicationRoad', () => ({ default: () => null }))
vi.mock('@/components/opportunities/OpportunityDetailMobile', () => ({
  OpportunityDetailMobile: ({ vacancy }: { vacancy: { title: string } }) => <h1 data-testid="role-title">{vacancy.title}</h1>,
}))
vi.mock('@/components/opportunities/OpportunityDetailDesktop', () => ({ OpportunityDetailDesktop: () => null }))
vi.mock('@/hooks/useClubCrestColors', () => ({ useClubCrestPalettes: () => new Map(), useWorldClubCrestPalettes: () => new Map() }))
vi.mock('@/hooks/useDocumentTitle', () => ({ useDocumentTitle: () => {} }))
let desktop = false
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => desktop }))
vi.mock('@/lib/trackDbEvent', () => ({ trackDbEvent: vi.fn() }))
vi.mock('@/lib/analytics', () => ({ trackVacancyView: vi.fn(() => Promise.resolve()) }))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn() } }))

import OpportunityDetailPage from '@/pages/OpportunityDetailPage'
import { __resetRoleDetailCache } from '@/lib/roleDetail'
import { __resetPrefetchRole } from '@/lib/prefetchRole'

const role = {
  id: ROLE_ID, title: 'Goalkeeper for the first team', status: 'open', club_id: 'c1', opportunity_type: 'player', gender: 'Women',
  location_city: 'Dublin', location_country: 'Ireland', description: 'x',
  club: { id: 'c1', full_name: 'Test Club', avatar_url: null, is_test_account: false, role: 'club', current_club: null, coach_current_role: null, womens_league_division: null, mens_league_division: null },
  world_club: null,
}

function renderPage() {
  // A memory router starts on a POP entry: the same as coming back to it.
  return render(
    <MemoryRouter initialEntries={[`/opportunities/${ROLE_ID}`]}>
      <Routes><Route path="/opportunities/:id" element={<OpportunityDetailPage />} /></Routes>
    </MemoryRouter>,
  )
}

const scrollTo = vi.fn()
const setScrollY = (y: number) => Object.defineProperty(window, 'scrollY', { configurable: true, value: y })
const frame = () => act(async () => { await new Promise((r) => requestAnimationFrame(() => r(null))) })

/** Read the opportunity, scroll to `y` and leave. */
async function readDownTo(y: number) {
  const first = renderPage()
  await screen.findByTestId('role-title')
  setScrollY(y)
  fireEvent.scroll(window)
  await frame()
  first.unmount()
  setScrollY(0)
}

beforeEach(() => {
  mocks.single.mockReset()
  mocks.single.mockResolvedValue({ data: role, error: null })
  __resetRoleDetailCache()
  __resetPrefetchRole()
  desktop = false
  scrollTo.mockReset()
  vi.stubGlobal('scrollTo', scrollTo)
  Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: 3000 })
  setScrollY(0)
})
afterEach(() => { vi.unstubAllGlobals(); setScrollY(0) })

describe('an opportunity keeps its place', () => {
  // First: the saved places live for the whole session, as in the app.
  it('phone: an opportunity left at its top stays at its top', async () => {
    await readDownTo(0)
    renderPage()
    await screen.findByTestId('role-title')
    await frame()
    expect(scrollTo).not.toHaveBeenCalled()
  })

  it('phone: coming back returns to where the member was reading, once the opportunity is drawn', async () => {
    await readDownTo(640)
    renderPage()
    // Not while the placeholder is up: the page is too short to hold the place.
    expect(scrollTo).not.toHaveBeenCalled()
    await screen.findByTestId('role-title')
    await waitFor(() => expect(scrollTo).toHaveBeenCalledWith({ top: 640, left: 0, behavior: 'instant' }))
  })

  it('desktop: unchanged, the page does not move the window', async () => {
    desktop = true
    const first = renderPage()
    await waitFor(() => expect(mocks.single).toHaveBeenCalled())
    await frame()
    setScrollY(640)
    fireEvent.scroll(window)
    await frame()
    first.unmount()
    setScrollY(0)
    renderPage()
    await frame()
    await frame()
    expect(scrollTo).not.toHaveBeenCalled()
  })
})
