import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { BrowserRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

// Back from Settings returns to where the member was (UX lead, 2026-12-16).
// Sub-screens return by pushing /settings again, so one step back is not enough.
vi.mock('@/lib/supabase', () => ({ supabase: { from: vi.fn(), rpc: vi.fn(async () => ({ data: [], error: null })) } }))
const state = { user: { id: 'u1', email: 'x@hockia.test', app_metadata: {} }, profile: { id: 'u1', role: 'coach', full_name: 'Sam Lee', languages: [] }, signOut: vi.fn(), refreshProfile: vi.fn() }
vi.mock('@/lib/auth', () => ({ useAuthStore: (sel?: (s: unknown) => unknown) => (sel ? sel(state) : state) }))
vi.mock('@/hooks/usePushSubscription', () => ({ usePushSubscription: () => ({ isSupported: true, isSubscribed: true, isChecked: true, permission: 'granted', loading: false, subscribe: vi.fn(), unsubscribe: vi.fn() }) }))
vi.mock('@/hooks/useBlockedUsers', () => ({ useBlockedUsers: () => ({ blockedIds: new Set() }) }))
vi.mock('@/components/BlockedAccountsList', () => ({ default: () => null }))
vi.mock('@/components/DeleteAccountModal', () => ({ default: () => null }))
vi.mock('@/hooks/useFullMatchPrivacyNotice', () => ({ useFullMatchPrivacyNotice: () => ({ resolveNotice: vi.fn() }) }))

import SettingsMobile, { type SettingsSection } from '@/components/settings/SettingsMobile'

function Page({ to }: { to: string }) {
  const navigate = useNavigate()
  return <button onClick={() => navigate(to)}>open</button>
}
function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>
}
const section = (s: SettingsSection) => <SettingsMobile section={s} />
function open(path: string) {
  window.history.replaceState({ idx: 0, key: 'start' }, '', path)
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BrowserRouter>
        <Where />
        <Routes>
          <Route path="/home" element={<Page to="/settings#support" />} />
          <Route path="/media" element={<Page to="/settings/privacy" />} />
          <Route path="/dashboard/profile" element={<p>profile</p>} />
          <Route path="/settings" element={section('hub')} />
          <Route path="/settings/privacy" element={section('privacy')} />
          <Route path="/settings/notifications" element={section('notifications')} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>,
  )
}
const where = () => screen.getByTestId('where').textContent
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 60)) })
const tap = async (name: string | RegExp) => { fireEvent.click(screen.getAllByRole('button', { name })[0]); await settle() }

describe('Back from Settings', () => {
  beforeEach(() => { Element.prototype.scrollIntoView = vi.fn() })

  it('returns to where the member was, with the arrow alone', async () => {
    open('/home')
    await tap('open')
    expect(where()).toBe('/settings')
    expect(screen.getByRole('button', { name: 'Back' }).textContent).toBe('')
    await tap('Back')
    expect(where()).toBe('/home')
  })

  it('still does after visiting a sub-screen', async () => {
    open('/home')
    await tap('open')
    await tap(/^Privacy/)
    expect(where()).toBe('/settings/privacy')
    await tap('Back to Settings')
    expect(where()).toBe('/settings')
    await tap('Back')
    expect(where()).toBe('/home')
  })

  it('a sub-screen opened from elsewhere leads back there, not to an older visit', async () => {
    open('/home')
    await tap('open')
    await tap('Back')
    act(() => { window.history.pushState({ idx: 1, key: 'm' }, '', '/media'); window.dispatchEvent(new PopStateEvent('popstate', { state: { idx: 1, key: 'm' } })) })
    await settle()
    await tap('open')
    await tap('Back to Settings')
    await tap('Back')
    expect(where()).toBe('/media')
  })

  it('with nothing behind, lands on the profile', async () => {
    open('/settings')
    await settle()
    await tap('Back')
    expect(where()).toBe('/dashboard/profile')
  })
})
