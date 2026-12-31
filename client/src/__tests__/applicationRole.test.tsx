import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))

import { applicationRole, bothRolesShort, otherRoleTile, sideFromFacts, sideLine } from '@/lib/applicationRole'
import { levelsFromRows, withSecondRolePlayers } from '@/hooks/usePlayerLevels'
import { TwoRolesMark } from '@/components/roles/TwoRolesMark'

// Invented people. A coach whose main role is coach, and a player.
const COACH = { role: 'coach', coach_specialization: 'head_coach', coaching_categories: ['adult_women'], current_club: 'Sample HC', current_world_club_id: null }
const PLAYER = { role: 'player', position: 'goalkeeper', secondary_position: null, playing_category: 'adult_men', current_club: 'Sample Town', current_world_club_id: 'club-1' }
const PLAYER_FACTS = { role: 'player', position: 'defender', playing_category: 'adult_women', club_id: 'club-2', club_name: 'Second Club' }
const COACH_FACTS = { role: 'coach', coach_specialization: 'assistant_coach', coaching_categories: ['adult_men'], club_name: 'Coaching Club' }

describe('the role an application was sent with', () => {
  it('main role, one role: the profile, no mark, no tile', () => {
    const r = applicationRole({ profile: PLAYER })!
    expect(r).toMatchObject({ sentWithSecond: false, isLive: true, bothMainFirst: null, other: null })
    expect(r.side).toMatchObject({ role: 'player', position: 'goalkeeper', clubId: 'club-1', clubName: 'Sample Town' })
  })

  it('main role, with a second role showing: the mark, main first, and the other role', () => {
    const r = applicationRole({ profile: PLAYER, extra: { profile_id: 'p', ...COACH_FACTS } })!
    expect(r.side.role).toBe('player')
    expect(r.bothMainFirst).toBe('player')
    expect(r.other).toMatchObject({ role: 'coach', coachSpecialization: 'assistant_coach', clubName: 'Coaching Club' })
  })

  it('second role, still theirs: read by that role, the main role is the other one', () => {
    const r = applicationRole({ profile: COACH, sent: { application_id: 'a', applied_as: 'player', is_live: true, facts: PLAYER_FACTS }, extra: { profile_id: 'p', ...PLAYER_FACTS } })!
    expect(r).toMatchObject({ sentWithSecond: true, isLive: true, bothMainFirst: 'coach' })
    expect(r.side).toMatchObject({ role: 'player', position: 'defender', playingCategory: 'adult_women', clubId: 'club-2', clubName: 'Second Club' })
    expect(r.other).toMatchObject({ role: 'coach', coachSpecialization: 'head_coach', clubName: 'Sample HC' })
  })

  it('second role, removed later: the copy stays, with no mark and no tile', () => {
    const r = applicationRole({ profile: COACH, sent: { application_id: 'a', applied_as: 'player', is_live: false, facts: PLAYER_FACTS } })!
    expect(r).toMatchObject({ sentWithSecond: true, isLive: false, bothMainFirst: null, other: null })
    expect(r.side.position).toBe('defender')
  })

  it('never trusts a role the server did not name, and ignores a row of the same role', () => {
    expect(sideFromFacts({ role: 'club', position: 'defender' })).toBeNull()
    expect(sideFromFacts(null)).toBeNull()
    expect(applicationRole({ profile: { role: 'club' } })).toBeNull()
    const same = applicationRole({ profile: PLAYER, sent: { application_id: 'a', applied_as: 'player', is_live: true, facts: PLAYER_FACTS }, extra: { ...PLAYER_FACTS } })!
    expect(same).toMatchObject({ sentWithSecond: false, bothMainFirst: null, other: null })
    expect(same.side.position).toBe('goalkeeper')
  })

  it('the line under the name follows the side', () => {
    expect(sideLine(applicationRole({ profile: PLAYER })!.side)).toBe('Goalkeeper')
    expect(sideLine(applicationRole({ profile: COACH })!.side)).toBe("Head coach, Women's")
    expect(sideLine(applicationRole({ profile: { role: 'coach' } })!.side)).toBe('Coach')
    expect(sideLine(applicationRole({ profile: { role: 'player' } })!.side)).toBe('Player')
  })

  it('the tile of the other role', () => {
    expect(otherRoleTile(sideFromFacts(COACH_FACTS)!)).toEqual({ label: 'Their other role', value: 'Assistant coach', detail: 'Coaches at Coaching Club' })
    expect(otherRoleTile(sideFromFacts(PLAYER_FACTS)!)).toEqual({ label: 'Their other role', value: 'Player, Defender', detail: 'Plays at Second Club' })
    expect(otherRoleTile(sideFromFacts({ role: 'player' })!).detail).toBeNull()
  })

  it('the mark says the main role first and hides the dots from screen readers', () => {
    expect(bothRolesShort('coach')).toBe('Coach & player')
    expect(bothRolesShort('player')).toBe('Player & coach')
    render(<TwoRolesMark first="coach" />)
    const mark = screen.getByTestId('two-roles-mark')
    expect(mark.textContent).toBe('Coach & player')
    expect(mark.querySelector('[aria-hidden="true"]')).not.toBeNull()
    expect(mark.className).toContain('whitespace-nowrap')
  })
})

describe('the level of a coach who applies to play', () => {
  const league = { name: 'First League', tier: 1, level_band_global: 2 }
  const raw = {
    people: [{ id: 'p', playing_category: null, current_world_club_id: 'coach-club', current_club: null }],
    career: [{ user_id: 'p', entry_type: 'club', club_name: 'Old', division_league: 'Coached here', start_date: null, end_date: null, represented_country_id: null, represented_level: null, caps: null, world_club_id: null }],
    clubs: [
      { id: 'coach-club', club_name: 'Coach Club', country: null, men_league: { name: 'Top League', tier: 1, level_band_global: 1 }, women_league: null },
      { id: 'play-club', club_name: 'Play Club', country: null, men_league: null, women_league: league },
    ],
  }
  it('is the league of the club of the player role, never the coaching club or career', () => {
    const second = new Map([['p', { playingCategory: 'adult_women', clubId: 'play-club', clubName: 'Play Club' }]])
    const swapped = withSecondRolePlayers(raw as never, second)
    expect(swapped.people).toEqual([{ id: 'p', playing_category: 'adult_women', current_world_club_id: 'play-club', current_club: 'Play Club' }])
    expect(swapped.career).toEqual([])
    const text = JSON.stringify(levelsFromRows(swapped as never, []).get('p'))
    expect(text).toContain('First League')
    expect(text).not.toContain('Top League')
    expect(text).not.toContain('Coached here')
  })
  it('changes nothing for everyone else', () => {
    expect(withSecondRolePlayers(raw as never, undefined)).toBe(raw)
    expect(withSecondRolePlayers(raw as never, new Map())).toBe(raw)
  })
})
