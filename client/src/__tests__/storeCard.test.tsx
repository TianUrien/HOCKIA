/**
 * The install card on phones and tablets (founder 2026-12-21): a member on the
 * web is sent to their store. Who sees it, where it goes, when it comes back.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  user: { id: 'u-1' } as { id: string } | null,
  native: false,
  from: vi.fn(),
  trackCtaClick: vi.fn(),
}))
vi.mock('@/lib/supabase', () => ({ supabase: { from: mocks.from } }))
vi.mock('@/lib/auth', () => {
  const useAuthStore = (sel: (s: { user: typeof mocks.user }) => unknown) => sel({ user: mocks.user })
  useAuthStore.getState = () => ({ user: mocks.user })
  return { useAuthStore }
})
vi.mock('@/lib/analytics', () => ({ trackCtaClick: mocks.trackCtaClick, trackPwaInstall: vi.fn(), trackPwaInstallDismiss: vi.fn() }))
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => mocks.native } }))

import InstallPrompt from '@/components/InstallPrompt'
import { APP_STORE_URL, PLAY_STORE_URL } from '@/lib/shortLinks'
import { __resetAppSessionForTests } from '@/lib/overlaySequence'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Version/19.0 Mobile/15E148 Safari/604.1'
const IPHONE_CHROME = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 CriOS/140.0 Mobile/15E148 Safari/604.1'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/19.0 Safari/605.1.15'
const ANDROID = 'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36'
const DAY = 24 * 60 * 60 * 1000

function device(userAgent: string, maxTouchPoints = 5, standalone = false) {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent)
  Object.defineProperty(navigator, 'maxTouchPoints', { value: maxTouchPoints, configurable: true })
  Object.defineProperty(navigator, 'standalone', { value: standalone, configurable: true })
}
const show = (path = '/home') => render(<MemoryRouter initialEntries={[path]}><InstallPrompt /></MemoryRouter>)
const card = () => screen.queryByTestId('store-card')

function offerInstall() {
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt: () => Promise.resolve(), userChoice: Promise.resolve({ outcome: 'dismissed', platform: '' }), platforms: [] })
  act(() => { window.dispatchEvent(event) })
  return event
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  __resetAppSessionForTests()
  localStorage.setItem('hockia-first-app-session', 'an-earlier-session')
  mocks.user = { id: 'u-1' }
  mocks.native = false
  mocks.from.mockReset()
  mocks.trackCtaClick.mockReset()
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('where the card goes', () => {
  it.each([
    ['iPhone, Safari', IPHONE, 5, APP_STORE_URL, 'Free on the App Store'],
    ['iPhone, Chrome', IPHONE_CHROME, 5, APP_STORE_URL, 'Free on the App Store'],
    ['iPad, which says it is a Mac', MAC, 5, APP_STORE_URL, 'Free on the App Store'],
    ['Android', ANDROID, 5, PLAY_STORE_URL, 'Free on Google Play'],
  ])('%s', (_name, ua, touch, url, line) => {
    device(ua, touch)
    show()
    expect(card()).toHaveTextContent(line)
    expect(screen.getByRole('link', { name: /^Get the Hockia app on/ })).toHaveAttribute('href', url)
  })

  it('a computer keeps the browser install, and only when the browser offers it', () => {
    device(MAC, 0)
    show()
    expect(screen.queryByText('Install Hockia')).not.toBeInTheDocument()
    offerInstall()
    expect(card()).not.toBeInTheDocument()
    expect(screen.getByText('Install Hockia')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /install app/i })).toBeInTheDocument()
  })

  it('on Android the browser prompt stays quiet and does not change the card', () => {
    device(ANDROID)
    show()
    expect(offerInstall().defaultPrevented).toBe(true)
    expect(card()).toBeInTheDocument()
    expect(screen.queryByText('Install Hockia')).not.toBeInTheDocument()
  })
})

describe('who does not see it', () => {
  it.each([
    ['a visitor', () => { mocks.user = null }, '/home'],
    ['the native app', () => { mocks.native = true }, '/home'],
    ['the web app opened from the home screen', () => device(IPHONE, 5, true), '/home'],
    ['the applicant review', () => {}, '/dashboard/opportunities/r1/applicants/a1'],
    ['Post role', () => {}, '/dashboard/opportunities/new'],
    ['editing a role', () => {}, '/dashboard/opportunities/r1/edit'],
    ['the first visit', () => localStorage.removeItem('hockia-first-app-session'), '/home'],
  ])('%s', (_name, setUp, path) => {
    device(IPHONE)
    // An install already recorded, so this test stays about the card.
    localStorage.setItem('pwa-install-tracked-v2', '1')
    setUp()
    show(path)
    expect(card()).not.toBeInTheDocument()
    expect(localStorage.getItem('pwa-install-visible')).toBeNull()
  })

  it('blocked storage does not break the page', () => {
    device(IPHONE)
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    expect(() => show()).not.toThrow()
  })
})

describe('when it comes back', () => {
  it('after "Get" it does not, and nothing is recorded as an install', async () => {
    device(IPHONE)
    const first = show()
    fireEvent.click(screen.getByRole('link', { name: /^Get/ }))
    await waitFor(() => expect(card()).not.toBeInTheDocument())
    expect(mocks.trackCtaClick).toHaveBeenCalledWith('app_store_ios', 'install_card')
    expect(mocks.from).not.toHaveBeenCalled()
    first.unmount()

    vi.useFakeTimers({ now: Date.now() + 60 * DAY })
    show()
    expect(card()).not.toBeInTheDocument()
  })

  it('after Dismiss it stays away for 7 days', () => {
    device(ANDROID)
    const start = Date.now()
    const first = show()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(card()).not.toBeInTheDocument()
    first.unmount()

    vi.useFakeTimers({ now: start + 6 * DAY })
    const second = show()
    expect(card()).not.toBeInTheDocument()
    second.unmount()

    vi.setSystemTime(start + 8 * DAY)
    show()
    expect(card()).toBeInTheDocument()
  })
})
