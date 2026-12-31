/**
 * Account-first onboarding (founder rulings 2026-10-03; Figma 04 Player
 * 104:2096 / 114:434 / 101:892 / 114:537 / 114:608).
 *
 * Pins: route order account → role → set-up; role-card copy rulings; an OAuth
 * return lands on "Choose your role" with no overlay; step 2 is skippable;
 * the under-18 line promises nothing; funnel events fire at the same semantic
 * points as before and in order.
 */
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { describe, expect, it, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => {
  const events: string[] = []
  const profile: { current: Record<string, unknown> | null } = { current: null }
  const user = { id: 'u-1', email: 'new@example.com', created_at: new Date().toISOString(), user_metadata: {} }
  const updates: Record<string, unknown>[] = []
  const rpc = vi.fn(async (name: string) => {
    if (name === 'create_profile_for_new_user') return { data: { id: 'u-1' }, error: null }
    if (name === 'declare_date_of_birth') return { data: { outcome: 'confirmed' }, error: null }
    if (name === 'has_accepted_terms') return { data: false, error: null }
    if (name === 'set_open_to_play') return { data: { outcome: 'saved', availability_confirmed_at: 'now' }, error: null }
    return { data: null, error: null }
  })
  const from = vi.fn(() => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 'u-1' }, error: null }) }) }),
    update: (patch: Record<string, unknown>) => ({ eq: async () => { updates.push(patch); return { error: null } } }),
  }))
  const signedOut = { current: false }
  // The client's own session (null = the token was lost after sign-in).
  const session: { current: { access_token: string } | null } = { current: { access_token: 't' } }
  return { events, profile, user, updates, rpc, from, signedOut, session, signUp: vi.fn(), navigate: vi.fn() }
})

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: { signUp: mocks.signUp, refreshSession: async () => ({ data: { session: mocks.session.current }, error: null }), getSession: async () => ({ data: { session: mocks.session.current } }), signOut: async () => ({ error: null }) },
    rpc: mocks.rpc,
    from: mocks.from,
    storage: { from: () => ({ upload: vi.fn(), getPublicUrl: () => ({ data: { publicUrl: '' } }) }) },
  },
  SUPABASE_URL: 'http://localhost',
  AUTH_STORAGE_KEY: 'hockia-auth',
}))
vi.mock('@/lib/auth', () => {
  const state = () => ({
    user: mocks.signedOut.current ? null : mocks.user,
    profile: mocks.profile.current,
    profileStatus: mocks.profile.current ? 'loaded' : 'missing',
    loading: false,
    profileFetchedAt: 1,
    fetchProfile: vi.fn(async () => undefined),
    setProfile: vi.fn(),
    refreshProfile: vi.fn(),
  })
  const useAuthStore = Object.assign((selector?: (s: ReturnType<typeof state>) => unknown) => (selector ? selector(state()) : state()), {
    getState: state,
    subscribe: () => () => undefined,
  })
  return { useAuthStore }
})
vi.mock('@/lib/analytics', () => ({
  trackSignUpStart: (s: string) => mocks.events.push(`sign_up_start:${s}`),
  trackSignUp: (s: string) => mocks.events.push(`sign_up:${s}`),
  trackRoleSelected: (r: string) => mocks.events.push(`role_selected:${r}`),
  trackOnboardingStart: (r: string) => mocks.events.push(`onboarding_start:${r}`),
  trackOnboardingComplete: (r: string) => mocks.events.push(`onboarding_complete:${r}`),
  trackLogin: vi.fn(),
  trackLoginFailed: vi.fn(),
}))
vi.mock('@/lib/trackDbEvent', () => ({
  trackDbEvent: (event: string, _c: string, _u: string | undefined, meta?: Record<string, unknown>) =>
    mocks.events.push(`db:${event}${meta?.step ? `:${String(meta.step)}` : ''}${meta?.wizard_step ? `:${String(meta.wizard_step)}` : ''}`),
  consumeWallIntent: () => null,
}))
vi.mock('@/lib/attribution', () => ({
  getAttributionSnapshot: () => ({ src: 'test' }),
  getAttributionState: () => null,
  submitSignupAttribution: () => mocks.events.push('attribution_submitted'),
}))
vi.mock('@/lib/profile', () => ({ invalidateProfile: vi.fn(async () => undefined) }))
vi.mock('@/lib/rateLimit', () => ({
  checkSignupRateLimit: async () => ({ allowed: true }),
  checkLoginRateLimit: async () => ({ allowed: true }),
  formatRateLimitError: () => 'limited',
}))
vi.mock('@/lib/oauthSignIn', () => ({ startOAuthSignIn: vi.fn(async () => undefined) }))
vi.mock('@/hooks/useFacebookLoginEnabled', () => ({ useFacebookLoginEnabled: () => false }))
vi.mock('@/lib/inAppBrowser', () => ({
  supportsReliableOAuth: () => true,
  supportsOAuthProvider: () => true,
  facebookLoginEnabled: () => false,
  detectInAppBrowser: () => ({ isInAppBrowser: false, browserName: null }),
}))
vi.mock('@/lib/siteUrl', () => ({ getAuthRedirectUrl: () => 'http://localhost/auth/callback' }))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() } }))
vi.mock('@/lib/openToPlay', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/openToPlay')>()
  return { ...actual, setOpenToPlay: vi.fn(async () => { mocks.events.push('set_open_to_play'); return { ok: true, outcome: 'saved', confirmedAt: 'now' } }) }
})
vi.mock('@/hooks/useCountries', () => ({
  useCountries: () => ({ countries: [], loading: false, getCountryById: () => undefined }),
}))
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => true }))
vi.mock('@/hooks/usePendingStorageCleanup', () => ({
  usePendingStorageCleanup: () => ({ queue: vi.fn(), unqueue: vi.fn(), flush: vi.fn(async () => undefined) }),
}))
// Heavy pickers (Google Places, world-club search, league lookup) are not what
// these tests pin; stand-ins keep the labels so the screen reads the same.
vi.mock('@/components/LocationAutocomplete', () => ({
  default: ({ label }: { label: string }) => <label>{label}<input /></label>,
}))
vi.mock('@/components/WorldClubSearch', () => ({
  default: ({ label }: { label: string }) => <label>{label}<input /></label>,
}))
vi.mock('@/components/CountrySelect', () => ({
  // A plain number field stands in for the country picker: typing 30 picks country 30.
  default: ({ label, value, onChange }: { label: string; value: number | null; onChange: (id: number | null) => void }) => (
    <label>{label}<input value={value ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)} /></label>
  ),
}))
vi.mock('@/components/profile/mobile/PlayerLeagueField', () => ({
  PlayerLeagueField: () => <p>League</p>,
}))
vi.mock('@/components', () => ({
  Input: (p: Record<string, unknown>) => <input {...(p as object)} />,
  Button: ({ children }: { children: React.ReactNode }) => <button>{children}</button>,
  CountrySelect: () => null,
  LocationAutocomplete: () => null,
  MultiCategorySelector: () => null,
  DateOfBirthPicker: () => null,
}))
vi.mock('@/components/ClubClaimStep', () => ({ default: () => null }))
vi.mock('@sentry/react', () => ({ captureException: vi.fn(), addBreadcrumb: vi.fn(), setTag: vi.fn() }))

