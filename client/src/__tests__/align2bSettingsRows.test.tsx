/**
 * Settings (Figma 45:404 / 254:753 / 254:1000): menu rows with an icon tile,
 * value and chevron; "Sign out" is a menu row; "Delete account" is a small
 * Destructive button, last; Notifications keeps Push | Email and its footer.
 */
import { act, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: vi.fn(),
    rpc: vi.fn(() => Promise.resolve({ data: [], error: null })),
    functions: { invoke: vi.fn() },
    auth: {
      getSession: vi.fn(() => Promise.resolve({ data: { session: null }, error: null })),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
  },
  AUTH_STORAGE_KEY: 'hockia-auth',
  SUPABASE_URL: 'https://test.supabase.local',
  SUPABASE_ANON_KEY: 'test-anon-key',
}))

const authState = () => ({
  user: { id: 'u1', email: 'x@hockia.test', app_metadata: { provider: 'google' } },
  profile: { id: 'u1', role: 'player', full_name: 'Valentina Turienzo', date_of_birth: '2000-03-12', languages: [], avatar_url: null, full_match_visibility: 'recruiters' },
  signOut: vi.fn(),
  refreshProfile: vi.fn(),
})
vi.mock('@/lib/auth', () => ({
  useAuthStore: (sel?: (s: ReturnType<typeof authState>) => unknown) => (sel ? sel(authState()) : authState()),
}))
vi.mock('@/lib/toast', () => ({ useToastStore: (sel: (s: { addToast: () => void }) => unknown) => sel({ addToast: vi.fn() }) }))
vi.mock('@/hooks/usePushSubscription', () => ({
  usePushSubscription: () => ({ isSupported: true, isSubscribed: true, isChecked: true, permission: 'granted', loading: false, subscribe: vi.fn(), unsubscribe: vi.fn() }),
}))
vi.mock('@/hooks/useBlockedUsers', () => ({ useBlockedUsers: () => ({ blockedIds: new Set() }) }))
vi.mock('@/components/BlockedAccountsList', () => ({ default: () => null }))
vi.mock('@/components/DeleteAccountModal', () => ({ default: () => null }))
vi.mock('@/lib/analytics', () => ({ trackPushSubscribe: vi.fn(), trackPushUnsubscribe: vi.fn() }))
vi.mock('@/hooks/useFullMatchPrivacyNotice', () => ({ useFullMatchPrivacyNotice: () => ({ resolveNotice: vi.fn() }) }))

import SettingsMobile, { type SettingsSection } from '@/components/settings/SettingsMobile'
import { tabBarHidden, useNavChrome } from '@/lib/navChrome'

const renderAt = (section: SettingsSection) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><SettingsMobile section={section} /></MemoryRouter>
  </QueryClientProvider>,
)
const rowOf = (title: string) => screen.getByText(title).closest('button, div.flex') as HTMLElement

describe('Settings · hub rows', () => {
  it('large title with Back, the arrow alone', () => {
    renderAt('hub')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Settings')
    expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy()
  })

  it('navigation rows carry an icon tile, a value and a chevron', () => {
    renderAt('hub')
    const notifications = rowOf('Notifications')
    expect(notifications.tagName).toBe('BUTTON')
    expect(notifications.textContent).toContain('Per type')
    expect(notifications.querySelector('.rounded-tile')).not.toBeNull()
    expect(notifications.querySelector('svg.lucide-chevron-right')).not.toBeNull()
    const privacy = rowOf('Privacy')
    expect(privacy.textContent).toContain('Clubs & coaches')
    expect(privacy.querySelector('.rounded-tile')).not.toBeNull()
    // The interface language switch is back as its own group (Spanish beta, 2026-11-16); "Languages" spoken stays.
    expect(screen.getByText('Language')).toBeTruthy()
    expect(screen.getByTestId('language-switch')).toBeTruthy()
    const account = rowOf('Email & sign-in')
    expect(account.textContent).toContain('Google')
    expect(account.querySelector('svg.lucide-chevron-right')).not.toBeNull()
  })

  it('"Sign out" is a plain menu row', () => {
    renderAt('hub')
    const signOut = screen.getByRole('button', { name: 'Sign out' })
    expect(signOut.className).toContain('min-h-[50px]')
    expect(signOut.className).not.toMatch(/bg-status-danger|text-red/)
  })

  it('"Delete account" is a small Destructive button and comes last', () => {
    renderAt('hub')
    const del = screen.getByTestId('settings-delete-account')
    expect(del.textContent).toBe('Delete account')
    expect(del.className).toContain('bg-status-danger-soft')
    expect(del.className).toContain('text-status-danger')
    expect(del.className).toContain('h-9')
    const buttons = screen.getAllByRole('button')
    expect(buttons[buttons.length - 1]).toBe(del)
  })
})

