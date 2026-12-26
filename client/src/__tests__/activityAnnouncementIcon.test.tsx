import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'

const person = { id: 'p1', fullName: 'Sam', avatarUrl: null, role: 'club' }
const nobody = { id: null, fullName: null, avatarUrl: null, role: null }
const base = { createdAt: new Date().toISOString(), readAt: null, clearedAt: null, sourceEntityId: null, targetUrl: '/privacy-policy' }
const rows = vi.hoisted(() => ({ list: [] as unknown[] }))
vi.mock('@/components/pulse/ActivityCards', () => ({ ActivityCards: () => null }))
vi.mock('@/lib/notifications', () => ({
  useNotificationStore: (sel: (s: Record<string, unknown>) => unknown) => sel({ notifications: rows.list, loading: false, markRead: vi.fn(), markAllRead: vi.fn(), unreadCount: 0, respondToFriendRequest: vi.fn(), refresh: vi.fn() }),
}))
vi.mock('@/lib/trackDbEvent', () => ({ trackDbEvent: vi.fn() }))
vi.mock('@/hooks/useRespondToClubInvite', () => ({ useRespondToClubInvite: () => ({ pendingId: null, respond: vi.fn() }) }))
vi.mock('@/lib/auth', () => ({ useAuthStore: (sel: (s: unknown) => unknown) => sel({ user: { id: 'me' }, profile: { id: 'me', role: 'coach' } }) }))
import { InboxActivity } from '@/components/inbox/InboxActivity'

it('a notice from Hockia shows its icon; one from a person shows the person', async () => {
  rows.list = [
    { ...base, id: 'n1', kind: 'system_announcement', actor: nobody, metadata: { title: 'An announcement', summary: 'All of it' } },
    { ...base, createdAt: new Date(Date.now() - 120_000).toISOString(), id: 'n3', kind: 'profile_viewed', actor: { ...nobody, fullName: 'Sam' }, metadata: {} },
    { ...base, createdAt: new Date(Date.now() - 60_000).toISOString(), id: 'n2', kind: 'profile_viewed', actor: person, metadata: {} },
  ]
  render(<MemoryRouter><InboxActivity /></MemoryRouter>)
  const [announcement, view, unnamed] = await screen.findAllByTestId(/^activity-row-(link|plain)$/)
  expect(within(announcement).getByTestId('activity-row-icon')).toBeInTheDocument()
  expect(within(view).queryByTestId('activity-row-icon')).toBeNull()
  expect(within(unnamed).queryByTestId('activity-row-icon')).toBeNull()
})
