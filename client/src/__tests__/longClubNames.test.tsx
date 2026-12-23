/** Long club and league names: leagues get their own line, names wrap, and the club pill moves with the crest. */
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import type { Vacancy } from '@/lib/supabase'

// No backend in this test: CI has no Supabase settings, and the real client throws without them.
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/components/nav/NavDrawer', () => ({ DrawerMenuButton: () => null }))

import { RoleCard } from '@/components/opportunities/RoleCard'
import { ClubHero } from '@/components/profile/v2/ClubHero'
import { RecruitingCard } from '@/components/profile/v2/OwnerArea'

const NAME = 'Club Ferrocarril Oeste de General Pico'
const LEAGUES = ["Women's Premier Division North Conference", "Men's Hockey One League"]

const hero = (leagueLines: string[]) => render(
  <MemoryRouter><ClubHero photos={[]} crestUrl={null} crestColor={null} name={NAME} verified leagueLines={leagueLines} placeLine="San Miguel de Tucumán" recruiting owner={false} onShare={vi.fn()} /></MemoryRouter>,
)

describe('long club names', () => {
  it('club hero: one line per league, name on up to two lines with the badge after it', () => {
    hero(LEAGUES)
    expect([...screen.getByTestId('club-hero-leagues').children].map((el) => el.textContent)).toEqual(LEAGUES)
    const name = screen.getByTestId('club-hero-name')
    expect(name.className).toContain('line-clamp-2')
    expect(name.textContent).toBe(`${NAME}\u00a0`)
    expect(within(name).getByRole('img')).toBeInTheDocument()
  })
  it('club hero: the pill is laid out in the crest row, not at a fixed height, and no league leaves no gap', () => {
    hero([])
    expect(screen.queryByTestId('club-hero-leagues')).toBeNull()
    expect(screen.getByTestId('club-recruiting-pill').className).not.toMatch(/absolute|bottom-/)
  })
  it('opportunity card: no league, no empty line', () => {
    const vacancy = { id: 'v1', club_id: 'c1', title: 'Forward', opportunity_type: 'player', position: 'forward', gender: 'Women', location_city: 'Dublin', location_country: 'Ireland', created_at: new Date().toISOString(), benefits: [], status: 'open' } as unknown as Vacancy
    render(<RoleCard vacancy={vacancy} clubName={NAME} clubLogo={null} publisherRole="club" countryFlag="🇮🇪" league={null} applied={false} onOpen={vi.fn()} />)
    expect(screen.queryByTestId('role-card-league')).toBeNull()
  })
  it('opportunity card: the club name gives way before the flag and city', () => {
    const vacancy = { id: 'v2', club_id: 'c1', title: 'Forward', opportunity_type: 'player', position: 'forward', gender: 'Women', location_city: 'Dublin', location_country: 'Ireland', created_at: new Date().toISOString(), benefits: [], status: 'open' } as unknown as Vacancy
    render(<RoleCard vacancy={vacancy} clubName={NAME} clubLogo={null} publisherRole="club" countryFlag="🇮🇪" league={null} applied={false} onOpen={vi.fn()} />)
    const line = screen.getByTestId('role-card-subline')
    const [club, , place] = [...line.children] as HTMLElement[]
    expect(club.textContent).toBe(NAME)
    expect(club.className).toContain('truncate')
    expect(place.textContent).toBe('🇮🇪 Dublin')
    // The place never shrinks; it is only capped so the club keeps ~12 characters.
    expect(place.className).toContain('shrink-0')
    expect(place.style.maxWidth).toBe('calc(100% - 13ch)')
  })
  it('applicants card: short labels that never wrap, with the full accessible name', () => {
    render(<RecruitingCard pending={3} openRoleCount={15} roleNames={['Midfielder', 'Goalkeeper']} hasNextStep={false} onReview={vi.fn()} onPostRole={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Review applicants' }).textContent).toBe('Review')
    expect(screen.getByRole('button', { name: 'Post an opportunity' })).toBeInTheDocument()
    for (const button of screen.getAllByRole('button')) expect(button.className).toContain('whitespace-nowrap')
  })
})
