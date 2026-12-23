import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { BrowserRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { currentEdgeDrag } from '@/lib/edgeBack'

// The phone menu's rows for coaches and umpires opened old dashboards, or
// nothing (role walk 2026-12-16). Each must open a screen with one title and a
// Back that returns to where the member was.
const h = vi.hoisted(() => ({ profile: { id: 'u1', role: 'umpire', full_name: 'Sam Lee', coach_recruits_for_team: true } as Record<string, unknown>, appointments: [] as unknown[] }))

vi.mock('@/lib/spring', async (orig) => ({ ...(await orig<typeof import('@/lib/spring')>()), prefersReducedMotion: () => true }))
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => true }))
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/auth', () => {
  const state = () => ({ user: { id: 'u1' }, profile: h.profile, refreshProfile: vi.fn() })
  return { useAuthStore: Object.assign((sel?: (s: unknown) => unknown) => (sel ? sel(state()) : state()), { getState: state }) }
})
vi.mock('@/components', () => new Proxy({}, { has: () => true, get: (_t, k) => (k === 'then' ? undefined : k === '__esModule' ? true : k === 'EditProfileModal' ? EditStub : k === 'CategoryConfirmationBanner' ? BannerStub : () => null) }))
function BannerStub({ onConfirm }: { onConfirm: () => void }) { return <button onClick={onConfirm}>confirm category</button> }
function EditStub({ isOpen, initialField }: { isOpen: boolean; initialField?: string }) { return isOpen ? <p>edit at {initialField ?? 'top'}</p> : null }
vi.mock('@/components/Header', () => ({ default: () => null }))
vi.mock('@/components/home/PulseSection', () => ({ PulseSection: () => null }))
vi.mock('@/components/MediaTab', () => ({ default: () => null }))
vi.mock('@/components/JourneyTab', () => ({ default: () => null }))
vi.mock('@/components/OpportunitiesTab', () => ({ default: () => null }))
vi.mock('@/components/CommentsTab', () => ({ default: () => <p>comments list</p> }))
vi.mock('@/components/ProfilePostsTab', () => ({ default: () => <p>posts list</p> }))
vi.mock('@/components/UmpireAppointmentEditor', () => ({ default: ({ isOpen }: { isOpen: boolean }) => (isOpen ? <p>add a match</p> : null) }))
vi.mock('@/components/community/CoachCommunityHub', () => ({ default: () => null }))
vi.mock('@/components/community/PublicCommunityView', () => ({ default: () => null }))
vi.mock('@/components/profile/mobile/AboutSheet', () => ({ AboutSheet: () => null }))
vi.mock('@/components/profile/v2/UmpireProfileV2', () => ({ default: (p: { onOpenSection: (s: string) => void }) => <button onClick={() => p.onOpenSection('friends')}>umpire profile</button> }))
vi.mock('@/components/profile/v2/PlayerProfileV2', () => ({ default: (p: { onOpenReference: (id: string) => void; onOpenRoles: () => void }) => <><button onClick={() => p.onOpenReference('r9')}>coach profile</button><button onClick={p.onOpenRoles}>see all roles</button></> }))
function leaf(name: string) { return { default: ({ onBack, mode, initialReferenceId }: { onBack: () => void; mode?: string; initialReferenceId?: string | null }) => <button onClick={onBack}>{[name, mode, initialReferenceId].filter(Boolean).join(' ')}</button> } }
vi.mock('@/components/profile/mobile/FriendsScreen', () => leaf('friends'))
vi.mock('@/components/profile/mobile/ReferencesScreen', () => leaf('references'))
vi.mock('@/components/profile/mobile/CareerScreen', () => leaf('career'))
vi.mock('@/components/profile/mobile/GalleryScreen', () => leaf('gallery'))
vi.mock('@/components/profile/mobile/ManageMediaScreen', () => leaf('photos'))
vi.mock('@/hooks/useUmpireAppointments', () => ({ useUmpireAppointments: () => ({ appointments: h.appointments, loading: false, error: null, create: vi.fn(), update: vi.fn(), remove: vi.fn() }) }))
vi.mock('@/hooks/useProfileFreshness', () => ({ useProfileFreshness: () => ({ nudge: null }) }))
vi.mock('@/hooks/useSearchAppearances', () => ({ useSearchAppearances: () => ({ summary: null }) }))
vi.mock('@/hooks/useReferenceFriendOptions', () => ({ useReferenceFriendOptions: () => ({ friendOptions: [] }) }))
vi.mock('@/hooks/useTrustedReferences', () => ({ useTrustedReferences: () => ({ acceptedReferences: [], pendingReferences: [] }) }))
vi.mock('@/hooks/useCoachProfileStrength', () => ({ useCoachProfileStrength: () => ({ refresh: vi.fn() }) }))
vi.mock('@/hooks/useWorldClubLogo', () => ({ useWorldClubLogo: () => null }))
vi.mock('@/hooks/useProfileKeyFacts', () => ({ useProfileKeyFacts: () => ({ facts: [] }) }))
vi.mock('@/hooks/useClubViewOfPlayer', () => ({ useClubViewOfPlayer: () => ({ enabled: false, roles: [] }) }))

