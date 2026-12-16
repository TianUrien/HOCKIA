import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import type { ReactNode } from 'react'

// "Who viewed your profile" (walk of 2026-12-16): the notice, the bell, Home
// and the club menu linked to an anchor no screen had any more, so they landed
// at the top of the profile. Every address opens the list, for every role.

const { rpc, track } = vi.hoisted(() => ({ rpc: vi.fn(), track: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ supabase: { rpc } }))
vi.mock('@/lib/trackDbEvent', () => ({ trackDbEvent: track }))
vi.mock('@/components', () => ({ Avatar: () => null, RoleBadge: () => null }))
vi.mock('@/components/ui/BottomSheet', () => ({
  BottomSheet: ({ open, onClose, children, ariaLabel }: { open: boolean; onClose: () => void; children: ReactNode; ariaLabel: string }) =>
    open ? <div role="dialog" aria-label={ariaLabel}><button type="button" onClick={onClose}>close sheet</button>{children}</div> : null,
}))

import { ProfileViewersLinkSheet } from '@/components/profile/ProfileViewersSheet'
import { drawerGroups } from '@/lib/navDrawer'
import { resolveNotificationRoute } from '@/components/notifications/config'

const viewer = (n: number) => ({ viewer_id: `v${n}`, full_name: `Viewer ${n}`, role: 'player', username: null, avatar_url: null, base_location: null, brand_slug: null, viewed_at: '2026-12-16T10:00:00Z', view_count: 1 })
const stats = { success: true, total_views: 5, unique_viewers: 5, previous_total_views: 0, previous_unique_viewers: 0, anonymous_viewers: 0 }
const noViews = { ...stats, total_views: 0, unique_viewers: 0 }
const answer = (viewers: unknown, error: unknown = null, totals: unknown = stats) => rpc.mockImplementation((fn: string) =>
  Promise.resolve(fn === 'get_my_profile_viewers' ? { data: viewers, error } : { data: totals, error: null }))

function open(url: string, club = false) {
  const router = createMemoryRouter([
    { path: '/home', element: <p>home</p> },
    { path: '/dashboard/profile', element: <ProfileViewersLinkSheet profileId="me" club={club} /> },
    { path: '/players/id/:id', element: <p>player page</p> },
  ], { initialEntries: ['/home', url], initialIndex: 1 })
  render(<RouterProvider router={router} />)
  return router
}

describe('who viewed your profile, opened by a link', () => {
  beforeEach(() => { vi.clearAllMocks(); answer([1, 2, 3, 4, 5].map(viewer)) })

  it.each([
    ['the push and the bell', '/dashboard/profile?tab=profile&section=viewers'],
    ['the club menu', '/dashboard/profile?section=viewers'],
    ['Home', '/dashboard/profile?viewers=1'],
  ])('opens from %s, with the whole list and no extra tap', async (_from, url) => {
    const router = open(url)
    expect(await screen.findByText('Viewer 5')).toBeInTheDocument()
    expect(router.state.location.search).toBe('')
    expect(track).toHaveBeenCalledTimes(1)
  })

  it('keeps the rest of the address', async () => {
    const router = open('/dashboard/profile?section=viewers&ref=push')
    await screen.findByRole('dialog')
    expect(router.state.location.search).toBe('?ref=push')
  })

  it('stays closed for any other address', () => {
    open('/dashboard/profile?section=connections')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('closing leaves the member on the profile, and Back does not open it again', async () => {
    const router = open('/dashboard/profile?section=viewers')
    fireEvent.click(await screen.findByText('close sheet'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(router.state.location.pathname).toBe('/dashboard/profile')
    await router.navigate(-1)
    expect(await screen.findByText('home')).toBeInTheDocument()
    await router.navigate(1)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('opens again when a second notice is tapped on the same screen', async () => {
    const router = open('/dashboard/profile?section=viewers')
    fireEvent.click(await screen.findByText('close sheet'))
    await router.navigate('/dashboard/profile?tab=profile&section=viewers')
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })

  it('opens a viewer', async () => {
    open('/dashboard/profile?section=viewers')
    fireEvent.click(await screen.findByText('Viewer 1'))
    expect(await screen.findByText('player page')).toBeInTheDocument()
  })

  it('names the club for a club', async () => {
    open('/dashboard/profile?section=viewers', true)
    expect(await screen.findByRole('dialog', { name: 'Who viewed your club' })).toBeInTheDocument()
  })

  it('never says nobody viewed the profile when the list is empty', async () => {
    answer([], null, noViews)
    open('/dashboard/profile?section=viewers')
    expect(await screen.findByText('No views to show')).toBeInTheDocument()
    expect(screen.getByText(/Anonymous visitors aren't shown/)).toBeInTheDocument()
  })

  it('keeps the totals and says only the names are missing when every visitor was anonymous', async () => {
    answer([], null, { ...stats, anonymous_viewers: 5 })
    open('/dashboard/profile?section=viewers')
    expect(await screen.findByText('No names to show')).toBeInTheDocument()
    expect(screen.getByText('Total views')).toBeInTheDocument()
    expect(screen.queryByText('No views to show')).toBeNull()
  })

  it('says which period it covers', async () => {
    open('/dashboard/profile?section=viewers')
    await screen.findByText('Viewer 1')
    expect(screen.getByText('Last 30 days')).toBeInTheDocument()
  })

  it('offers a retry when the list fails, and does not call it empty', async () => {
    answer(null, { message: 'offline' })
    open('/dashboard/profile?section=viewers')
    const retry = await screen.findByRole('button', { name: 'Try again' })
    expect(screen.queryByText('No views to show')).toBeNull()
    answer([viewer(1)])
    fireEvent.click(retry)
    await waitFor(() => expect(screen.getByText('Viewer 1')).toBeInTheDocument())
  })

  it('the menu and the bell use an address the sheet reads', () => {
    const row = drawerGroups('club').flatMap((g) => g.rows).find((r) => r.id === 'viewers')
    const bell = resolveNotificationRoute({ kind: 'profile_viewed', metadata: {} } as never)
    for (const to of [row!.to, bell!]) expect(new URL(to, 'https://x.test').searchParams.get('section')).toBe('viewers')
  })
})
