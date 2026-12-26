/**
 * A club registers from its shared page: the club goes with the person through
 * the account, and "Confirm your club" takes the place of the role choice. The
 * role cannot be changed later, so nothing is saved before "Register club".
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const ID = '0a0a0a0a-1111-4222-8333-444444444444'
const PATH = `/world/clubs/${ID}?register=1`
const h = vi.hoisted(() => ({
  store: null as unknown as { getState: () => Record<string, unknown>; setState: (s: Record<string, unknown>) => void },
  row: {} as Record<string, unknown>, members: 6, rpc: vi.fn(), update: vi.fn(), updateUser: vi.fn(async () => ({})),
  fetchClub: vi.fn(), claim: { success: true } as Record<string, unknown>,
}))
vi.mock('@/lib/auth', async () => {
  const { create } = await import('zustand')
  const useAuthStore = create<Record<string, unknown>>(() => ({}))
  h.store = useAuthStore as never
  return { useAuthStore }
})
vi.mock('@/lib/supabase', () => ({
  AUTH_STORAGE_KEY: 'hockia-auth', SUPABASE_URL: 'http://localhost',
  supabase: {
    auth: { getSession: async () => ({ data: { session: {} } }), refreshSession: async () => ({ data: { session: {} }, error: null }), updateUser: h.updateUser, signOut: vi.fn() },
    rpc: (name: string, args: unknown) => { h.rpc(name, args); return Promise.resolve({ data: name === 'claim_world_club' ? h.claim : { id: 'u1' }, error: null }) },
    from: () => ({ update: (patch: unknown) => { h.update(patch); return { eq: async () => ({ error: null }) } } }),
  },
}))
vi.mock('@/lib/worldDirectory', async (load) => ({ ...(await load<object>()), fetchWorldClub: h.fetchClub, fetchClubMemberCount: async () => h.members }))
vi.mock('@/lib/clubRegistration', async (load) => ({ ...(await load<object>()), fetchLeaguesForClub: async () => [{ id: 7, name: 'División B', region: null }, { id: 8, name: 'División A', region: null }] }))
vi.mock('@/lib/trackDbEvent', () => ({ trackDbEvent: vi.fn(), consumeWallIntent: () => null }))
vi.mock('@/lib/analytics', () => ({ trackRoleSelected: vi.fn(), trackOnboardingStart: vi.fn(), trackOnboardingComplete: vi.fn(), trackSignUpStart: vi.fn(), trackLogin: vi.fn() }))
vi.mock('@/lib/attribution', () => ({ getAttributionState: () => null, getAttributionSnapshot: () => null, submitSignupAttribution: vi.fn() }))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() } }))
vi.mock('@/hooks/useCountries', () => ({ useCountries: () => ({ countries: [], loading: false, getCountryById: () => undefined }) }))
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => true }))
vi.mock('@/components/club/ClubSetupFlow', () => ({ default: () => <div>CLUB SET-UP</div> }))
vi.mock('@/components/Header', () => ({ default: () => null }))
vi.mock('@/components/auth/OAuthButtons', () => ({ OAuthButtons: ({ next }: { next: string | null }) => <div data-testid="oauth">{next}</div> }))

import { clubIdFromPath, clubRegisterPath, clubToRegister, forgetClubToRegister } from '@/lib/clubRegistrationLink'
import { POST_AUTH_NEXT_KEY, REDIRECT_INTENT_KEY } from '@/lib/redirectIntent'
import CompleteProfile from '@/pages/CompleteProfile'
import SignUp from '@/pages/SignUp'
import WorldClubPage from '@/pages/WorldClubPage'

const club = (over: object = {}) => ({
  club: { id: ID, name: 'Club Ejemplo', crest: null, womenLeagueId: 7, menLeagueId: null, countryId: 34, provinceId: null, profile: null, claimed: false, openOpportunities: 0, ...over },
  country: { code: 'ES', name: 'Spain', flag: null }, leagues: [{ id: 7, name: 'División B', category: 'women', region: null }],
})
const Where = () => { const l = useLocation(); return <output data-testid="at">{l.pathname + l.search}</output> }
const show = (at: string) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[at]}>
      <Where />
      <Routes>
        <Route path="/complete-profile" element={<CompleteProfile />} />
        <Route path="/world/clubs/:id" element={<WorldClubPage />} />
        <Route path="/signup" element={<SignUp />} />
        <Route path="*" element={null} />
      </Routes>
    </MemoryRouter>
  </QueryClientProvider>,
)
const at = () => screen.getByTestId('at').textContent
const signedIn = (profile: object | null, meta: object = {}) => h.store.setState({ user: { id: 'u1', email: 'club@example.com', user_metadata: meta }, profile, profileStatus: profile ? 'loaded' : 'missing', loading: false })
const calls = (name: string) => h.rpc.mock.calls.filter((c) => c[0] === name).map((c) => c[1])

beforeEach(() => {
  sessionStorage.clear(); localStorage.clear(); vi.clearAllMocks()
  h.members = 6; h.claim = { success: true }
  h.fetchClub.mockImplementation(async () => club())
  h.store.setState({
    user: null, profile: null, profileStatus: 'idle', loading: false, setProfile: vi.fn(),
    // What the server would answer after each write.
    fetchProfile: async () => {
      const claimed = calls('claim_world_club').length > 0 && h.claim.success === true
      h.store.setState({ profile: null, profileStatus: 'fetching' }); await Promise.resolve()
      h.store.setState({ profile: { id: 'u1', role: 'club', onboarding_completed: false, current_world_club_id: claimed ? ID : null }, profileStatus: 'loaded' })
    },
  })
})

describe('the chosen club on its way', () => {
  it('only an id of the directory is read back', () => {
    expect(clubIdFromPath(clubRegisterPath(ID))).toBe(ID)
    for (const bad of [`/world/clubs/${ID}`, `/world/clubs/x?register=1`, `//evil.example${PATH}`, `${PATH}&next=//evil.example`, `/world/clubs/${ID}/../../x?register=1`, null, 3]) expect(clubIdFromPath(bad)).toBeNull()
  })
  it('is found in this tab or on the account, and forgotten in both', () => {
    const user = { user_metadata: { [POST_AUTH_NEXT_KEY]: PATH } }
    expect(clubToRegister(user)).toBe(ID)
    // Another destination in this tab does not lose the club.
    sessionStorage.setItem(REDIRECT_INTENT_KEY, '/home')
    expect(clubToRegister(user)).toBe(ID)
    forgetClubToRegister(user)
    expect(sessionStorage.getItem(REDIRECT_INTENT_KEY)).toBe('/home')
    expect(h.updateUser).toHaveBeenCalledWith({ data: { [POST_AUTH_NEXT_KEY]: null } })
    sessionStorage.setItem(REDIRECT_INTENT_KEY, PATH)
    forgetClubToRegister(null)
    expect(sessionStorage.getItem(REDIRECT_INTENT_KEY)).toBeNull()
  })
})

describe('the club page', () => {
  it('a visitor can register it, and reads how many members it has', async () => {
    show(`/world/clubs/${ID}`)
    expect(await screen.findByText('6 members of this club are already on Hockia.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Register this club' }))
    expect(at()).toBe(`/signup?next=${encodeURIComponent(PATH)}`)
  })
  it('says no number below three', async () => {
    h.members = 2
    show(`/world/clubs/${ID}`)
    await screen.findByRole('button', { name: 'Register this club' })
    await Promise.resolve()
    expect(screen.queryByText(/already on Hockia\./)).toBeNull()
  })
  it('a club registered by an account that cannot be seen is not offered', async () => {
    h.fetchClub.mockImplementation(async () => club({ claimed: true }))
    show(`/world/clubs/${ID}`)
    expect(await screen.findByText('This club isn’t on Hockia yet')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Register|I run/ })).toBeNull()
  })
  it('a player shares it, and learns how the club gets its own account', async () => {
    signedIn({ id: 'u1', role: 'player', onboarding_completed: true })
    show(`/world/clubs/${ID}`)
    fireEvent.click(await screen.findByRole('button', { name: 'I run this club' }))
    expect(await screen.findByRole('button', { name: 'Copy link' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Register this club' })).toBeNull()
  })
  it('a club account without a club confirms here and goes to its profile; one that has a club does not', async () => {
    signedIn({ id: 'u1', role: 'club', full_name: 'Mine', onboarding_completed: true, current_world_club_id: null })
    const { unmount } = show(`/world/clubs/${ID}`)
    fireEvent.click(await screen.findByRole('button', { name: 'Register this club' }))
    fireEvent.click(await screen.findByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: 'Register club' }))
    await waitFor(() => expect(at()).toBe('/dashboard/profile'))
    // Its own name and country stay as they were.
    expect(h.update).not.toHaveBeenCalled()
    expect(calls('create_profile_for_new_user')).toEqual([])
    unmount()
    signedIn({ id: 'u1', role: 'club', onboarding_completed: true, current_world_club_id: 'other' })
    show(PATH)
    expect(await screen.findByText('This club isn’t on Hockia yet')).toBeTruthy()
    expect(screen.queryByTestId('confirm-club-screen')).toBeNull()
  })
  it('a player who logged in from the link gets the plain page, so the bottom bar stays', async () => {
    signedIn({ id: 'u1', role: 'player', onboarding_completed: true })
    show(PATH)
    await screen.findByRole('button', { name: 'I run this club' })
    await waitFor(() => expect(at()).toBe(`/world/clubs/${ID}`))
  })
  it('the address waits for the profile before it decides', async () => {
    h.store.setState({ user: { id: 'u1', user_metadata: {} }, profile: null, profileStatus: 'fetching', loading: false })
    show(PATH)
    await screen.findByText('This club isn’t on Hockia yet')
    expect(at()).toBe(PATH)
    act(() => signedIn({ id: 'u1', role: 'club', onboarding_completed: true, current_world_club_id: null }))
    expect(await screen.findByRole('heading', { name: 'Confirm your club' })).toBeTruthy()
  })
  it('a club account that finds it taken goes to look for another; "This isn’t my club" stays on the page', async () => {
    const mine = { id: 'u1', role: 'club', onboarding_completed: true, current_world_club_id: null }
    signedIn(mine)
    const { unmount } = show(PATH)
    fireEvent.click(await screen.findByRole('button', { name: 'This isn’t my club' }))
    await waitFor(() => expect(at()).toBe(`/world/clubs/${ID}`))
    unmount()
    show(PATH)
    fireEvent.click(await screen.findByRole('checkbox'))
    h.fetchClub.mockImplementation(async () => club({ claimed: true }))
    fireEvent.click(screen.getByRole('button', { name: 'Register club' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Choose another club' }))
    expect(at()).toBe('/dashboard/profile/link')
  })
  it('a visitor who went back to the page is not taken to that club later', async () => {
    sessionStorage.setItem(REDIRECT_INTENT_KEY, PATH)
    show(`/world/clubs/${ID}`)
    await screen.findByRole('button', { name: 'Register this club' })
    expect(sessionStorage.getItem(REDIRECT_INTENT_KEY)).toBeNull()
  })
})

describe('creating the account', () => {
  it('names the club, keeps it, and goes back to its page', async () => {
    show(`/signup?next=${encodeURIComponent(PATH)}`)
    expect(await screen.findByRole('heading', { name: 'Create the club’s account' })).toBeTruthy()
    expect(await screen.findByText('Club Ejemplo')).toBeTruthy()
    expect(screen.getByTestId('oauth').textContent).toBe(PATH)
    expect(screen.getByRole('link', { name: /Log in/ }).getAttribute('href')).toBe(`/signin?next=${encodeURIComponent(PATH)}`)
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(at()).toBe(`/world/clubs/${ID}`)
  })
  it('is the usual screen when the club was registered already', async () => {
    h.fetchClub.mockImplementation(async () => club({ claimed: true }))
    show(`/signup?next=${encodeURIComponent(PATH)}`)
    expect(await screen.findByRole('heading', { name: 'Join Hockia' })).toBeTruthy()
  })
})

describe('Confirm your club', () => {
  const open = async () => { signedIn(null, { [POST_AUTH_NEXT_KEY]: PATH }); show('/complete-profile'); return screen.findByRole('heading', { name: 'Club Ejemplo' }) }

  it('saves nothing until the box is ticked and "Register club" is tapped, then opens the set-up', async () => {
    await open()
    expect(screen.queryByText('Choose your role')).toBeNull()
    expect((screen.getByRole('button', { name: 'Register club' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('checkbox'))
    expect(h.rpc).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Register club' }))
    expect(await screen.findByText('CLUB SET-UP')).toBeTruthy()
    expect(calls('create_profile_for_new_user')).toEqual([expect.objectContaining({ user_role: 'club' })])
    // The league of the directory goes even when nobody touched it.
    expect(calls('claim_world_club')).toEqual([{ p_world_club_id: ID, p_profile_id: 'u1', p_men_league_id: undefined, p_women_league_id: 7 }])
    expect(h.update).toHaveBeenCalledWith({ full_name: 'Club Ejemplo', nationality_country_id: 34, nationality: 'Spain' })
    expect(h.updateUser).toHaveBeenCalledWith({ data: { [POST_AUTH_NEXT_KEY]: null } })
  })
  it('a league can be changed', async () => {
    await open()
    fireEvent.click(screen.getByRole('button', { name: /Men’s league/ }))
    fireEvent.click(await screen.findByRole('radio', { name: 'División A' }))
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: 'Register club' }))
    await waitFor(() => expect(calls('claim_world_club')[0]).toMatchObject({ p_men_league_id: 8, p_women_league_id: 7 }))
  })
  it('"This isn’t my club" goes to the role choice with nothing saved', async () => {
    await open()
    fireEvent.click(screen.getByRole('button', { name: 'This isn’t my club' }))
    expect(await screen.findByText('Choose your role')).toBeTruthy()
    expect(h.rpc).not.toHaveBeenCalled()
  })
  it('registered by someone else meanwhile: says so before the role is saved', async () => {
    await open()
    fireEvent.click(screen.getByRole('checkbox'))
    h.fetchClub.mockImplementation(async () => club({ claimed: true }))
    fireEvent.click(screen.getByRole('button', { name: 'Register club' }))
    expect(await screen.findByRole('link', { name: 'team@inhockia.com' })).toBeTruthy()
    expect(h.rpc).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Choose another club' }))
    expect(await screen.findByText('Choose your role')).toBeTruthy()
  })
  it('a refusal keeps the screen, the box and the way to try again', async () => {
    await open()
    h.claim = { success: false, error: 'something' }
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: 'Register club' }))
    expect(await screen.findByText('The club wasn’t registered. Try again.')).toBeTruthy()
    expect(screen.getByRole('checkbox').getAttribute('aria-checked')).toBe('true')
    h.claim = { success: true }
    fireEvent.click(screen.getByRole('button', { name: 'Register club' }))
    expect(await screen.findByText('CLUB SET-UP')).toBeTruthy()
    // The role was saved the first time: once is enough.
    expect(calls('create_profile_for_new_user')).toHaveLength(1)
  })
  it('a failed read says so and can be tried again; the club is not lost', async () => {
    h.fetchClub.mockRejectedValueOnce(new Error('offline'))
    signedIn(null, { [POST_AUTH_NEXT_KEY]: PATH }); show('/complete-profile')
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'Club Ejemplo' })).toBeTruthy()
  })
  it('a person who chose another role before is not stopped', async () => {
    signedIn({ id: 'u1', role: 'umpire', onboarding_completed: false }, { [POST_AUTH_NEXT_KEY]: PATH })
    show('/complete-profile')
    await Promise.resolve()
    expect(screen.queryByTestId('confirm-club-screen')).toBeNull()
  })
})
