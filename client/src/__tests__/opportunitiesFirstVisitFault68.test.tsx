/**
 * Fault 68: the first visit to Opportunities drew "For you", then drew it
 * again about 0.2 s later when the member's applications answered (applied
 * opportunities go last, fault 55).
 *
 *  - The list waits for the feed AND the applications, and is drawn once.
 *  - At most 800 ms: with the applications still out, the list shows then.
 *  - A late answer marks its card and updates the Applied count; no card moves.
 *  - A failed read, a guest and a club do not wait.
 *  - Part 2: the "New opportunity available" box is for one that arrives
 *    while a list is on screen. Never while the list loads, nor for what
 *    this visit's own read already holds.
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// ── mocks ───────────────────────────────────────────────────────────────────
const navigateSpy = vi.fn()
const toggleSpy = vi.fn()
let authState: { user: { id: string } | null; profile: Record<string, unknown> | null } = { user: null, profile: null }
let phone = true
let tables: Record<string, unknown[]> = {}
let gates: Record<string, Promise<void> | undefined> = {}
let fails: Record<string, boolean> = {}
let reads: Record<string, number> = {}
const pulseMode: 'find' | 'recruit' = 'recruit'
const myRoles: { loading: boolean; open: unknown[]; closed: unknown[]; expiryDays: number; refresh: () => void } = { loading: false, open: [], closed: [], expiryDays: 14, refresh: () => undefined }
const history: { postedThisYear: number | null; recentlyClosed: unknown[]; loading: boolean } = { postedThisYear: null, recentlyClosed: [], loading: false }

vi.mock('react-router-dom', async (orig) => {
  const actual = await orig<typeof import('react-router-dom')>()
  return { ...actual, useNavigate: () => navigateSpy }
})
vi.mock('@/lib/supabase', () => {
  const builder = (table: string) => {
    // `gates[table]` holds that table's answer back; `fails[table]` makes it an error.
    const result = async () => {
      reads[table] = (reads[table] ?? 0) + 1
      if (gates[table]) await gates[table]
      return fails[table] ? { data: null, count: 0, error: { message: 'boom' } } : { data: tables[table] ?? [], count: 0, error: null }
    }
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
// The count of opportunities published since the member's last visit. The
// functions keep one identity: the page reads again whenever markSeen changes.
const notif = vi.hoisted(() => {
  const n = {
    count: 0,
    listen: () => undefined as void,
    seenGate: undefined as Promise<void> | undefined,
    set(count: number) { n.count = count; n.listen() },
    markSeen: async () => { if (n.seenGate) await n.seenGate; n.set(0) },
    refresh: async () => undefined,
  }
  return n
})
vi.mock('@/hooks/useOpportunityNotifications', async () => {
  const { useEffect, useState } = await import('react')
  return {
    useOpportunityNotifications: () => {
      const [, force] = useState(0)
      useEffect(() => { notif.listen = () => force((x) => x + 1); return () => { notif.listen = () => undefined } }, [])
      return { count: notif.count, markSeen: notif.markSeen, refresh: notif.refresh }
    },
  }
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
import { queryClient } from '@/lib/queryClient'

function role(id: string, title: string, created: string) {
  return {
    id, title, opportunity_type: 'player', status: 'open', club_id: 'club-1', world_club_id: null,
    created_at: created, gender: 'Men', position: 'forward',
    location_city: 'Zagreb', location_country: 'Croatia', benefits: [], eu_passport_required: false,
    application_deadline: null, start_date: null, duration_text: null,
    club: { id: 'club-1', full_name: 'Concordia 1906', avatar_url: null, is_test_account: false, role: 'club', current_club: null },
    world_club: null,
  }
}
// Newest first: Alpha, Bravo, Charlie. The member applied to Alpha.
const ROLES = [role('r-a', 'Alpha striker', '2026-09-03T10:00:00Z'), role('r-b', 'Bravo striker', '2026-09-02T10:00:00Z'), role('r-c', 'Charlie striker', '2026-09-01T10:00:00Z')]
const APPLIED = [{ opportunity_id: 'r-a', status: 'pending', applied_at: '2026-09-04T10:00:00Z', opportunities: { status: 'open' } }]
const player = { id: 'p1', role: 'player', gender: 'Men', position: 'forward' }

function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/opportunities']}><OpportunitiesPage /></MemoryRouter></QueryClientProvider>)
}
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const cards = () => screen.queryAllByTestId('role-card')
/** The titles in the order they are on screen. */
const order = () => {
  const text = document.body.textContent ?? ''
  return ['Alpha', 'Bravo', 'Charlie'].filter((t) => text.includes(`${t} striker`)).sort((x, y) => text.indexOf(`${x} striker`) - text.indexOf(`${y} striker`))
}
const appliedCards = () => cards().filter((c) => /applied/i.test(c.querySelector('button')?.getAttribute('aria-label') ?? c.getAttribute('aria-label') ?? ''))
const appliedTab = () => screen.getAllByRole('tab').map((t) => t.getAttribute('aria-label') ?? t.textContent).find((l) => /applied/i.test(l ?? ''))
function gate(table: string) {
  let release = () => undefined as void
  gates[table] = new Promise<void>((res) => { release = res })
  return () => release()
}

