/**
 * Phone Settings is shared by every role. Player-only rows (availability,
 * "Looking for", date of birth, languages, My
 * applications / New roles) must not show for a club; the full-match setting is
 * players-only (Phase 1 step 3) — a club flipping
 * "Open to opportunities" here used to drive its Recruiting pill.
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, it, expect, vi, beforeEach } from 'vitest'

type P = { id: string; role: string; full_name: string; date_of_birth: string | null; languages: string[]; avatar_url: null }
let profile: P
const authState = () => ({
  user: { id: profile.id, email: 'x@hockia.test', app_metadata: { provider: 'email' } },
  profile,
  signOut: vi.fn(),
  refreshProfile: vi.fn(),
})

vi.mock('@/lib/supabase', () => ({ supabase: { from: vi.fn(), rpc: vi.fn(async () => ({ data: [], error: null })) } }))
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

const native = vi.hoisted(() => ({ on: false }))
vi.mock('@capacitor/core', async (orig) => {
  const actual = await orig<typeof import('@capacitor/core')>()
  return { ...actual, Capacitor: { ...actual.Capacitor, isNativePlatform: () => native.on, getPlatform: () => (native.on ? 'ios' : 'web') } }
})

import { onOpenCookieChoice } from '@/lib/cookieConsent'
import SettingsMobile, { type SettingsSection } from '@/components/settings/SettingsMobile'

const as = (role: string) => {
  profile = { id: 'u1', role, full_name: 'Someone', date_of_birth: '1995-04-02', languages: ['English', 'Spanish'], avatar_url: null }
}
const renderAt = (section: SettingsSection) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><SettingsMobile section={section} /></MemoryRouter>
  </QueryClientProvider>,
)

describe('SettingsMobile · hub', () => {
  beforeEach(() => as('player'))

  it('a player keeps availability, date of birth and languages', () => {
    renderAt('hub')
    expect(screen.getByText('Open to play')).toBeTruthy()
    expect(screen.getByText('Open to opportunities')).toBeTruthy()
    expect(screen.getByText('Looking for')).toBeTruthy()
    expect(screen.getByText('Date of birth')).toBeTruthy()
    // The note about age sits right under it.
    expect(screen.getByText('Languages').compareDocumentPosition(screen.getByText('Date of birth')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText('Languages')).toBeTruthy()
    expect(screen.queryByText('Club & league')).toBeNull()
  })

  it('a player’s Open to play row opens the Open to play screen (no inline switch)', () => {
    renderAt('hub')
    expect(screen.queryByRole('switch', { name: 'Open to play' })).toBeNull()
    expect(screen.getByRole('button', { name: /Open to play/ })).toBeTruthy()
  })

  it('a coach keeps availability, as Open to coach', () => {
    as('coach')
    renderAt('hub')
    expect(screen.getByText('Open to coach')).toBeTruthy()
    expect(screen.queryByText('Open to play')).toBeNull()
  })

  it('a club sees none of the player rows, and gets Club & league', () => {
    as('club')
    renderAt('hub')
    for (const t of ['Open to play', 'Open to opportunities', 'Looking for', 'Date of birth', 'Languages', 'Clubs & coaches']) {
      expect(screen.queryByText(t)).toBeNull()
    }
    expect(screen.getByText('Club & league')).toBeTruthy()
    expect(screen.getByText('Squad & invites')).toBeTruthy()
    expect(screen.getByText('Email & sign-in')).toBeTruthy()
  })
})

describe('SettingsMobile · cookies', () => {
  beforeEach(() => { as('player'); native.on = false })

  it('on the web a Cookies row next to the Privacy policy opens the cookie question', () => {
    const opened = vi.fn()
    const stop = onOpenCookieChoice(opened)
    renderAt('hub')
    fireEvent.click(screen.getByRole('button', { name: /Terms & privacy policy/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Cookies' }))
    expect(opened).toHaveBeenCalledTimes(1)
    stop()
  })

  it('the apps have no cookie question, so no row', () => {
    native.on = true
    renderAt('hub')
    fireEvent.click(screen.getByRole('button', { name: /Terms & privacy policy/ }))
    expect(screen.getByRole('button', { name: 'Privacy policy' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Cookies' })).toBeNull()
  })
})

describe('SettingsMobile · notifications and privacy', () => {
  it('a club gets no My applications / New opportunities', () => {
    as('club')
    renderAt('notifications')
    expect(screen.queryByText('My applications')).toBeNull()
    expect(screen.queryByText('New opportunities')).toBeNull()
    expect(screen.getByText('Messages')).toBeTruthy()
  })

  it('a player keeps them', () => {
    as('player')
    renderAt('notifications')
    expect(screen.getByText('My applications')).toBeTruthy()
    expect(screen.getByText('New opportunities')).toBeTruthy()
  })

  it('the full-match setting is for players only (hidden for clubs and coaches)', () => {
    as('club')
    const club = renderAt('privacy')
    expect(screen.queryByText('Who can watch your full matches')).toBeNull()
    expect(screen.getByText('Browse anonymously')).toBeTruthy()
    club.unmount()
    as('coach')
    const coach = renderAt('privacy')
    expect(screen.queryByText('Who can watch your full matches')).toBeNull()
    coach.unmount()
    as('player')
    renderAt('privacy')
    expect(screen.getByText('Who can watch your full matches')).toBeTruthy()
  })
})