describe('Settings · notifications and privacy rows', () => {
  it('"Tell me about" keeps Push | Email switches and the footer', () => {
    renderAt('notifications')
    expect(screen.getByText('Push')).toBeTruthy()
    expect(screen.getByText('Email')).toBeTruthy()
    expect(screen.getByRole('switch', { name: 'Messages, push' })).toBeTruthy()
    expect(screen.getByRole('switch', { name: 'Messages, email' })).toBeTruthy()
    expect(screen.getByText(/Push and Email move together for now\. Each type has one setting\./)).toBeTruthy()
  })

  it('privacy: one-switch rows, the full-match radio list and Blocked members "None"', () => {
    renderAt('privacy')
    expect(screen.getByRole('switch', { name: 'Browse anonymously' })).toBeTruthy()
    expect(screen.getAllByRole('radio')).toHaveLength(2)
    const blocked = rowOf('Blocked members')
    expect(blocked.textContent).toContain('None')
    expect(blocked.querySelector('svg.lucide-chevron-right')).not.toBeNull()
  })
})

// Fault 63 (founder, 2026-12-22): Settings is a place to do one thing and come
// back, so it has no tab bar, leaves no room for one, and keeps its name on scroll.
describe('Settings · no tab bar, and the title stays', () => {
  it('the bar is gone while a Settings screen is up and back when it leaves', () => {
    expect(tabBarHidden(useNavChrome.getState())).toBe(false)
    const hub = renderAt('hub')
    expect(tabBarHidden(useNavChrome.getState())).toBe(true)
    hub.unmount()
    expect(tabBarHidden(useNavChrome.getState())).toBe(false)
    const inner = renderAt('notifications')
    expect(tabBarHidden(useNavChrome.getState())).toBe(true)
    inner.unmount()
    expect(tabBarHidden(useNavChrome.getState())).toBe(false)
  })

  it('every route under /settings hides the bar, and nothing else that starts the same', () => {
    const nav = readFileSync(resolve(__dirname, '../components/MobileBottomNav.tsx'), 'utf8')
    const rule = /\/\^\\\/settings\(\\\/\|\$\)\//.exec(nav)
    expect(rule).not.toBeNull()
    const under = /^\/settings(\/|$)/
    for (const path of ['/settings', '/settings/notifications', '/settings/privacy', '/settings/blocked', '/settings/account', '/settings/brand-partnerships']) expect(under.test(path)).toBe(true)
    for (const path of ['/settingsx', '/home', '/admin/settings']) expect(under.test(path)).toBe(false)
  })

  it('no room is left for the bar under the last row', () => {
    renderAt('hub')
    const screenBox = screen.getByTestId('settings-settings')
    expect(screenBox.className).not.toContain('pb-28')
    expect(screenBox.className).toContain('safe-area-inset-bottom')
  })

  it('once the large title is under the top bar, the bar carries it with a hairline; back at the top it goes', () => {
    let fire: (hit: boolean) => void = () => {}
    const original = globalThis.IntersectionObserver
    globalThis.IntersectionObserver = class { constructor(cb: (e: Array<{ isIntersecting: boolean }>) => void) { fire = (hit) => cb([{ isIntersecting: hit }]) } observe() {} disconnect() {} unobserve() {} takeRecords() { return [] } } as never
    try {
      renderAt('notifications')
      const bar = screen.getByTestId('settings-notifications').querySelector('[data-compact]') as HTMLElement
      expect(bar.getAttribute('data-compact')).toBe('false')
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
      act(() => fire(false))
      expect(bar.getAttribute('data-compact')).toBe('true')
      expect(bar.className).toContain('border-line')
      expect(bar.querySelector('h1')?.textContent).toBe('Notifications')
      act(() => fire(true))
      expect(bar.getAttribute('data-compact')).toBe('false')
      expect(bar.querySelector('h1')).toBeNull()
    } finally { globalThis.IntersectionObserver = original }
  })
})
