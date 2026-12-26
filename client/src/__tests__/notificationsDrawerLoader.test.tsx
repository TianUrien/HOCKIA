import { act, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'

const s = vi.hoisted(() => ({ user: null as null | { id: string }, open: false, fail: false }))
vi.mock('@/lib/auth', () => ({ useAuthStore: (sel: (x: unknown) => unknown) => sel({ user: s.user }) }))
vi.mock('@/lib/notifications', () => ({ useNotificationStore: (sel: (x: unknown) => unknown) => sel({ isDrawerOpen: s.open }) }))
vi.mock('@/components/NotificationsDrawer', () => ({
  get default() { return s.fail ? undefined : () => <div data-testid="panel">{s.open ? 'open' : 'closed'}</div> },
}))
import NotificationsDrawerLoader from '@/components/NotificationsDrawerLoader'

const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 20)) })
beforeEach(() => { s.user = null; s.open = false; s.fail = false })

it('a visitor never downloads the panel; a member gets it closed, before any tap', async () => {
  const view = render(<NotificationsDrawerLoader />)
  await settle()
  expect(screen.queryByTestId('panel')).toBeNull()
  s.user = { id: 'me' }
  view.rerender(<NotificationsDrawerLoader />)
  expect(await screen.findByTestId('panel')).toHaveTextContent('closed')
  s.user = null
  view.rerender(<NotificationsDrawerLoader />)
  expect(screen.queryByTestId('panel')).toBeNull()
})

it('a failed download breaks nothing, and tapping the bell tries again', async () => {
  s.user = { id: 'me' }; s.fail = true
  const view = render(<NotificationsDrawerLoader />)
  await settle()
  expect(screen.queryByTestId('panel')).toBeNull()
  s.fail = false; s.open = true
  view.rerender(<NotificationsDrawerLoader />)
  expect(await screen.findByTestId('panel')).toHaveTextContent('open')
})
