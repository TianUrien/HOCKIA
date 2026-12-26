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

import { getNotificationConfig, noticePicture } from '@/components/notifications/config'
import type { NotificationKind } from '@/lib/api/notifications'

const at = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

it('shows the Hockia logo, the icon of a reminder, or the person', async () => {
  rows.list = [
    { ...base, createdAt: at(0), id: 'n1', kind: 'system_announcement', actor: nobody, metadata: { title: 'An announcement', summary: 'All of it' } },
    { ...base, createdAt: at(1), id: 'n2', kind: 'applications_expired', actor: nobody, metadata: {} },
    { ...base, createdAt: at(2), id: 'n3', kind: 'profile_viewed', actor: person, metadata: {} },
    { ...base, createdAt: at(3), id: 'n4', kind: 'profile_viewed', actor: nobody, metadata: {} },
    { ...base, createdAt: at(4), id: 'n5', kind: 'system_announcement', actor: { id: 'b1', fullName: 'HOCKIA', avatarUrl: 'https://x.test/logo.png', role: 'brand' }, metadata: { title: 'Signed' } },
  ]
  render(<MemoryRouter><InboxActivity /></MemoryRouter>)
  const [announcement, reminder, view, deleted, signed] = await screen.findAllByTestId(/^activity-row-(link|plain)$/)
  expect(within(announcement).getByAltText('Hockia')).toHaveAttribute('src', '/brand/app-icons/hockia-pwa-192.png')
  expect(within(announcement).getByAltText('Hockia')).toHaveClass('inset-0') // edge to edge, no white frame
  expect(within(announcement).queryByTestId('activity-row-icon')).toBeNull()
  expect(within(reminder).getByTestId('activity-row-icon')).toBeInTheDocument()
  expect(within(deleted).getByTestId('activity-row-icon')).toBeInTheDocument()
  for (const row of [view, signed]) {
    expect(within(row).queryByTestId('activity-row-icon')).toBeNull()
    expect(within(row).queryByAltText('Hockia')).toBeNull()
  }
  expect(within(signed).getByAltText('HOCKIA')).toHaveAttribute('src', expect.stringContaining('logo.png'))
})

it('a kind this version does not know is Hockia speaking', () => {
  const kind = 'something_new' as NotificationKind
  expect(getNotificationConfig({ kind } as never)).toBeDefined()
  expect(noticePicture({ kind, actor: nobody as never })).toBe('hockia')
})