import UmpireDashboard from '@/pages/UmpireDashboard'
import CoachDashboard from '@/pages/CoachDashboard'

function Where() {
  const { pathname, search } = useLocation()
  return <p data-testid="where">{pathname + search}</p>
}
function Inbox() {
  const navigate = useNavigate()
  return <button onClick={() => navigate('/dashboard/profile?tab=references')}>a notification</button>
}
function open(path: string, Dashboard: typeof UmpireDashboard | typeof CoachDashboard) {
  window.history.replaceState({ idx: 0, key: 'start' }, '', path)
  render(
    <BrowserRouter>
      <Where />
      <Routes>
        <Route path="/inbox" element={<Inbox />} />
        <Route path="/inbox/requests" element={<p>requests</p>} />
        <Route path="/opportunities" element={<p>opportunities</p>} />
        <Route path="/dashboard/profile" element={<Dashboard />} />
        <Route path="/dashboard/profile/:section" element={<Dashboard />} />
      </Routes>
    </BrowserRouter>,
  )
}
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 300)) })
const where = () => screen.getByTestId('where').textContent
const tap = async (name: string) => { fireEvent.click(screen.getByText(name)); await settle() }

describe('umpire sub-screens on the phone', () => {
  beforeEach(() => { h.profile = { ...h.profile, role: 'umpire' }; h.appointments = [] })

  it.each([['references', 'references own'], ['friends', 'friends own']])('the menu link /dashboard/profile/%s opens its screen', async (section, label) => {
    open(`/dashboard/profile/${section}`, UmpireDashboard)
    await settle()
    expect(screen.getByText(label)).toBeTruthy()
    expect(where()).toBe(`/dashboard/profile?tab=${section}`)
    // Nothing behind a cold start: Back lands on the profile.
    await tap(label)
    expect(screen.queryByText(label)).toBeNull()
    expect(where()).toBe('/dashboard/profile')
  })

  it('opened from the profile, Back and the edge swipe return to it', async () => {
    open('/dashboard/profile', UmpireDashboard)
    await settle()
    await tap('umpire profile')
    expect(where()).toBe('/dashboard/profile?tab=friends')
    expect(currentEdgeDrag()).not.toBeNull()
    await tap('friends own')
    expect(where()).toBe('/dashboard/profile')
  })

  it('opened from Activity, Back returns to Activity and the swipe does not show the profile', async () => {
    open('/inbox', UmpireDashboard)
    await tap('a notification')
    expect(screen.getByText('references own')).toBeTruthy()
    expect(currentEdgeDrag()).toBeNull()
    await tap('references own')
    expect(where()).toBe('/inbox')
  })

  it('Matches officiated has one title, Add in the bar and opens the form from Hockia AI', async () => {
    open('/dashboard/profile?tab=officiating&add=match', UmpireDashboard)
    await settle()
    expect(screen.getByText('add a match')).toBeTruthy()
    expect(where()).toBe('/dashboard/profile?tab=officiating')
    expect(screen.getAllByText('Matches officiated')).toHaveLength(1)
    expect(screen.queryByText('Officiating Journey')).toBeNull()
    // Empty: one way to add, the button in the list.
    expect(screen.getByText('No matches yet')).toBeTruthy()
    expect(screen.getByText('Add your first match')).toBeTruthy()
    expect(screen.queryByTestId('matches-add')).toBeNull()
  })

  it('with matches, Add is in the bar', async () => {
    h.appointments = [{ id: 'm1', entry_type: 'appointment', event_name: 'Final' }]
    open('/dashboard/profile?tab=officiating', UmpireDashboard)
    await settle()
    expect(screen.getByTestId('matches-add')).toBeTruthy()
    expect(screen.queryByText('Add your first match')).toBeNull()
  })

  it('Level and federation opens the form at that field, and leaves the link reusable', async () => {
    open('/dashboard/profile?action=edit&field=level', UmpireDashboard)
    await settle()
    expect(screen.getByText(/edit at/).textContent).toBe('edit at level')
    expect(where()).toBe('/dashboard/profile')
  })

  it('a friend request link goes to Requests', async () => {
    open('/dashboard/profile?tab=friends&section=incoming', UmpireDashboard)
    await settle()
    expect(where()).toBe('/inbox/requests')
  })
})

