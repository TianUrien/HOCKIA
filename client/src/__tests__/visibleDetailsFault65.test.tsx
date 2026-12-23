/**
 * Fault 65: four visible details from the second Samsung pass.
 *  1. A reference request shows the whole name; its answers sit under it.
 *  2. A friend who wrote a reference: the label goes under the role line.
 *  3. Filters, passport row: "N of M" and the button count the same list.
 *  4. Edit profile, Skills: the shared Chip with the profile's short names.
 */
import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const h = vi.hoisted(() => ({ respond: vi.fn() }))

vi.mock('@/lib/supabase', () => ({ supabase: {}, SUPABASE_URL: 'https://test.supabase.co', SUPABASE_ANON_KEY: 'test-anon-key' }))
vi.mock('@/lib/auth', () => ({ useAuthStore: (sel: (s: { user: { id: string } }) => unknown) => sel({ user: { id: 'me' } }) }))
vi.mock('@/hooks/useFriendsList', () => ({ useFriendsList: () => ({ people: [], loading: false }) }))
vi.mock('@/hooks/useTrustedReferences', () => ({
  useTrustedReferences: () => ({
    loading: false, acceptedReferences: [], pendingReferences: [], canAddMore: true, maxReferences: 5, acceptedCount: 0,
    incomingRequests: [{ id: 'r1', relationshipType: 'teammate', requesterProfile: { id: 'p1', fullName: 'Maximiliano Fernández de la Vega Echeverría', role: 'player', avatarUrl: null } }],
    respondToRequest: h.respond, requestReference: vi.fn(), isMutating: () => false,
  }),
}))
vi.mock('@/components/AddReferenceModal', () => ({ default: () => null }))
vi.mock('@/components/ConfirmActionModal', () => ({ default: () => null }))
vi.mock('@/components/profile/mobile/WriteReferenceSheet', () => ({ default: () => null }))

import ReferencesScreen from '@/components/profile/mobile/ReferencesScreen'
import { FriendListItem } from '@/components/ui/FriendListItem'
import { OpportunityFiltersSheet } from '@/components/opportunities/OpportunityFiltersSheet'
import SpecialistSkillsSelect from '@/components/SpecialistSkillsSelect'
import { EMPTY_ROLE_FILTERS, type RoleFilters } from '@/lib/opportunityFilters'

describe('1. a reference request', () => {
  it('gives the name the row and puts Decline and Write under it, 44 high', () => {
    render(<MemoryRouter><ReferencesScreen profileId="me" profileName="E2E" profileRole="player" mode="own" onBack={vi.fn()} /></MemoryRouter>)
    const row = screen.getByTestId('reference-request')
    const name = within(row).getByText('Maximiliano Fernández de la Vega Echeverría')
    // Two lines before it is ever cut, and no button shares its line.
    expect(name.className).toContain('line-clamp-2')
    expect(name.className).not.toContain('truncate')
    const decline = within(row).getByRole('button', { name: 'Decline' })
    const write = within(row).getByRole('button', { name: 'Write' })
    expect(name.closest('div')!.contains(decline)).toBe(false)
    expect(decline.parentElement).toBe(write.parentElement)
    expect(decline.className).toContain('min-h-11')
    expect(write.className).toContain('min-h-11')
    fireEvent.click(decline)
    expect(h.respond).toHaveBeenCalledWith({ referenceId: 'r1', accept: false })
  })
})

describe('2. a friend who wrote a reference', () => {
  it('shows the label under the role line, not beside it', () => {
    render(<ul><FriendListItem name="Lucía Ferreiro" avatarUrl={null} role="player" meta="Player, Forward, E2E Test FC" flags="🇦🇷 🇮🇹" trailing={{ kind: 'wrote' }} /></ul>)
    const wrote = screen.getByTestId('friend-trailing-wrote')
    const open = within(screen.getByTestId('friend-list-item')).getByRole('button')
    expect(open.contains(wrote)).toBe(true)
    expect(wrote.className).toContain('block')
    expect(wrote.className).not.toContain('max-w-')
    const meta = screen.getByText('Player, Forward, E2E Test FC')
    expect(meta.compareDocumentPosition(wrote) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('Requested keeps its place at the end of the row', () => {
    render(<ul><FriendListItem name="Lucía Ferreiro" avatarUrl={null} role="player" meta="Player" trailing={{ kind: 'requested' }} /></ul>)
    const open = within(screen.getByTestId('friend-list-item')).getByRole('button')
    expect(open.contains(screen.getByTestId('friend-trailing-requested'))).toBe(false)
  })
})

describe('3. Filters, the passport row', () => {
  // 14 open; 9 are Men's; the passport qualifies for 4 of all and 3 of the Men's.
  const countFor = (d: RoleFilters) => (d.gender === 'Men' ? (d.eligibleOnly ? 3 : 9) : d.eligibleOnly ? 4 : 14)
  const hint = (eligible: number, total: number) => `Argentine: ${eligible} of ${total} open opportunities`
  const renderSheet = (value: RoleFilters) =>
    render(<OpportunityFiltersSheet open onClose={vi.fn()} value={value} onApply={vi.fn()} countFor={countFor} passportHint={hint} />)

  it('counts both numbers over the list the button counts', () => {
    renderSheet({ ...EMPTY_ROLE_FILTERS, type: 'player', gender: 'Men' })
    expect(screen.getByText('Argentine: 3 of 9 open opportunities')).toBeTruthy()
    const show = screen.getByTestId('opportunity-filter-show')
    expect(show.textContent).toContain('9')
    fireEvent.click(screen.getByRole('switch'))
    expect(show.textContent).toContain('3')
    // The sentence does not move when the switch does.
    expect(screen.getByText('Argentine: 3 of 9 open opportunities')).toBeTruthy()
  })

  it('with no other filter it is the whole list', () => {
    renderSheet({ ...EMPTY_ROLE_FILTERS, type: 'player' })
    expect(screen.getByText('Argentine: 4 of 14 open opportunities')).toBeTruthy()
    expect(screen.getByTestId('opportunity-filter-show').textContent).toContain('14')
  })
})

describe('4. Edit profile, Skills', () => {
  it('draws the shared Chip with the short names, and several can be on', () => {
    const onChange = vi.fn()
    render(<SpecialistSkillsSelect value={['drag_flicker']} onChange={onChange} appearance="chips" />)
    const on = screen.getByRole('button', { name: 'Drag flicker' })
    expect(on.className).toContain('h-11')
    expect(on.getAttribute('aria-pressed')).toBe('true')
    expect(on.querySelector('svg')).toBeTruthy()
    const off = screen.getByRole('button', { name: 'Penalty corner' })
    expect(off.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(off)
    // Stored values are unchanged: the raw keys.
    expect(onChange).toHaveBeenCalledWith(['drag_flicker', 'penalty_corner'])
  })

  it('everywhere else the selector is as it was', () => {
    render(<SpecialistSkillsSelect value={[]} onChange={vi.fn()} />)
    expect(screen.getAllByRole('button')[0].className).not.toContain('h-11')
  })
})
