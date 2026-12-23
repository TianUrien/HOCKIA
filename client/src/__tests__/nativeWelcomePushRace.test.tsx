/**
 * A tapped notification opens its page while the welcome is still mounted
 * (that page's code is loading). The session then settles, and the welcome's
 * redirect used to send the member Home instead (seen 2026-12-17, Android).
 */
import { lazy, Suspense, type ReactElement } from 'react'
import { act, render, screen } from '@testing-library/react'
import { BrowserRouter, Route, Routes, useNavigate } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ current: {} as Record<string, unknown>, notify: () => {} }))
vi.mock('@/lib/isNative', () => ({ IS_NATIVE: true }))
vi.mock('@/lib/nativeUi', () => ({ setStatusBarForBackground: vi.fn(() => Promise.resolve()) }))
vi.mock('@/lib/analytics', () => ({ trackSignupCtaClick: vi.fn() }))
vi.mock('@/lib/trackDbEvent', () => ({ trackDbEvent: vi.fn() }))
vi.mock('@/lib/auth', async () => {
  const { useSyncExternalStore } = await import('react')
  const subs = new Set<() => void>()
  auth.notify = () => subs.forEach((s) => s())
  return { useAuthStore: () => useSyncExternalStore((l) => { subs.add(l); return () => subs.delete(l) }, () => auth.current) }
})

import NativeWelcome from '@/pages/NativeWelcome'

let go: (to: string) => void = () => {}
function Push() { go = useNavigate(); return null }

describe('NativeWelcome and a page chosen before the session settles', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/')
    auth.current = { user: null, profile: null, profileStatus: 'idle', loading: true }
  })

  it('keeps the page a notification opened', async () => {
    let arrive: (m: { default: () => ReactElement }) => void = () => {}
    const Roles = lazy(() => new Promise<{ default: () => ReactElement }>((r) => { arrive = r }))
    render(
      <BrowserRouter>
        <Push />
        <Suspense fallback={<p>wait</p>}>
          <Routes>
            <Route path="/" element={<NativeWelcome />} />
            <Route path="/home" element={<p>home</p>} />
            <Route path="/opportunities" element={<Roles />} />
          </Routes>
        </Suspense>
      </BrowserRouter>,
    )
    await act(async () => {
      go('/opportunities')
      auth.current = { user: { id: 'u1' }, profile: { id: 'u1' }, profileStatus: 'loaded', loading: false }
      auth.notify()
      await Promise.resolve()
    })
    await act(async () => { arrive({ default: () => <p>roles</p> }); await Promise.resolve() })
    expect(window.location.pathname).toBe('/opportunities')
    expect(await screen.findByText('roles')).toBeInTheDocument()
  })

  it('still goes Home on a plain start', async () => {
    render(<BrowserRouter><Routes><Route path="/" element={<NativeWelcome />} /><Route path="/home" element={<p>home</p>} /></Routes></BrowserRouter>)
    await act(async () => {
      auth.current = { user: { id: 'u1' }, profile: { id: 'u1' }, profileStatus: 'loaded', loading: false }
      auth.notify()
    })
    expect(window.location.pathname).toBe('/home')
  })
})