describe('coach sub-screens on the phone', () => {
  beforeEach(() => { h.profile = { ...h.profile, role: 'coach' } })

  it.each([
    ['/dashboard/profile/references', 'references own'],
    ['/dashboard/profile/friends', 'friends own'],
    ['/dashboard/profile/journey', 'career own'],
    ['/dashboard/profile/media', 'photos'],
    ['/dashboard/profile/posts', 'posts list'],
    ['/dashboard/profile?tab=comments', 'comments list'],
    ['/dashboard/profile/community?section=references', 'references own'],
  ])('%s opens its screen', async (path, label) => {
    open(path, CoachDashboard)
    await settle()
    expect(screen.getByText(label)).toBeTruthy()
  })

  it('a reference card opens that reference; the menu later opens the list', async () => {
    open('/dashboard/profile', CoachDashboard)
    await settle()
    await tap('coach profile')
    expect(where()).toBe('/dashboard/profile/references')
    await tap('references own r9')
    expect(where()).toBe('/dashboard/profile')
  })

  it('their own opportunities live in Opportunities, for the button and for old links', async () => {
    open('/dashboard/profile', CoachDashboard)
    await settle()
    await tap('see all roles')
    expect(where()).toBe('/opportunities?view=mine')
  })
  it('old opportunities link', async () => {
    open('/dashboard/profile/opportunities', CoachDashboard)
    await settle()
    expect(where()).toBe('/opportunities?view=mine')
  })
})

describe('category confirmation on the phone profile', () => {
  beforeEach(() => { h.appointments = [] })

  it.each([['umpire', UmpireDashboard], ['coach', CoachDashboard]] as const)('a %s who still has to confirm sees it on the profile, and it opens the form at the category', async (role, Dashboard) => {
    h.profile = { ...h.profile, role, category_confirmation_needed: true }
    open('/dashboard/profile', Dashboard)
    await settle()
    await tap('confirm category')
    expect(screen.getByText(/edit at/).textContent).toBe('edit at category')
  })

  it.each([['umpire', UmpireDashboard], ['coach', CoachDashboard]] as const)('a %s who confirmed does not', async (role, Dashboard) => {
    h.profile = { ...h.profile, role, category_confirmation_needed: false }
    open('/dashboard/profile', Dashboard)
    await settle()
    expect(screen.queryByText('confirm category')).toBeNull()
  })
})