import SignUp from '@/pages/SignUp'
import CreateWithEmail from '@/pages/CreateWithEmail'
import CompleteProfile from '@/pages/CompleteProfile'
import PlayerSetupFlow from '@/components/onboarding/PlayerSetupFlow'
import TermsGate from '@/components/TermsGate'
import AgeGate from '@/components/AgeGate'
import { getRoleCards, roleCtaLabel, passwordProblem, passwordPolicyMessage, aboutYouProblem, offersOpenToPlay } from '@/lib/onboardingV2'

// ROLE_CARDS became getRoleCards() (copy now comes from the catalog).
const ROLE_CARDS = getRoleCards()

function LocationProbe() {
  const { pathname } = useLocation()
  return <div data-testid="path">{pathname}</div>
}

const renderAuthRoutes = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <LocationProbe />
      <Routes>
        <Route path="/signup" element={<SignUp />} />
        <Route path="/signup/email" element={<CreateWithEmail />} />
        <Route path="/signin" element={<div>LOGIN SCREEN</div>} />
        <Route path="/verify-email" element={<div>VERIFY EMAIL</div>} />
      </Routes>
    </MemoryRouter>,
  )

const years = (n: number) => {
  const d = new Date()
  d.setUTCFullYear(d.getUTCFullYear() - n)
  return d.toISOString().slice(0, 10)
}

