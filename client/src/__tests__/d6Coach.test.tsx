/**
 * D6 · Coach v2 (Figma 105:2): a coach is a candidate (player rules) and,
 * when they recruit for their team, a recruiter with the Club v2 toolset.
 *
 *  - Opportunities · Roles lists coaching roles only for a candidate coach;
 *    players and recruiting coaches keep the whole list.
 *  - No coaching role open: the empty state, the alert switch, the "Be
 *    ready" rows while career / references are missing, and the last closed
 *    roles with the coach's own status in grey.
 *  - My roles only for a coach who recruits, with "Recruiting for <club>"
 *    and a Tonal "Review N applicants" on each role card (repeated per
 *    card, so never the solid Primary).
 *  - Your week: the club version for a recruiting coach, the player version
 *    otherwise.
 *  - Coach key facts mapping, gaps reading "Not given".
 *
 * No test here reads the clock: every date is passed in.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'

// ── mocks ───────────────────────────────────────────────────────────────────
const navigateSpy = vi.fn()
const toggleSpy = vi.fn()
let authState: { user: { id: string } | null; profile: Record<string, unknown> | null } = { user: null, profile: null }
let phone = true
let tables: Record<string, unknown[]> = {}
let pulseMode: 'find' | 'recruit' = 'recruit'
let myRoles: { loading: boolean; open: unknown[]; closed: unknown[]; expiryDays: number; refresh: () => void } = { loading: false, open: [], closed: [], expiryDays: 14, refresh: () => undefined }
let history: { postedThisYear: number | null; recentlyClosed: unknown[]; loading: boolean } = { postedThisYear: null, recentlyClosed: [], loading: false }

vi.mock('react-router-dom', async (orig) => {
  const actual = await orig<typeof import('react-router-dom')>()
  return { ...actual, useNavigate: () => navigateSpy }
})
vi.mock('@/lib/supabase', () => {
  const builder = (table: string) => {
    const result = () => Promise.resolve({ data: tables[table] ?? [], count: 0, error: null })
    const chain: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'in', 'order', 'limit', 'neq', 'gte', 'update']) chain[m] = () => chain
    chain.maybeSingle = () => Promise.resolve({ data: (tables[table] ?? [])[0] ?? null, error: null })
    chain.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => result().then(res, rej)
    return chain
  }
  return { supabase: { from: (t: string) => builder(t), rpc: vi.fn(() => Promise.resolve({ data: [], error: null })) } }
})
vi.mock('@/lib/auth', () => ({
  useAuthStore: Object.assign(
    (sel?: (s: unknown) => unknown) => (sel ? sel(authState) : authState),
    { getState: () => authState },
  ),
}))
vi.mock('@/lib/logger', () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() } }))
vi.mock('@/lib/monitor', () => ({ monitor: { measure: (_n: string, fn: () => unknown) => fn() } }))
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => phone }))
vi.mock('@/hooks/useCountries', () => ({ useCountries: () => ({ countries: [], loading: false }), isEuCountryCode: () => false }))
vi.mock('@/hooks/useOpportunityNotifications', () => {
  // Stable identities: the page re-fetches whenever markSeen changes.
  const stable = { count: 0, markSeen: async () => undefined, refresh: async () => undefined }
  return { useOpportunityNotifications: () => stable }
})
vi.mock('@/hooks/useScrollRestore', () => ({ useScrollRestore: () => undefined, savedScroll: () => 0 }))
vi.mock('@/hooks/useDocumentTitle', () => ({ useDocumentTitle: () => undefined }))
vi.mock('@/hooks/useClubRoles', () => ({ useClubRoles: () => myRoles }))
vi.mock('@/hooks/useCoachingRolesHistory', () => ({ useCoachingRolesHistory: () => history }))
vi.mock('@/hooks/useProfileWriter', () => ({
  useProfileWriter: () => ({
    read: (column: string, fallback: unknown) => (authState.profile?.[column] ?? fallback),
    write: vi.fn(),
    toggle: toggleSpy,
    busy: null,
  }),
}))
vi.mock('@/hooks/useCoachPulseMode', () => ({ useCoachPulseMode: () => [pulseMode, vi.fn()] }))
vi.mock('@/hooks/useScouting', () => ({
  useScoutingContext: () => ({ ctx: null, roleTitle: null }),
  useRoleShortlist: () => ({ loading: false, rows: [] }),
}))
vi.mock('@/hooks/useRecruitingContext', () => ({ useRecruitingViewKind: () => undefined }))
vi.mock('@/components/club/RoleActions', () => ({ RoleActions: () => null }))
vi.mock('@/components/Header', () => ({ default: () => null }))
vi.mock('@/components/OpportunityCard', () => ({ default: () => null }))
vi.mock('@/components/CreateOpportunityModal', () => ({ default: () => <div data-testid="create-role-modal" /> }))
vi.mock('@/components/OpportunityJsonLd', () => ({ OpportunitiesListJsonLd: () => null }))
vi.mock('@/components/opportunities/OpportunityFiltersSheet', () => ({ OpportunityFiltersSheet: () => null }))
vi.mock('@/components/ui/EntityAvatar', () => ({ EntityAvatar: () => <span data-testid="entity-avatar" /> }))
// Your week sources
vi.mock('@/hooks/useWeeklyVisibility', () => ({ useWeeklyVisibility: () => ({ loading: false, visibility: { views_7d: 0 } }) }))
vi.mock('@/hooks/useOpportunitiesForYou', () => ({ useOpportunitiesForYou: () => ({ loading: false, mode: 'matched', items: [{}, {}] }) }))
vi.mock('@/hooks/useMyApplications', () => ({ useMyApplications: () => ({ loading: false, applications: [] }) }))
vi.mock('@/hooks/useRolesHealth', () => ({ useRolesHealth: (enabled: boolean) => ({ loading: false, totals: enabled ? { pending: 3, openRoles: 1, newApplicants: 0 } : { pending: 0, openRoles: 0, newApplicants: 0 } }) }))
vi.mock('@/hooks/useScopedMatches', () => ({ useScopedMatches: () => ({ loading: false, fitCount: 0 }) }))

import OpportunitiesPage from '@/pages/OpportunitiesPage'
import { supabase } from '@/lib/supabase'
import { roleFiltersFromState } from '@/lib/opportunityFilters'
import CoachMyRoles from '@/components/opportunities/CoachMyRoles'
import { CoachRolesEmptyState } from '@/components/opportunities/CoachRolesEmptyState'
import { queryClient } from '@/lib/queryClient'
import { buildCoachKeyFacts, NOT_GIVEN } from '@/lib/keyFacts'
import {
  closedRoleDate, closedRoleMeta, closedRoleOwnStatus, coachingRolesPostedLine, isCandidateCoach,
  isRecruitingCoach, recruitingForLine, startOfYearIso,
} from '@/lib/coachRoles'
import { oldestWaitingRoleId, pipelineOf } from '@/lib/clubRecruiting'
import { useCreateStart } from '@/components/create/createStartStore'

const NOW = new Date('2026-10-04T12:00:00Z')

function role(id: string, type: 'player' | 'coach', title: string) {
  return {
    id, title, opportunity_type: type, status: 'open', club_id: 'club-1', world_club_id: null,
    created_at: '2026-09-01T10:00:00Z', gender: 'Men', position: type === 'player' ? 'forward' : null,
    location_city: 'Zagreb', location_country: 'Croatia', benefits: [], eu_passport_required: false,
    application_deadline: null, start_date: null, duration_text: null,
    club: { id: 'club-1', full_name: 'Concordia 1906', avatar_url: null, is_test_account: false, role: 'club', current_club: null },
    world_club: null,
  }
}

const coachProfile = (over: Record<string, unknown> = {}) => ({
  id: 'coach-1', role: 'coach', coach_recruits_for_team: false, notify_opportunities: true,
  career_entry_count: 0, accepted_reference_count: 0, current_club: 'Barnes HC', current_world_club_id: null, ...over,
})

function wrap(node: ReactNode, path: string | { pathname: string; search: string; state: unknown } = '/opportunities') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}>{node}</MemoryRouter></QueryClientProvider>)
}

beforeEach(() => {
  queryClient.clear()
  navigateSpy.mockReset()
  toggleSpy.mockReset()
  phone = true
  pulseMode = 'recruit'
  tables = {}
  myRoles = { loading: false, open: [], closed: [], expiryDays: 14, refresh: () => undefined }
  history = { postedThisYear: null, recentlyClosed: [], loading: false }
  authState = { user: { id: 'coach-1' }, profile: coachProfile() }
})

// ── A count opens what it counted (iPhone check of 1.3.30, fault 22) ─────────
describe('Opportunities · a counted set', () => {
  const mens = role('r-men', 'player', 'Striker wanted')
  const mixed = { ...role('r-mixed', 'player', 'Mixed side forward'), gender: 'Mixed' }
  const other = role('r-other', 'player', 'Second striker')
  const goalActions = (data: unknown) => vi.mocked(supabase.rpc).mockImplementation(((name: string) => Promise.resolve({ data: name === 'get_my_goal_actions' ? data : [], error: null })) as never)
  const tabs = () => screen.getAllByRole('tab').map((t) => t.getAttribute('aria-label') ?? t.textContent)

  beforeEach(() => {
    authState = { user: { id: 'p1' }, profile: { id: 'p1', role: 'player', gender: 'Men' } }
    tables = { opportunities: [mens, mixed, other] }
  })
  afterEach(() => { vi.mocked(supabase.rpc).mockImplementation((() => Promise.resolve({ data: [], error: null })) as never) })

  it('shows exactly the counted opportunities, the same number on the tab, and a chip that removes it', async () => {
    goalActions({ roles_abroad: 2, roles_home: 0, position: 'forward', abroad_ids: ['r-mixed', 'r-men'], home_ids: [] })
    wrap(<OpportunitiesPage />, '/opportunities?set=abroad')
    await waitFor(() => expect(screen.getAllByTestId('role-card')).toHaveLength(2))
    // The Mixed opportunity is in: the member's team is not preselected on top of a set.
    expect(screen.getByText('Mixed side forward')).toBeInTheDocument()
    expect(screen.queryByText('Second striker')).toBeNull()
    expect(tabs()).toEqual(['Open opportunities (2)', 'Applied'])
    const chip = screen.getByTestId('list-set-chip')
    expect(chip).toHaveAccessibleName('Remove filter: Abroad')
    expect(chip.textContent).toBe('Abroad')
    expect(screen.getByTestId('opportunity-quick-chips').firstElementChild).toBe(chip)

    fireEvent.click(chip)
    // Back to the usual list: the member's own team, preselected, and Mixed with it (fault 55).
    await waitFor(() => expect(screen.queryByTestId('list-set-chip')).toBeNull())
    expect(screen.getAllByTestId('role-card')).toHaveLength(3)
    expect(screen.getByText('Second striker')).toBeInTheDocument()
    expect(screen.getByText('Mixed side forward')).toBeInTheDocument()
  })

  it('an older server function (no ids): the usual list, no chip and no error', async () => {
    goalActions({ roles_abroad: 2, roles_home: 0, position: 'forward' })
    wrap(<OpportunitiesPage />, '/opportunities?set=abroad')
    await waitFor(() => expect(screen.getAllByTestId('role-card')).toHaveLength(3))
    expect(screen.queryByTestId('list-set-chip')).toBeNull()
    expect(screen.getByText('Second striker')).toBeInTheDocument()
    expect(tabs()).toEqual(['Open opportunities (3)', 'Applied'])
  })

  it('everything counted has closed since: the empty state offers to remove the chip', async () => {
    goalActions({ roles_abroad: 1, roles_home: 0, position: 'forward', abroad_ids: ['r-gone'], home_ids: [] })
    wrap(<OpportunitiesPage />, '/opportunities?set=abroad')
    const out = await screen.findByTestId('no-match-way-out')
    expect(out.textContent).toBe('Remove filter: Abroad')
    fireEvent.click(out)
    await waitFor(() => expect(screen.getAllByTestId('role-card')).toHaveLength(3))
  })

  // Fault 27: the list forgot its filters after opening an opportunity and going Back.
  it('Back restores the filters the list had: they ride on its history entry', async () => {
    const kept = { type: 'all', position: '', gender: '', package: [], eligibleOnly: false, noEuPassport: false, country: '' }
    // The member had cleared their team: all three show, and the team is not preselected again.
    wrap(<OpportunitiesPage />, { pathname: '/opportunities', search: '', state: { listFilters: kept } })
    await waitFor(() => expect(screen.getAllByTestId('role-card')).toHaveLength(3))
    expect(tabs()).toEqual(['Open opportunities (3)', 'Applied'])
  })

  it('a fresh visit, or a state that is not the list\'s, starts from the member\'s team', async () => {
    wrap(<OpportunitiesPage />, { pathname: '/opportunities', search: '', state: { listFilters: { gender: 7 } } })
    await waitFor(() => expect(screen.getAllByTestId('role-card')).toHaveLength(3))
    expect(roleFiltersFromState(null)).toBeNull()
    expect(roleFiltersFromState({ ownRoles: true })).toBeNull()
    expect(roleFiltersFromState({ listFilters: { type: 'all', position: 'forward', gender: 'Men', package: ['paid'], eligibleOnly: true } }))
      .toEqual({ type: 'all', position: 'forward', gender: 'Men', package: ['paid'], eligibleOnly: true, noEuPassport: false, country: '' })
  })

  it('desktop keeps the list it had: the set is a phone chip', async () => {
    phone = false
    goalActions({ roles_abroad: 1, roles_home: 0, position: 'forward', abroad_ids: ['r-mixed'], home_ids: [] })
    wrap(<OpportunitiesPage />, '/opportunities?set=abroad')
    await waitFor(() => expect(screen.getAllByTestId('role-card').length).toBeGreaterThan(1))
    expect(screen.queryByTestId('list-set-chip')).toBeNull()
  })
})

// ── Opportunities · Roles ───────────────────────────────────────────────────
describe('Opportunities · Roles by viewer', () => {
  const both = [role('r-player', 'player', 'Striker wanted'), role('r-coach', 'coach', 'Head Coach, Men 1st XI')]

  it('a candidate coach sees coaching opportunities only, with no match, counts or Save', async () => {
    tables = { opportunities: both }
    wrap(<OpportunitiesPage />)
    await waitFor(() => expect(screen.getAllByTestId('role-card')).toHaveLength(1))
    expect(screen.getByText('Head Coach, Men 1st XI')).toBeInTheDocument()
    expect(screen.queryByText('Striker wanted')).toBeNull()
    expect(screen.getByTestId('coach-roles-open-line').textContent).toBe('Coaching opportunities: 1 open')
    const card = screen.getByTestId('role-card')
    expect(card.textContent).not.toMatch(/fit|match|applicant|save/i)
    expect(within(card).getAllByRole('button')).toHaveLength(1)
    // Roles · Applied — and no My roles for a coach who does not recruit.
    expect(screen.getAllByRole('tab').map((t) => t.getAttribute('aria-label') ?? t.textContent)).toEqual(['Open opportunities (1)', 'Applied'])
  })

  it('a player keeps the whole list and the Open opportunities | Applied control', async () => {
    authState = { user: { id: 'p1' }, profile: { id: 'p1', role: 'player' } }
    tables = { opportunities: both }
    wrap(<OpportunitiesPage />)
    await waitFor(() => expect(screen.getAllByTestId('role-card')).toHaveLength(2))
    expect(screen.getAllByRole('tab').map((t) => t.getAttribute('aria-label') ?? t.textContent)).toEqual(['Open opportunities (2)', 'Applied'])
    expect(screen.queryByTestId('coach-roles-open-line')).toBeNull()
  })

  it('a coach who recruits keeps the whole list and gets My opportunities', async () => {
    authState = { user: { id: 'coach-1' }, profile: coachProfile({ coach_recruits_for_team: true }) }
    tables = { opportunities: both }
    wrap(<OpportunitiesPage />)
    await waitFor(() => expect(screen.getAllByTestId('role-card')).toHaveLength(2))
    expect(screen.getAllByRole('tab').map((t) => t.getAttribute('aria-label') ?? t.textContent)).toEqual(['Open opportunities (2)', 'Applied', 'Mine, my opportunities'])
    expect(screen.queryByTestId('coach-roles-open-line')).toBeNull()
  })

  it('My opportunities works on desktop too (D3, 16 Oct 2026): ?view=mine opens the coach\'s own roles, Roles keeps the list', async () => {
    phone = false
    authState = { user: { id: 'coach-1' }, profile: coachProfile({ coach_recruits_for_team: true }) }
    tables = { opportunities: both }
    const first = wrap(<OpportunitiesPage />, '/opportunities?view=mine')
    expect(await screen.findByTestId('coach-my-roles')).toBeTruthy()
    expect(screen.queryAllByTestId('role-card')).toHaveLength(0)
    first.unmount()
    wrap(<OpportunitiesPage />, '/opportunities')
    await waitFor(() => expect(screen.getAllByTestId('role-card')).toHaveLength(2))
    expect(screen.queryByTestId('coach-my-roles')).toBeNull()
  })
})

// ── Empty state ─────────────────────────────────────────────────────────────
describe('Opportunities · no coaching role open', () => {
  const closed = [
    { id: 'c1', title: 'Head Coach Wanted', clubName: 'San Vicente', country: 'Spain', closedAt: '2026-09-20T09:00:00Z' },
    { id: 'c2', title: 'Head Coach - Men 1st XI', clubName: 'Concordia 1906', country: 'Croatia', closedAt: '2025-12-02T09:00:00Z' },
  ]

  it('the page shows the empty state when only player roles are open, and the switch writes notify_opportunities', async () => {
    tables = { opportunities: [role('r-player', 'player', 'Striker wanted')] }
    history = { postedThisYear: 4, recentlyClosed: closed, loading: false }
    wrap(<OpportunitiesPage />)
    await waitFor(() => expect(screen.getByTestId('coach-roles-empty')).toBeInTheDocument())
    expect(screen.queryByTestId('role-card')).toBeNull()
    // The alert reads the existing setting, on by default: the card says so (founder 2026-12-11).
    expect(screen.getByTestId('coach-alert-on').textContent).toBe('Alert on')
    expect(screen.getByText('We will tell you about the next one')).toBeInTheDocument()
    expect(screen.getByText('You get a notification when a club posts a coaching opportunity.')).toBeInTheDocument()
    expect(screen.getByTestId('coach-roles-posted-line').textContent).toBe('4 coaching opportunities were posted on Hockia this year')
    expect(screen.getByTestId('coach-roles-open-line').textContent).toBe('Coaching opportunities: 0 open')
    const alerts = screen.getByRole('button', { name: 'Turn off alert' })
    fireEvent.click(alerts)
    expect(toggleSpy).toHaveBeenCalledWith('notify_opportunities', true)
    fireEvent.click(screen.getByTestId('coach-ready-career'))
    expect(navigateSpy).toHaveBeenCalledWith('/dashboard/profile/journey')
    fireEvent.click(screen.getByTestId('coach-ready-reference'))
    expect(navigateSpy).toHaveBeenCalledWith('/dashboard/profile/references')
  })

  const base = {
    postedThisYear: 4, recentlyClosed: closed, ownStatuses: {}, careerEntryCount: 0, acceptedReferenceCount: 0,
    alertsOn: false, onToggleAlerts: vi.fn(), onAddCareer: vi.fn(), onAskReference: vi.fn(), onOpenRole: vi.fn(), now: NOW,
  }

  it('alert off: says nothing is open and offers "Notify me"; alert on: "Alert on" and "Turn off alert"', () => {
    const onToggleAlerts = vi.fn()
    const { rerender } = render(<CoachRolesEmptyState {...base} onToggleAlerts={onToggleAlerts} />)
    expect(screen.getByText('No coaching opportunities right now')).toBeInTheDocument()
    expect(screen.getByText('Clubs post them through the year. Get a notification when the next one is posted.')).toBeInTheDocument()
    expect(screen.queryByTestId('coach-alert-on')).toBeNull()
    const notify = screen.getByRole('button', { name: 'Notify me' })
    expect(notify.className).toContain('h-[52px]')
    fireEvent.click(notify)
    expect(onToggleAlerts).toHaveBeenCalledTimes(1)
    rerender(<CoachRolesEmptyState {...base} alertsOn onToggleAlerts={onToggleAlerts} />)
    expect(screen.getByTestId('coach-alert-on').textContent).toBe('Alert on')
    expect(screen.queryByText('No coaching opportunities right now')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Turn off alert' }))
    expect(onToggleAlerts).toHaveBeenCalledTimes(2)
    // While the write is in flight the button cannot be tapped twice.
    rerender(<CoachRolesEmptyState {...base} alertsOn alertsBusy onToggleAlerts={onToggleAlerts} />)
    expect(screen.getByRole('button', { name: 'Turn off alert' })).toBeDisabled()
  })

  it('the year line hides when the count is unreadable or 0', () => {
    const { rerender } = render(<CoachRolesEmptyState {...base} postedThisYear={null} />)
    expect(screen.queryByTestId('coach-roles-posted-line')).toBeNull()
    rerender(<CoachRolesEmptyState {...base} postedThisYear={0} />)
    expect(screen.queryByTestId('coach-roles-posted-line')).toBeNull()
    rerender(<CoachRolesEmptyState {...base} postedThisYear={1} />)
    expect(screen.getByTestId('coach-roles-posted-line').textContent).toBe('1 coaching opportunity was posted on Hockia this year')
    expect(coachingRolesPostedLine(Number.NaN)).toBeNull()
  })

  it('"Be ready" rows show only while career / references are missing', () => {
    const { rerender } = render(<CoachRolesEmptyState {...base} />)
    expect(screen.getByText('Add your coaching career')).toBeInTheDocument()
    expect(screen.getByText('Ask for a reference')).toBeInTheDocument()
    rerender(<CoachRolesEmptyState {...base} careerEntryCount={2} />)
    expect(screen.queryByText('Add your coaching career')).toBeNull()
    expect(screen.getByText('Ask for a reference')).toBeInTheDocument()
    rerender(<CoachRolesEmptyState {...base} careerEntryCount={2} acceptedReferenceCount={1} />)
    expect(screen.queryByTestId('coach-be-ready')).toBeNull()
  })

  it('recently closed: title, club · country, day-first date; own status grey, never amber', () => {
    render(<CoachRolesEmptyState {...base} ownStatuses={{ c1: 'rejected', c2: 'no_response' }} />)
    const rows = screen.getAllByTestId('coach-closed-role')
    expect(rows).toHaveLength(2)
    expect(rows[0].textContent).toContain('Head Coach Wanted')
    expect(rows[0].textContent).toContain('San Vicente, Spain Closed 20 Sep')
    expect(rows[1].textContent).toContain('Concordia 1906, Croatia Closed 2 Dec 2025')
    const pills = screen.getAllByTestId('coach-closed-role-status')
    expect(pills.map((p) => p.textContent)).toEqual(['Not this time', 'No reply'])
    for (const p of pills) {
      expect(p.className).toContain('text-ink-2')
      expect(p.className).not.toMatch(/amber|fdf1e4|red|rose/)
    }
    expect(screen.queryByText('Declined')).toBeNull()
    fireEvent.click(rows[0])
    expect(base.onOpenRole).toHaveBeenCalledWith('c1')
  })

  it('no pill on a closed role the coach did not apply to; no alert state leak', () => {
    render(<CoachRolesEmptyState {...base} />)
    expect(screen.queryByTestId('coach-closed-role-status')).toBeNull()
    expect(screen.queryByTestId('coach-alert-on')).toBeNull()
    expect(screen.getByRole('button', { name: 'Notify me' })).toBeInTheDocument()
  })

  it('helpers', () => {
    expect(closedRoleOwnStatus('pending')).toBe('Opportunity closed')
    expect(closedRoleOwnStatus(undefined)).toBeNull()
    expect(closedRoleMeta({ clubName: 'San Vicente', country: null })).toBe('San Vicente')
    expect(closedRoleDate(null, NOW)).toBeNull()
    expect(startOfYearIso(NOW)).toBe('2026-01-01T00:00:00.000Z')
    expect(isCandidateCoach({ role: 'coach', coach_recruits_for_team: null })).toBe(true)
    expect(isCandidateCoach({ role: 'player' })).toBe(false)
    expect(isRecruitingCoach({ role: 'coach', coach_recruits_for_team: true })).toBe(true)
    expect(isRecruitingCoach({ role: 'club' })).toBe(false)
  })
})

// ── My roles ────────────────────────────────────────────────────────────────
describe('Opportunities · My opportunities (coach who recruits)', () => {
  const ownRole = (statuses: string[]) => ({
    ...role('own-1', 'player', 'Women’s 1s'),
    club_id: 'coach-1',
    pipeline: pipelineOf(statuses as never),
    pendingAppliedAt: statuses.filter((s) => s === 'pending').map(() => '2026-09-25T10:00:00Z'),
  })
  const props = { profile: { id: 'coach-1', current_world_club_id: null, current_club: 'Barnes HC' }, onPostRole: vi.fn(), onEditRole: vi.fn() }

  it('"Recruiting for <club>", the waiting notice, the pipeline and a Primary review action', () => {
    myRoles = { ...myRoles, open: [ownRole(['pending', 'pending', 'pending', 'rejected'])] }
    wrap(<CoachMyRoles {...props} data={myRoles as never} />)
    expect(screen.getByTestId('coach-recruiting-for').textContent).toBe('Recruiting for Barnes HC')
    expect(screen.getByTestId('club-waiting-notice').textContent).toContain('3 applicants waiting for a reply')
    const card = screen.getByTestId('club-role-card')
    expect(card.textContent).toContain('To review')
    const review = screen.getByTestId('role-review-button')
    expect(review.textContent).toBe('Review 3 applicants')
    // Opportunities v2 (Figma O5): Primary while this role owes a reply.
    expect(review.className).toContain('bg-brand-primary')
    expect(review.className).toContain('text-white')
    expect(Array.from(document.querySelectorAll('button')).filter((b) => b.className.includes('bg-hockia-primary'))).toHaveLength(0)
    const group = screen.getByTestId('club-scouting-group')
    expect(group.textContent).toContain('Find players for this opportunity')
    expect(group.textContent).toContain('Shortlist')
    // No Open / Closed control until a closed role exists.
    expect(screen.queryByRole('tablist', { name: 'Opportunity status' })).toBeNull()
    fireEvent.click(review)
    expect(navigateSpy).toHaveBeenCalledWith('/dashboard/opportunities/own-1/applicants', { state: { from: '/opportunities?view=mine' } })
  })

  it('no reply owed → no amber notice and a neutral button', () => {
    myRoles = { ...myRoles, open: [ownRole(['shortlisted'])] }
    wrap(<CoachMyRoles {...props} data={myRoles as never} />)
    expect(screen.queryByTestId('club-waiting-notice')).toBeNull()
    expect(screen.getByTestId('role-review-button').className).toContain('bg-surface-subtle')
    expect(screen.getByText('View applicants')).toBeInTheDocument()
  })

  it('the linked world club names the team; the typed club is the fallback', async () => {
    tables = { world_clubs: [{ club_name: 'Barnes Hockey Club' }] }
    myRoles = { ...myRoles, open: [ownRole([])] }
    wrap(<CoachMyRoles {...props} profile={{ id: 'coach-1', current_world_club_id: 'wc-1', current_club: 'Barnes HC' }} data={myRoles as never} />)
    await waitFor(() => expect(screen.getByTestId('coach-recruiting-for').textContent).toBe('Recruiting for Barnes Hockey Club'))
    expect(recruitingForLine(null, ' Barnes HC ')).toBe('Recruiting for Barnes HC')
    expect(recruitingForLine(null, null)).toBeNull()
  })

  it('the page opens My opportunities for a recruiting coach (segment with the open count) and hides the list', async () => {
    authState = { user: { id: 'coach-1' }, profile: coachProfile({ coach_recruits_for_team: true }) }
    tables = { opportunities: [role('r-coach', 'coach', 'Head Coach, Men 1st XI')] }
    myRoles = { ...myRoles, open: [ownRole(['pending'])] }
    wrap(<OpportunitiesPage />)
    await waitFor(() => expect(screen.getAllByTestId('role-card')).toHaveLength(1))
    // A reply is owed: the segment says so (fault 56).
    fireEvent.click(screen.getByRole('tab', { name: 'Mine, my opportunities (1), applicants waiting for a reply' }))
    await waitFor(() => expect(screen.getByTestId('coach-my-roles')).toBeInTheDocument())
    expect(screen.queryByTestId('role-card')).toBeNull()
    expect(screen.getByTestId('coach-recruiting-for').textContent).toBe('Recruiting for Barnes HC')
    expect(screen.getByText('Review 1 applicant')).toBeInTheDocument()
    // Coaches post in the three-step flow, as clubs do (no more create modal here).
    fireEvent.click(screen.getByRole('button', { name: 'Post an opportunity' }))
    // The one start sheet opens over the page (Create with Hockia AI, slice 1).
    expect(useCreateStart.getState().kind).toBe('opportunity')
    useCreateStart.getState().close()
  })

  // ── Fault 56: a recruiting coach lands on Open and sees that replies are owed ──
  it('Mine carries an amber dot while a reply is owed, none otherwise, and it goes away once the last one is answered', async () => {
    authState = { user: { id: 'coach-1' }, profile: coachProfile({ coach_recruits_for_team: true }) }
    tables = { opportunities: [role('r-coach', 'coach', 'Head Coach, Men 1st XI')] }
    myRoles = { ...myRoles, open: [ownRole(['pending', 'shortlisted'])] }
    const view = wrap(<OpportunitiesPage />)
    await waitFor(() => expect(screen.getAllByTestId('role-card')).toHaveLength(1))
    const dot = screen.getByTestId('segment-dot-mine')
    expect(dot.dataset.tone).toBe('warning')
    expect(dot.className).toContain('bg-status-warning')
    expect(dot.className).not.toContain('bg-brand-primary')
    expect(dot).toHaveAttribute('aria-hidden', 'true')
    // The coach still lands on Open.
    expect(screen.getByRole('tab', { selected: true }).textContent).toContain('Open')
    expect(screen.getByRole('tab', { name: 'Mine, my opportunities (1), applicants waiting for a reply' })).toBeInTheDocument()

    // The last one is answered: the same screen, no dot, the plain name again.
    myRoles = { ...myRoles, open: [ownRole(['rejected', 'shortlisted'])] }
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    view.rerender(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/opportunities']}><OpportunitiesPage /></MemoryRouter></QueryClientProvider>)
    await waitFor(() => expect(screen.queryByTestId('segment-dot-mine')).toBeNull())
    expect(screen.getByRole('tab', { name: 'Mine, my opportunities (1)' })).toBeInTheDocument()
  })

  it('a draft or a closed opportunity with nobody to review shows no dot', async () => {
    authState = { user: { id: 'coach-1' }, profile: coachProfile({ coach_recruits_for_team: true }) }
    tables = { opportunities: [role('r-coach', 'coach', 'Head Coach, Men 1st XI')] }
    myRoles = { ...myRoles, open: [ownRole(['shortlisted'])] }
    wrap(<OpportunitiesPage />)
    await waitFor(() => expect(screen.getAllByTestId('role-card')).toHaveLength(1))
    expect(screen.queryByTestId('segment-dot-mine')).toBeNull()
  })

  // ── Fault 56: the waiting notice always goes somewhere ──
  describe('the waiting notice', () => {
    const waiting = (id: string, dates: string[], over: Record<string, unknown> = {}) => ({
      ...role(id, 'player', `Opportunity ${id}`), club_id: 'coach-1',
      pipeline: pipelineOf(dates.map(() => 'pending') as never), pendingAppliedAt: dates, ...over,
    })
    const tap = (open: unknown[]) => {
      myRoles = { ...myRoles, open: open as never }
      wrap(<CoachMyRoles {...props} data={myRoles as never} />)
      fireEvent.click(screen.getByTestId('club-waiting-notice'))
    }
    const from = { state: { from: '/opportunities?view=mine' } }

    it('one opportunity waiting: opens its applicants', () => {
      tap([waiting('a', ['2026-09-25T10:00:00Z'])])
      expect(navigateSpy).toHaveBeenCalledWith('/dashboard/opportunities/a/applicants', from)
    })

    it('several waiting: opens the one with the oldest application, not the first in the list', () => {
      tap([waiting('newer', ['2026-10-02T10:00:00Z', '2026-10-03T10:00:00Z']), waiting('oldest', ['2026-10-05T10:00:00Z', '2026-09-20T10:00:00Z']), waiting('mid', ['2026-09-28T10:00:00Z'])])
      expect(navigateSpy).toHaveBeenCalledTimes(1)
      expect(navigateSpy).toHaveBeenCalledWith('/dashboard/opportunities/oldest/applicants', from)
    })

    it('a card with nobody waiting on top (a highlighted one) is never the target', () => {
      tap([waiting('top', []), waiting('b', ['2026-10-02T10:00:00Z']), waiting('c', ['2026-09-30T10:00:00Z'])])
      expect(navigateSpy).toHaveBeenCalledWith('/dashboard/opportunities/c/applicants', from)
    })

    it('the rule itself: dates decide, bad or missing dates are ignored, nobody waiting gives nothing', () => {
      expect(oldestWaitingRoleId([{ id: 'x', pendingAppliedAt: ['2026-10-02T10:00:00Z'] }, { id: 'y', pendingAppliedAt: [null, 'not a date', '2026-10-01T10:00:00Z'] }])).toBe('y')
      expect(oldestWaitingRoleId([{ id: 'x', pendingAppliedAt: [] }])).toBeNull()
      expect(oldestWaitingRoleId([])).toBeNull()
    })
  })

  it('a coach with opportunities and recruiting off reaches them from See all on the profile', async () => {
    myRoles = { ...myRoles, open: [ownRole(['pending'])] }
    wrap(<OpportunitiesPage />, { pathname: '/opportunities', search: '?view=mine', state: { ownRoles: true } })
    await waitFor(() => expect(screen.getByTestId('coach-my-roles')).toBeInTheDocument())
  })

  it('a candidate coach cannot reach My opportunities by URL', async () => {
    tables = { opportunities: [role('r-coach', 'coach', 'Head Coach, Men 1st XI')] }
    wrap(<OpportunitiesPage />, '/opportunities?view=mine')
    await waitFor(() => expect(screen.getAllByTestId('role-card')).toHaveLength(1))
    expect(screen.queryByTestId('coach-my-roles')).toBeNull()
  })
})

// ── Key facts ───────────────────────────────────────────────────────────────
describe('Coach key facts (D6.1)', () => {
  const byId = <T extends { id: string }>(facts: T[], id: string) => facts.find((f) => f.id === id) as T

  it('maps the six facts in the Figma order', () => {
    const facts = buildCoachKeyFacts({
      specialization: 'other', specializationCustom: 'Drag-flick coach', categories: [],
      currentRole: 'Head coach', currentClubName: 'Club Atlético Pacífico', openToCoach: true,
      availableFrom: '2027-01-04', relocationWillingness: 'relocate',
      passports: [{ name: 'Argentina', flag: '🇦🇷', isEu: false }], age: 34,
    }, { viewer: 'recruiter', today: NOW })
    expect(facts.map((f) => f.label)).toEqual(['Specialization', 'Coaches at', 'Available', 'Passport', 'Categories', 'Age'])
    expect(byId(facts, 'specialization').value).toBe('Drag-flick coach')
    expect(byId(facts, 'coaches_at')).toMatchObject({ value: 'Club Atlético Pacífico', detail: 'Head coach, current role' })
    expect(byId(facts, 'available')).toMatchObject({ value: 'From 4 Jan 2027', detail: 'Open to relocating' })
    expect(byId(facts, 'passport')).toMatchObject({ value: '🇦🇷 Argentina', detail: 'No EU passport' })
    expect(byId(facts, 'categories').value).toBe('Any category')
    expect(byId(facts, 'age').value).toBe('34')
  })

  it('two passports, one of them EU', () => {
    const facts = buildCoachKeyFacts({
      specialization: 'head_coach', categories: ['adult_women'], currentRole: null, currentClubName: null, openToCoach: false,
      availableFrom: null, passports: [{ name: 'Argentina', isEu: false }, { name: 'Italy', isEu: true }], age: 40,
    }, { viewer: 'public', today: NOW })
    expect(byId(facts, 'passport')).toMatchObject({ value: 'Argentina, Italy', detail: 'EU passport' })
  })

  it('empty facts read "Not given" and are never hidden', () => {
    const facts = buildCoachKeyFacts({
      specialization: null, categories: null, currentRole: null, currentClubName: null, openToCoach: null,
      availableFrom: null, passports: [], age: null,
    }, { viewer: 'recruiter', today: NOW })
    expect(facts).toHaveLength(6)
    expect(facts.filter((f) => f.id !== 'categories').map((f) => f.value)).toEqual([NOT_GIVEN, NOT_GIVEN, NOT_GIVEN, NOT_GIVEN, NOT_GIVEN])
    expect(byId(facts, 'categories').value).toBe('Any category')
    expect(facts.every((f) => f.action === null)).toBe(true)
  })
})