beforeEach(() => {
  vi.useFakeTimers()
  queryClient.clear()
  phone = true
  gates = {}
  fails = {}
  reads = {}
  notif.count = 0
  notif.seenGate = undefined
  tables = { opportunities: ROLES, opportunity_applications: APPLIED }
  authState = { user: { id: 'p1' }, profile: player }
})
afterEach(() => { vi.useRealTimers() })

describe('Opportunities, first visit (fault 68)', () => {
  it('both answer: the list is drawn once, the applied opportunity already last', async () => {
    const releaseApps = gate('opportunity_applications')
    open()
    // The feed has answered, the applications have not: still the placeholder.
    await pass(200)
    expect(cards()).toHaveLength(0)
    expect(screen.getByTestId('opportunities-loading')).toBeInTheDocument()
    releaseApps()
    await pass(0)
    expect(order()).toEqual(['Bravo', 'Charlie', 'Alpha'])
    expect(appliedCards()).toHaveLength(1)
    await pass(2000)
    expect(order()).toEqual(['Bravo', 'Charlie', 'Alpha'])
  })

  it('applications held: the list shows at 800 ms, not at 799, and a late answer moves no card', async () => {
    const releaseApps = gate('opportunity_applications')
    open()
    await pass(799)
    expect(cards()).toHaveLength(0)
    await pass(1)
    expect(order()).toEqual(['Alpha', 'Bravo', 'Charlie'])
    expect(appliedCards()).toHaveLength(0)
    const before = appliedTab()

    releaseApps()
    await pass(0)
    // Same places; the mark is on its card and the Applied count has changed.
    expect(order()).toEqual(['Alpha', 'Bravo', 'Charlie'])
    expect(appliedCards()).toHaveLength(1)
    expect(appliedTab()).not.toBe(before)
    expect(appliedTab()).toMatch(/1/)
  })

  it('the applications read fails: the list shows without the wait', async () => {
    fails = { opportunity_applications: true }
    open()
    await pass(50)
    expect(order()).toEqual(['Alpha', 'Bravo', 'Charlie'])
    expect(appliedCards()).toHaveLength(0)
  })

  it('a guest does not wait', async () => {
    authState = { user: null, profile: null }
    gate('opportunity_applications')
    open()
    await pass(50)
    expect(cards()).toHaveLength(3)
  })

  it('a club does not wait', async () => {
    authState = { user: { id: 'club-9' }, profile: { id: 'club-9', role: 'club' } }
    gate('opportunity_applications')
    open()
    await pass(50)
    expect(screen.queryByTestId('opportunities-loading')).toBeNull()
  })
})

describe('Opportunities, the "New opportunity available" box (fault 68, part 2)', () => {
  const box = () => screen.queryByText('New opportunity available')

  it('a new opportunity since the last visit, while the list loads: no box, before or after', async () => {
    notif.count = 1
    let seen = () => undefined as void
    notif.seenGate = new Promise<void>((res) => { seen = res })
    const releaseApps = gate('opportunity_applications')
    open()
    await pass(300)
    expect(screen.getByTestId('opportunities-loading')).toBeInTheDocument()
    expect(box()).toBeNull()
    // The list is on screen and the count is not cleared yet: this visit's read holds that opportunity.
    releaseApps()
    await pass(0)
    expect(cards()).toHaveLength(3)
    expect(box()).toBeNull()
    seen()
    await pass(0)
    expect(box()).toBeNull()
  })

  it('the list is on screen and a new one arrives: the box, and "View latest" reads the list again', async () => {
    open()
    await pass(50)
    expect(cards()).toHaveLength(3)
    expect(box()).toBeNull()

    act(() => notif.set(1))
    expect(box()).toBeInTheDocument()
    const before = reads.opportunities
    fireEvent.click(screen.getByRole('button', { name: 'View latest' }))
    await pass(50)
    expect(reads.opportunities).toBeGreaterThan(before)
    expect(box()).toBeNull()
  })

  it('a later visit with a new one: the kept list at once, no box, and the list refreshes behind', async () => {
    const first = open()
    await pass(50)
    expect(cards()).toHaveLength(3)
    first.unmount()
    await pass(6000)

    notif.count = 1
    let seen = () => undefined as void
    notif.seenGate = new Promise<void>((res) => { seen = res })
    const before = reads.opportunities
    open()
    expect(cards()).toHaveLength(3)
    expect(box()).toBeNull()
    await pass(50)
    expect(box()).toBeNull()
    expect(reads.opportunities).toBeGreaterThan(before)
    seen()
    await pass(0)
    expect(box()).toBeNull()
  })
})