beforeEach(() => {
  mocks.events.length = 0
  mocks.updates.length = 0
  mocks.profile.current = null
  mocks.user.user_metadata = {}
  mocks.signedOut.current = false
  mocks.signUp.mockReset()
  mocks.rpc.mockClear()
  localStorage.clear()
})

describe('route order: account first, then role, then set-up', () => {
  it('Join (rebrand page 26): "Join Hockia", Google then Apple on the web, Create with email, Log in — no role cards', () => {
    mocks.signedOut.current = true
    renderAuthRoutes('/signup')
    expect(screen.getByRole('heading', { name: 'Join Hockia' })).toBeInTheDocument()
    // The phone top bar's back chevron (icon only) precedes the actions on the web.
    const buttons = screen.getAllByRole('button').filter((b) => b.textContent)
    expect(buttons.map((b) => b.textContent)).toEqual(['Continue with Google', 'Continue with Apple', 'Create with email'])
    // Web v3 social pills (Figma 127:2261): 52 tall, full width, pill; Apple
    // on the inverse surface, Google white with the line-strong border; 17 semibold.
    const [google, apple] = buttons
    expect(apple).toHaveAttribute('data-provider', 'apple')
    expect(apple).toHaveClass('h-[52px]', 'w-full', 'rounded-full', 'bg-surface-inverse', 'text-white', 'text-[17px]', 'font-semibold')
    expect(google).toHaveAttribute('data-provider', 'google')
    expect(google).toHaveClass('h-[52px]', 'w-full', 'rounded-full', 'bg-white', 'border-line-strong', 'text-[17px]', 'font-semibold')
    expect(screen.getByText('Create your account first. You’ll choose your role next.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /log in/i })).toHaveAttribute('href', '/signin')
    // Founder ruling 2026-10-03: the Terms line sits under the OAuth path too.
    expect(screen.getByText(/by continuing, you agree/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms')
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy-policy')
    expect(screen.queryByText(/join as/i)).not.toBeInTheDocument()
  })

  it('Create with email (114:434): no role, no DOB — the account is created with attribution only, then /verify-email', async () => {
    const user = userEvent.setup()
    mocks.signedOut.current = true
    mocks.signUp.mockResolvedValue({ data: { user: { id: 'u-1' } }, error: null })
    renderAuthRoutes('/signup')
    await user.click(screen.getByRole('button', { name: 'Create with email' }))
    expect(screen.getByTestId('path')).toHaveTextContent('/signup/email')
    expect(screen.getByText('At least 8 characters, with a lowercase letter, an uppercase letter and a number')).toBeInTheDocument()
    expect(screen.getByText(/by continuing, you agree/i)).toBeInTheDocument()
    expect(screen.queryByText(/date of birth/i)).not.toBeInTheDocument()

    // Field header (472:180) + Text field (472:243): 13 semibold ink-2 label;
    // 50 tall, white with a 1 px border, radius 16 (rebrand), 16 px value, ink-3 placeholder.
    const email = screen.getByLabelText('Email')
    expect(email).toHaveClass('h-[50px]', 'w-full', 'rounded-[16px]', 'border-line', 'bg-white', 'text-[16px]', 'placeholder:text-ink-3')
    expect(screen.getByText('Email')).toHaveClass('text-[14px]', 'font-medium', 'text-ink-1')
    expect(screen.getByLabelText('Password')).toHaveClass('h-[50px]', 'bg-white', 'rounded-[16px]')
    // One Primary Large (48) per screen; Back = Ghost icon button 44.
    expect(screen.getByRole('button', { name: 'Continue' })).toHaveClass('h-[52px]', 'w-full', 'bg-hockia-primary')
    expect(screen.getByRole('button', { name: 'Back to Join' })).toHaveClass('h-[44px]', 'w-[44px]', 'rounded-full')

    await user.type(email, 'new@example.com')
    await user.type(screen.getByLabelText('Password'), 'LongEnough1')
    await user.click(screen.getByRole('button', { name: 'Continue' }))

    await waitFor(() => expect(mocks.signUp).toHaveBeenCalledTimes(1))
    const options = mocks.signUp.mock.calls[0][0].options
    expect(options.data).toEqual({ acq: { src: 'test' }, ui_language: 'en' })
    expect(options.data.role).toBeUndefined()
    expect(options.data.dob).toBeUndefined()
    expect(localStorage.getItem('pending_role')).toBeNull()
    await waitFor(() => expect(screen.getByText('VERIFY EMAIL')).toBeInTheDocument())
    expect(mocks.events).toEqual(['sign_up_start:email', 'sign_up:pending_role'])
  })

  it('password rule matches production Auth: 8+ with lowercase, uppercase and a number', () => {
    expect(passwordProblem('short')).toMatch(/8 characters/)
    expect(passwordProblem('abcdefgh')).toMatch(/uppercase letter and a number/)
    expect(passwordProblem('hockey2026')).toMatch(/uppercase/)
    expect(passwordProblem('Hockey2026')).toBeNull()
    expect(passwordPolicyMessage('Password should contain at least one character of each: abcdefghijklmnopqrstuvwxyz, ABCDEFGHIJKLMNOPQRSTUVWXYZ, 0123456789.')).toMatch(/uppercase letter and a number/)
    expect(passwordPolicyMessage('Invalid login credentials')).toBeNull()
  })
})

describe('Choose your role (101:892)', () => {
  it('a lost session after sign-in: no failing call, a clear "Sign in again" (Sentry JAVASCRIPT-REACT-DE)', async () => {
    const user = userEvent.setup()
    mocks.session.current = null
    try {
      render(<MemoryRouter initialEntries={['/complete-profile']}><CompleteProfile /></MemoryRouter>)
      await user.click(await screen.findByRole('radio', { name: /^Player/ }))
      await user.click(screen.getByRole('button', { name: 'Continue as a player' }))
      expect(await screen.findByText(/sign-in has expired/i)).toBeInTheDocument()
      expect(screen.getByTestId('sign-in-again')).toBeInTheDocument()
      expect(mocks.rpc).not.toHaveBeenCalledWith('create_profile_for_new_user', expect.anything())
    } finally {
      mocks.session.current = { access_token: 't' }
    }
  })

  it('renders after the account exists, with the ruled copy, and creates the profile from the choice', async () => {
    const user = userEvent.setup()
    render(<MemoryRouter initialEntries={['/complete-profile']}><CompleteProfile /></MemoryRouter>)
    expect(await screen.findByRole('heading', { name: 'Choose your role' })).toBeInTheDocument()
    expect(screen.getByText(/You can’t change it later without support\./)).toBeInTheDocument()

    const cards = screen.getAllByRole('radio')
    expect(cards.map((c) => within(c).getByText(/^(Player|Coach|Club|Brand|Umpire)$/).textContent)).toEqual(['Player', 'Coach', 'Club', 'Brand', 'Umpire'])
    const umpire = ROLE_CARDS.find((c) => c.role === 'umpire')!
    expect(umpire.detail.toLowerCase()).not.toMatch(/appoint/)
    expect(umpire.detail).toMatch(/officiating history/)
    expect(ROLE_CARDS.find((c) => c.role === 'club')!.detail).toBe('Recruit field hockey players with trust and context')
    expect(screen.queryByText(/ai fit/i)).not.toBeInTheDocument()
    // No counts, scores or levels on any card.
    expect(screen.queryByText(/\d/)).not.toBeInTheDocument()

    // Rebrand page 26: white option card with the role's colour dot; the
    // selected card gets the 2 px violet border.
    const DOT: Record<string, string> = { player: 'bg-role-player-ink', coach: 'bg-role-coach-ink', club: 'bg-role-club-ink', brand: 'bg-role-brand-ink', umpire: 'bg-role-umpire-ink' }
    for (const role of ['player', 'coach', 'club', 'brand', 'umpire']) {
      expect(screen.getByTestId(`role-icon-${role}`)).toHaveClass('h-3', 'w-3', 'rounded-full', DOT[role])
    }
    const playerCard = screen.getByRole('radio', { name: /^Player/ })
    expect(playerCard).toHaveClass('bg-white', 'ring-line')
    expect(playerCard).not.toHaveClass('ring-brand-primary')

    const cta = screen.getByRole('button', { name: 'Continue' })
    expect(cta).toBeDisabled()
    await user.click(playerCard)
    expect(playerCard).toHaveAttribute('aria-checked', 'true')
    expect(playerCard).toHaveClass('ring-2', 'ring-brand-primary')
    expect(screen.getByRole('button', { name: 'Continue as a player' })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: 'Continue as a player' }))

    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('create_profile_for_new_user', { user_id: 'u-1', user_email: 'new@example.com', user_role: 'player' }))
    expect(mocks.events[0]).toBe('role_selected:player')
    expect(mocks.events).toContain('db:onboarding_step:role_selected')
  })

  it('CTA pattern handles the article: an umpire', () => {
    expect(roleCtaLabel('umpire')).toBe('Continue as an umpire')
    expect(roleCtaLabel('club')).toBe('Continue as a club')
    expect(roleCtaLabel(null)).toBe('Continue')
  })

  it('OAuth return: lands on Choose your role with NO overlay (TermsGate / AgeGate render it in the clear)', async () => {
    render(
      <MemoryRouter initialEntries={['/complete-profile']}>
        <TermsGate>
          <AgeGate>
            <CompleteProfile />
          </AgeGate>
        </TermsGate>
      </MemoryRouter>,
    )
    expect(await screen.findByRole('heading', { name: 'Choose your role' })).toBeInTheDocument()
    expect(screen.queryByText(/terms of use/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(mocks.rpc).not.toHaveBeenCalledWith('has_accepted_terms', expect.anything())
  })
})

describe('Set up (114:537 / 114:608)', () => {
  const playerProfile = (dob: string) => ({
    id: 'u-1', role: 'player', onboarding_completed: false,
    full_name: 'Sam Rivers', date_of_birth: dob, position: 'midfielder', secondary_position: null, playing_category: 'adult_women',
    avatar_url: null, current_club: null, current_world_club_id: null, base_location: null, base_city: null, base_country_id: null,
    // Step 1 is saved: it has the nationality (required since fault 57).
    nationality_country_id: 30, nationality2_country_id: null,
  })

  it('step 1 gate: name, DOB, nationality, category and position are required; second position and second nationality must differ', () => {
    const base = { fullName: 'A', dateOfBirth: '2000-01-01', playingCategory: 'adult_men', position: 'forward', secondaryPosition: '', passport1: 30 as number | null, passport2: null as number | null, showSecondPassport: false }
    expect(aboutYouProblem({ ...base, fullName: '', dateOfBirth: '', playingCategory: '', position: '', passport1: null })).toMatch(/full name/)
    expect(aboutYouProblem({ ...base, dateOfBirth: '', playingCategory: '', position: '', passport1: null })).toMatch(/date of birth/)
    // Fault 57: nationality comes right after the date of birth, before category.
    expect(aboutYouProblem({ ...base, playingCategory: '', position: '', passport1: null })).toBe('Choose your nationality')
    expect(aboutYouProblem({ ...base, passport2: 30, showSecondPassport: true })).toBe('Choose two different nationalities')
    expect(aboutYouProblem({ ...base, passport2: 30, showSecondPassport: false })).toBeNull()
    expect(aboutYouProblem({ ...base, passport2: 44, showSecondPassport: true })).toBeNull()
    expect(aboutYouProblem({ ...base, secondaryPosition: 'forward' })).toMatch(/different/)
    expect(aboutYouProblem(base)).toBeNull()
  })

  it('a player who did step 1 before nationality was asked comes back to step 1, with the rest filled in', () => {
    mocks.profile.current = { ...playerProfile(years(25)), nationality_country_id: null }
    render(<MemoryRouter><PlayerSetupFlow onFinished={vi.fn()} /></MemoryRouter>)
    expect(screen.getByText('Step 1 of 2')).toBeInTheDocument()
    expect(screen.getByLabelText('Full name')).toHaveValue('Sam Rivers')
    expect(within(screen.getByRole('radiogroup', { name: 'Position' })).getByRole('radio', { name: /Midfielder/ })).toBeChecked()
    expect(screen.getByLabelText('Nationality')).toHaveValue('')
  })

  it('step 1 renders the About you fields with the photo helper and saves DOB through the existing gate', async () => {
    const user = userEvent.setup()
    mocks.profile.current = { ...playerProfile(years(25)), full_name: '', date_of_birth: null, position: null, playing_category: null, nationality_country_id: null }
    const onFinished = vi.fn()
    render(<MemoryRouter><PlayerSetupFlow onFinished={onFinished} /></MemoryRouter>)
    expect(screen.getByText('Step 1 of 2')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'About you' })).toBeInTheDocument()
    expect(screen.getByText('A real match photo gets more profile views.')).toBeInTheDocument()
    expect(screen.getByLabelText('Full name')).toBeInTheDocument()
    expect(screen.getByText('Date of birth')).toBeInTheDocument()
    // Rebrand page 26: category and positions are single-choice chip groups.
    expect(screen.getByRole('radiogroup', { name: 'Category' })).toBeInTheDocument()
    expect(screen.getByRole('radiogroup', { name: 'Position' })).toBeInTheDocument()
    expect(screen.getByRole('radiogroup', { name: 'Second position (optional)' })).toBeInTheDocument()

    // Text field (472:243) on every field: input, Select (trailing chevron)
    // and the compact day / month / year selects share the muted 50 px look.
    expect(screen.getByLabelText('Full name')).toHaveClass('h-[50px]', 'rounded-[16px]', 'border-line', 'bg-white', 'text-[16px]')
    expect(screen.getByText('Full name')).toHaveClass('text-[14px]', 'font-medium', 'text-ink-1')
    expect(within(screen.getByRole('radiogroup', { name: 'Position' })).getByRole('radio', { name: /Midfielder/ })).toHaveClass('h-11', 'rounded-full')
    expect(screen.getByLabelText('Day')).toHaveClass('h-[50px]', 'bg-white', 'appearance-none')
    const dobGroup = screen.getByRole('group', { name: /date of birth/i })
    expect(document.getElementById(dobGroup.getAttribute('aria-labelledby') ?? '')).toHaveClass('text-[14px]', 'font-medium', 'text-ink-1')

    // The Day/Month/Year picker is unchanged: years descend from a recent one
    // (was pinned on the public sign-up path before the account-first flow).
    const yearValues = Array.from((screen.getByLabelText('Year') as HTMLSelectElement).options).map((o) => Number(o.value)).filter((v) => v > 0)
    expect(yearValues.length).toBeGreaterThanOrEqual(90)
    expect(yearValues.every((v, i) => i === 0 || v < yearValues[i - 1])).toBe(true)

    await user.type(screen.getByLabelText('Full name'), 'Sam Rivers')
    await user.selectOptions(screen.getByLabelText('Day'), '1')
    await user.selectOptions(screen.getByLabelText('Month'), '1')
    await user.selectOptions(screen.getByLabelText('Year'), '2000')
    await user.click(within(screen.getByRole('radiogroup', { name: 'Category' })).getAllByRole('radio')[0])
    await user.click(within(screen.getByRole('radiogroup', { name: 'Position' })).getByRole('radio', { name: /Midfielder/ }))

    // Fault 57: nationality is asked here, after the date of birth and before the category, and is required.
    const nationality = screen.getByTestId('setup-nationality')
    expect(screen.getByRole('group', { name: /date of birth/i }).compareDocumentPosition(nationality) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(nationality.compareDocumentPosition(screen.getByRole('radiogroup', { name: 'Category' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText('The passport you have. Clubs check it for visas and permits when the opportunity is in another country.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add a second one' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByText('Choose your nationality')).toBeInTheDocument()
    expect(mocks.updates).toHaveLength(0)
    expect(screen.getByText('Step 1 of 2')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Nationality'), '30')
    await user.click(screen.getByRole('button', { name: 'Continue' }))

    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('declare_date_of_birth', { p_dob: '2000-01-01' }))
    await waitFor(() => expect(screen.getByText('Step 2 of 2')).toBeInTheDocument())
    expect(mocks.updates[0]).toMatchObject({ role: 'player', full_name: 'Sam Rivers', playing_category: 'adult_women', position: 'midfielder', secondary_position: null, nationality_country_id: 30, nationality2_country_id: null })
    expect(mocks.updates[0]).not.toHaveProperty('date_of_birth')
    expect(mocks.events).toContain('db:onboarding_step:wizard_step_completed:1')
  })

  it('step 2 (adult): Open to play switch with the ruled line; Skip finishes onboarding, saves only the Open to play ON default', async () => {
    const user = userEvent.setup()
    mocks.profile.current = playerProfile(years(25))
    const onFinished = vi.fn()
    render(<MemoryRouter><PlayerSetupFlow onFinished={onFinished} /></MemoryRouter>)
    expect(screen.getByText('Step 2 of 2')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Where you play' })).toBeInTheDocument()
    expect(screen.getByText('Current club')).toBeInTheDocument()
    expect(screen.getByText('Base location')).toBeInTheDocument()
    // Passports moved to step 1 (fault 57): step 2 keeps club, location and Open to play.
    expect(screen.queryByText('Passport')).toBeNull()
    expect(screen.queryByText('Nationality')).toBeNull()
    expect(screen.queryByRole('button', { name: /add (a )?second/i })).toBeNull()
    expect(screen.getByRole('switch', { name: 'Open to play' })).toBeChecked()
    expect(screen.getByText('Clubs can see you and message you about opportunities.')).toBeInTheDocument()
    // List item / Switch (472:186), as Confirm signing uses: muted grouped
    // card holding the SettingsRow with the green switch.
    const row = screen.getByTestId('open-to-play-row')
    expect(row).toHaveClass('rounded-card', 'bg-surface-muted')
    expect(within(row).getByRole('switch', { name: 'Open to play' })).toHaveClass('bg-brand-primary') // violet on the web (rebrand 2026-10-25)
    expect(within(row).getByText('Open to play')).toHaveClass('text-body')

    await user.click(screen.getByRole('button', { name: 'Skip' }))
    await waitFor(() => expect(onFinished).toHaveBeenCalledTimes(1))
    expect(mocks.updates).toEqual([{ onboarding_completed: true }])
    expect(mocks.events).toContain('db:onboarding_step:wizard_step_skipped:2')
    // Founder ruling 2026-10-03: Skip keeps the ON default for adults.
    expect(mocks.events).toContain('set_open_to_play')
  })

  it('under 18: Skip saves nothing about Open to play', async () => {
    const user = userEvent.setup()
    mocks.profile.current = playerProfile(years(16))
    const onFinished = vi.fn()
    render(<MemoryRouter><PlayerSetupFlow onFinished={onFinished} /></MemoryRouter>)
    await user.click(screen.getByRole('button', { name: 'Skip' }))
    await waitFor(() => expect(onFinished).toHaveBeenCalledTimes(1))
    expect(mocks.updates).toEqual([{ onboarding_completed: true }])
    expect(mocks.events).not.toContain('set_open_to_play')
  })

  it('step 2 (adult) Continue: saves the fields, confirms Open to play through set_open_to_play, finishes', async () => {
    const user = userEvent.setup()
    mocks.profile.current = playerProfile(years(25))
    const onFinished = vi.fn()
    render(<MemoryRouter><PlayerSetupFlow onFinished={onFinished} /></MemoryRouter>)
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    await waitFor(() => expect(onFinished).toHaveBeenCalledTimes(1))
    expect(mocks.updates[0]).toMatchObject({ onboarding_completed: true })
    // Step 2 no longer writes the passports: step 1 saved them.
    expect(mocks.updates[0]).not.toHaveProperty('nationality_country_id')
    expect(mocks.updates[0]).not.toHaveProperty('open_to_play')
    expect(mocks.events).toContain('set_open_to_play')
    expect(mocks.events).toContain('db:onboarding_step:wizard_step_completed:2')
  })

  it('under 18 (16–17): no switch; juniors get the waitlist only (ruling 2026-10-16)', () => {
    mocks.profile.current = playerProfile(years(16))
    render(<MemoryRouter><PlayerSetupFlow onFinished={vi.fn()} /></MemoryRouter>)
    expect(screen.queryByRole('switch')).not.toBeInTheDocument()
    const row = screen.getByTestId('open-to-play-row')
    expect(within(row).getByText(/18 and over/)).toBeInTheDocument()
    expect(row.textContent).toMatch(/juniors waitlist/i)
    expect(within(row).getByTestId('juniors-waitlist-link')).toHaveAttribute('href', '/juniors-waitlist')
    // Never implies the account carries on (no "keep it up to date", no "suggested").
    expect(row.textContent).not.toMatch(/keep it up to date|will be suggested|get suggested|can suggest/)
    expect(offersOpenToPlay(years(16))).toBe(false)
    expect(offersOpenToPlay(years(18))).toBe(true)
  })

  it('a saved date of birth is shown locked, never re-asked (immutable after save)', () => {
    mocks.profile.current = { ...playerProfile('2000-01-01'), position: null }
    render(<MemoryRouter><PlayerSetupFlow onFinished={vi.fn()} /></MemoryRouter>)
    expect(screen.getByText('Locked after registration.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Year')).not.toBeInTheDocument()
  })

  // CodeQL clear-text storage (2026-10-25): the autosaved draft never holds
  // the date of birth or passports.
  it('the autosaved draft keeps the name and leaves out DOB and passports', async () => {
    mocks.profile.current = { ...playerProfile('1994-03-07'), nationality_country_id: 30, nationality2_country_id: 44 }
    render(<MemoryRouter><PlayerSetupFlow onFinished={vi.fn()} /></MemoryRouter>)
    await waitFor(() => expect(localStorage.getItem('hockia-onboarding-v2:player:u-1')).not.toBeNull())
    const raw = localStorage.getItem('hockia-onboarding-v2:player:u-1') ?? ''
    expect(JSON.parse(raw).draft).toMatchObject({ fullName: 'Sam Rivers', position: 'midfielder' })
    expect(raw).not.toMatch(/1994-03-07|dateOfBirth|passport1|passport2|showSecondPassport/)
  })

  it('a draft saved before the change restores the name but asks for the DOB again', () => {
    mocks.profile.current = { ...playerProfile(years(25)), full_name: '', date_of_birth: null, position: null, playing_category: null, nationality_country_id: null }
    localStorage.setItem('hockia-onboarding-v2:player:u-1', JSON.stringify({
      draft: { fullName: 'Jo Park', dateOfBirth: '1994-03-07', passport1: 30 }, savedAt: new Date().toISOString(),
    }))
    render(<MemoryRouter><PlayerSetupFlow onFinished={vi.fn()} /></MemoryRouter>)
    expect(screen.getByLabelText('Full name')).toHaveValue('Jo Park')
    expect(screen.getByLabelText('Year')).toHaveValue('')
    expect(screen.getByLabelText('Day')).toHaveValue('')
  })
})

describe('funnel events keep their order through the whole flow', () => {
  it('role chosen → onboarding_start → steps → onboarding_complete (+ attribution) on CompleteProfile', async () => {
    const user = userEvent.setup()
    mocks.profile.current = {
      id: 'u-1', role: 'player', onboarding_completed: false, full_name: 'Sam Rivers', date_of_birth: years(25),
      position: 'midfielder', secondary_position: null, playing_category: 'adult_men', avatar_url: null,
      current_club: null, current_world_club_id: null, base_location: null, base_city: null, base_country_id: null,
      nationality_country_id: 30, nationality2_country_id: null,
    }
    render(<MemoryRouter initialEntries={['/complete-profile']}><CompleteProfile /></MemoryRouter>)
    await user.click(await screen.findByRole('button', { name: 'Skip' }))
    await waitFor(() => expect(mocks.events).toContain('onboarding_complete:player'))
    const order = mocks.events.filter((e) => !e.startsWith('db:onboarding_step:wizard_step_viewed'))
    expect(order.indexOf('onboarding_start:player')).toBeLessThan(order.indexOf('db:onboarding_step:wizard_step_skipped:2'))
    expect(order.indexOf('db:onboarding_step:wizard_step_skipped:2')).toBeLessThan(order.indexOf('onboarding_complete:player'))
    expect(order.indexOf('onboarding_complete:player')).toBeLessThan(order.indexOf('db:onboarding_completed'))
    expect(order.indexOf('db:onboarding_completed')).toBeLessThan(order.indexOf('attribution_submitted'))
    expect(mocks.events).toContain('db:registration_started')
  })
})
