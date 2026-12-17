import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { ownRoleNames, roleTitle } from '@/lib/opportunityCopy'
import { applicantChipCounts, firstApplicantChip } from '@/lib/signing'
import { playerPositionsLine } from '@/lib/clubRecruiting'
import { NationalityFlagsLine } from '@/components/ui/NationalityBadges'
import { RoleRow } from '@/components/profile/v2/ProfileSections'
import { RankedForSheet } from '@/components/club/RankedForSheet'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))

const player = (title: string | null, position: string | null = 'midfielder') => ({ title, position, opportunity_type: 'player' })

describe('an opportunity on its owner\'s screens', () => {
  it('the club\'s own title leads, the position goes underneath', () => {
    expect(ownRoleNames(player("Women's 1st team player"))).toEqual({ title: "Women's 1st team player", detail: 'Midfielder' })
    expect(roleTitle({ title: 'Summer signing', position: 'forward', opportunity_type: 'player' })).toBe('Summer signing')
  })
  it.each([null, '  ', 'Midfielder', 'midfielder', "Men's midfielder", 'Women’s midfielder', 'Mixed midfielder'])('a default title (%s) reads as the position alone', (title) => {
    expect(ownRoleNames(player(title))).toEqual({ title: 'Midfielder', detail: null })
  })
  it('a coach opportunity keeps its title', () => {
    expect(ownRoleNames({ title: 'U16 coach', position: 'head_coach', opportunity_type: 'coach' })).toEqual({ title: 'U16 coach', detail: null })
  })
})

describe('Applicants groups', () => {
  it('counts people per chip and opens on the first group with people', () => {
    const statuses = ['rejected', 'shortlisted', 'offered', 'maybe']
    expect(applicantChipCounts(statuses)).toEqual({ pending: 0, shortlisted: 2, maybe: 1, rejected: 1, no_response: 0 })
    expect(firstApplicantChip(statuses)).toBe('shortlisted')
    expect(firstApplicantChip([...statuses, 'pending'])).toBe('pending')
    expect(firstApplicantChip([])).toBe('pending')
  })
})

describe('people rows', () => {
  it('positions alone for a player; the role when there is no position', () => {
    expect(playerPositionsLine({ role: 'player', position: 'defender', secondaryPosition: 'midfielder' })).toBe('Defender, Midfielder')
    expect(playerPositionsLine({ role: 'player', position: null, secondaryPosition: null })).toBe('Player')
  })
  it('both nationalities are shown and named, with the EU badge', () => {
    render(<NationalityFlagsLine nationalities={[{ id: 1, name: 'Argentina', flag: '🇦🇷', isEu: false }, { id: 2, name: 'Italy', flag: '🇮🇹', isEu: true }]} />)
    expect(screen.getByRole('img', { name: 'Argentina, Italy' })).toHaveTextContent('🇦🇷 🇮🇹')
    expect(screen.getByTestId('nationality-flags-line').className).not.toContain('truncate')
    expect(screen.getByText('EU')).toBeInTheDocument()
  })
})

describe('Ranked for sheet', () => {
  const ctx = (id: string) => ({ id, type: 'opportunity', opportunity_id: id, label: id }) as never
  it('tells nobody waiting from nobody applied, and says nothing without counts', () => {
    const onPick = vi.fn()
    render(<RankedForSheet open contexts={[ctx('a'), ctx('b'), ctx('c'), ctx('d')]} activeId={null} onPick={onPick} onClose={() => {}} roles={new Map([
      ['a', { title: 'A', toReview: 2, total: 4 }], ['b', { title: 'B', toReview: 0, total: 4 }], ['c', { title: 'C', toReview: 0, total: 0 }], ['d', { title: 'D' }],
    ])} />)
    expect(screen.getByRole('radio', { name: /^A/ })).toHaveTextContent('2 to review')
    expect(screen.getByRole('radio', { name: /^B/ })).toHaveTextContent('Nothing to review')
    expect(screen.getByRole('radio', { name: /^C/ })).toHaveTextContent('No applicants yet')
    expect(screen.getByRole('radio', { name: /^D/ }).textContent).toBe('D')
    fireEvent.click(screen.getByRole('radio', { name: /Not set/ }))
    expect(onPick).toHaveBeenCalledWith(null)
  })
})

describe('an open role on a profile', () => {
  const role = { id: 'r1', title: 'Summer signing', position: 'midfielder', gender: 'Men', deadline: null, createdAt: null, opportunityType: 'player' } as never
  it('the owner reads their own title with the position and team underneath', () => {
    render(<RoleRow role={role} owner onOpen={() => {}} />)
    expect(screen.getByText('Summer signing')).toBeInTheDocument()
    expect(screen.getByText("Midfielder, Men's")).toBeInTheDocument()
  })
})
