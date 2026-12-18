import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { drawerGroups, isRootPath, tabForPath } from '@/lib/navDrawer'

const h = vi.hoisted(() => ({
  navigate: vi.fn(),
  profile: { id: 'p1', role: 'club', full_name: 'Riverside HC', avatar_url: null, base_location: 'Melbourne, Australia', position: null, coach_recruits_for_team: false } as Record<string, unknown>,
}))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/auth', () => ({ useAuthStore: (pick: (st: unknown) => unknown) => pick({ profile: h.profile }) }))
vi.mock('react-router-dom', async (orig) => ({
  ...(await orig<typeof import('react-router-dom')>()),
  useNavigate: () => h.navigate,
  useLocation: () => ({ pathname: '/home', search: '', hash: '' }),
}))
vi.mock('@/components/Avatar', () => ({ default: () => <span data-testid="avatar" /> }))

import NavDrawer, { DrawerAvatarButton } from '@/components/nav/NavDrawer'
import { useNavDrawer } from '@/components/nav/navDrawerStore'

const ids = (role: Parameters<typeof drawerGroups>[0], recruits = false) =>
  drawerGroups(role, { recruits }).map((g) => [g.id, g.rows.map((r) => r.id)])

describe('drawer rows per role (nav v2 spec)', () => {
  it('club: Recruiting then Explore, no Shortlist row', () => {
    expect(ids('club')).toEqual([
      ['recruiting', ['findPlayers', 'postOpportunity', 'squad', 'clubLeague', 'viewers']],
      ['explore', ['marketplace', 'world']],
    ])
  })
  it('player: Your hockey', () => {
    expect(ids('player')[0]).toEqual(['yourHockey', ['applied', 'availability', 'passports', 'references', 'friends', 'partnerships']])
  })
  it('coach: Recruiting only for coaches who recruit', () => {
    expect(ids('coach').map((g) => g[0])).toEqual(['yourHockey', 'explore'])
    expect(ids('coach', true)).toContainEqual(['recruiting', ['myOpportunities', 'findPlayers']])
  })
  it('brand and umpire groups', () => {
    expect(ids('brand')[0]).toEqual(['yourBrand', ['campaigns', 'ambassadors', 'followers', 'products', 'openToPartners']])
    expect(ids('umpire')[0]).toEqual(['yourHockey', ['matches', 'levelFederation', 'references', 'friends']])
  })
  it('rows land on the screen they name (role walk 2026-12-16)', () => {
    const to = (role: Parameters<typeof drawerGroups>[0], id: string) => drawerGroups(role, { recruits: true }).flatMap((g) => g.rows).find((r) => r.id === id)?.to
    expect(to('coach', 'myOpportunities')).toBe('/opportunities?view=mine')
    expect(to('umpire', 'levelFederation')).toBe('/dashboard/profile?action=edit&field=level')
    expect(to('brand', 'openToPartners')).toBe('/dashboard/profile?section=partners')
  })
  it('no two rows in one drawer share an icon', () => {
    for (const role of ['club', 'player', 'coach', 'brand', 'umpire'] as const) {
      const icons = drawerGroups(role, { recruits: true }).flatMap((g) => g.rows.map((r) => r.icon))
      expect(new Set(icons).size).toBe(icons.length)
    }
  })
})

describe('tab for a path', () => {
  it('maps today\'s routes to the five tabs', () => {
    expect(tabForPath('/home')).toBe('home')
    expect(tabForPath('/community/players')).toBe('community')
    expect(tabForPath('/dashboard/opportunities/abc/applicants')).toBe('opportunities')
    expect(tabForPath('/inbox/activity')).toBe('activity')
    expect(tabForPath('/inbox/requests')).toBe('activity')
    expect(tabForPath('/inbox')).toBe('messages')
    expect(tabForPath('/messages/123')).toBe('messages')
    expect(tabForPath('/dashboard/profile')).toBeNull()
  })
  it('root paths', () => {
    expect(isRootPath('/home')).toBe(true)
    expect(isRootPath('/community/clubs')).toBe(true)
    expect(isRootPath('/opportunities/abc')).toBe(false)
  })
})

describe('NavDrawer', () => {
  beforeEach(() => { h.navigate.mockReset(); act(() => useNavDrawer.getState().close()) })

  it('opens from the avatar, shows the club header and rows, and a row navigates and closes', () => {
    render(<><DrawerAvatarButton /><NavDrawer /></>)
    expect(screen.queryByTestId('nav-drawer')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    const drawer = screen.getByRole('dialog', { name: 'Menu' })
    expect(drawer.textContent).toContain('Riverside HC')
    expect(drawer.textContent).toContain('Club in Melbourne, Australia')
    expect(screen.getByTestId('nav-drawer-view-profile').textContent).toBe('View club profile')
    fireEvent.click(screen.getByTestId('nav-drawer-findPlayers'))
    expect(h.navigate).toHaveBeenCalledWith('/dashboard/find-players')
    expect(screen.queryByTestId('nav-drawer')).toBeNull()
  })

  it('a player sees the position label, never the stored value', () => {
    const club = h.profile
    h.profile = { ...club, role: 'player', full_name: 'Ana', position: 'midfielder' }
    try {
      render(<><DrawerAvatarButton /><NavDrawer /></>)
      fireEvent.click(screen.getByRole('button', { name: 'Open menu' }))
      const drawer = screen.getByRole('dialog', { name: 'Menu' })
      expect(drawer.textContent).toContain('Player, Midfielder')
      expect(drawer.textContent).not.toContain('midfielder')
    } finally {
      h.profile = club
    }
  })

  it('the scrim and Escape close it', () => {
    render(<NavDrawer />)
    act(() => useNavDrawer.getState().show())
    fireEvent.click(screen.getByTestId('nav-drawer-scrim'))
    expect(screen.queryByTestId('nav-drawer')).toBeNull()
    act(() => useNavDrawer.getState().show())
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByTestId('nav-drawer')).toBeNull()
  })

  it('a right-to-left swipe closes it; a vertical drag or a short slow one keeps it open (UX 2026-12-12)', () => {
    render(<NavDrawer />)
    act(() => useNavDrawer.getState().show())
    const panel = screen.getByTestId('nav-drawer')
    // A slow drag: 600 ms from touch-down to lift-off.
    let now = 1000
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now)
    const swipe = (dx: number, dy = 0) => {
      fireEvent.touchStart(panel, { touches: [{ clientX: 250, clientY: 400 }] })
      now += 600
      fireEvent.touchMove(panel, { touches: [{ clientX: 250 + dx, clientY: 400 + dy }] })
      fireEvent.touchEnd(panel, { touches: [] })
    }
    swipe(0, -200) // scrolling the drawer
    expect(screen.queryByTestId('nav-drawer')).not.toBeNull()
    swipe(-40) // short slow drag: springs back, and the click that follows is not a tap on a row
    fireEvent.click(screen.getByTestId('nav-drawer-view-profile'))
    expect(screen.queryByTestId('nav-drawer')).not.toBeNull()
    swipe(-200) // past a third of the width
    expect(screen.queryByTestId('nav-drawer')).toBeNull()
    clock.mockRestore()
  })
})
