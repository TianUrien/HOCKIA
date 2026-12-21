/**
 * Founder 2026-12-21: Hockia's own statistics follow the cookie answer too, and
 * the answer can be changed later. What members see because of each other ("who
 * viewed you", opportunity views, campaign results) keeps working.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  native: false,
  session: null as object | null,
  rpc: vi.fn<(name: string, args?: Record<string, unknown>) => Promise<{ error: null }>>(() => Promise.resolve({ error: null })),
}))
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => m.native, getPlatform: () => (m.native ? 'ios' : 'web') } }))
vi.mock('@/lib/supabase', () => ({
  supabase: { rpc: m.rpc, auth: { getSession: () => Promise.resolve({ data: { session: m.session } }) } },
}))
vi.mock('@/lib/posthog', () => ({ initPostHog: vi.fn(), stopPostHog: vi.fn(), phCapture: vi.fn() }))

import CookieConsent from '@/components/CookieConsent'
import CookieChoiceButton from '@/components/CookieChoiceButton'
import { saveConsent } from '@/lib/cookieConsent'
import { markWallIntent, trackDbEvent } from '@/lib/trackDbEvent'
import { getAttributionSnapshot, recordEntryTouch, submitSignupAttribution } from '@/lib/attribution'
import { getGuardId } from '@/lib/analyticsIdentity'
import { stopPostHog } from '@/lib/posthog'

const sent = () => m.rpc.mock.calls.filter(([name]) => name === 'track_event').map(([, args]) => args as Record<string, unknown>)
const KEY = 'hockia-cookie-consent'

beforeEach(() => {
  m.native = false
  m.session = null
  saveConsent('declined') // drops anything an earlier test left waiting
  localStorage.clear()
  sessionStorage.clear()
  m.rpc.mockClear()
})

describe('own statistics follow the cookie answer', () => {
  it('waits in memory for the answer, then sends it after a yes', () => {
    trackDbEvent('page_view', undefined, undefined, { path: '/' })
    recordEntryTouch()
    markWallIntent('message')
    expect(m.rpc).not.toHaveBeenCalled()
    expect(localStorage).toHaveLength(0)
    expect(sessionStorage).toHaveLength(0)

    saveConsent('accepted')
    expect(sent().map((e) => e.p_event_name)).toEqual(['page_view'])
    expect((sent()[0].p_properties as Record<string, unknown>).anonymous_id).toBeTruthy()
  })

  it('sends nothing after a no, not even how the person arrived', () => {
    trackDbEvent('page_view')
    saveConsent('declined')
    trackDbEvent('session_start')
    submitSignupAttribution('user-1')
    expect(getAttributionSnapshot()).toBeNull()
    expect(m.rpc).not.toHaveBeenCalled()
    expect(sessionStorage).toHaveLength(0)
    expect(Object.keys(localStorage)).toEqual([KEY])
  })

  it('a change of mind stops it and removes what was stored', () => {
    saveConsent('accepted')
    trackDbEvent('page_view')
    recordEntryTouch()
    document.cookie = '_ga=GA1.1.1; path=/'
    expect(localStorage.getItem('hockia_anon_id')).toBeTruthy()
    m.rpc.mockClear()

    saveConsent('declined')
    trackDbEvent('page_view')
    expect(m.rpc).not.toHaveBeenCalled()
    expect(Object.keys(localStorage)).toEqual([KEY])
    expect(document.cookie).not.toContain('_ga')
  })

  it('what other members are shown keeps working, without anything that identifies the browser', async () => {
    saveConsent('declined')
    m.session = { user: { id: 'u1' } }
    trackDbEvent('profile_view', 'profile', 'p1', { viewed_role: 'player' })
    await waitFor(() => expect(sent()).toHaveLength(1))
    expect(sent()[0]).toMatchObject({ p_event_name: 'profile_view', p_entity_id: 'p1', p_properties: { viewed_role: 'player' } })
    expect(Object.keys(sent()[0].p_properties as object)).toEqual(['viewed_role'])
  })

  it('a signed-out visitor who has not accepted is not recorded there either', async () => {
    trackDbEvent('profile_view', 'profile', 'p1')
    await Promise.resolve()
    await Promise.resolve()
    expect(m.rpc).not.toHaveBeenCalled()
  })

  it('native apps have no cookie question and measure as before', () => {
    m.native = true
    trackDbEvent('page_view')
    expect(sent()).toHaveLength(1)
    expect(sessionStorage.getItem('hockia_anon_id')).toBeTruthy()
  })

  it('the sign-in guard keeps one id per tab, separate from statistics', () => {
    saveConsent('declined')
    expect(getGuardId()).toBe(getGuardId())
    expect(sessionStorage.getItem('hockia_anon_id')).toBeNull()
  })
})

describe('changing the answer later', () => {
  const page = (path = '/') => render(
    <MemoryRouter initialEntries={[path]}>
      <CookieConsent />
      <CookieChoiceButton>Cookies</CookieChoiceButton>
    </MemoryRouter>,
  )

  it('opens the question again with the current answer and applies the new one', () => {
    localStorage.setItem(KEY, 'accepted')
    page()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cookies' }))
    expect(screen.getByText('Your current answer: accepted.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Decline' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(localStorage.getItem(KEY)).toBe('declined')
    expect(stopPostHog).toHaveBeenCalled()
  })

  it('can be closed without changing anything', () => {
    localStorage.setItem(KEY, 'declined')
    page('/privacy-policy')
    fireEvent.click(screen.getByRole('button', { name: 'Cookies' }))
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cookies' }))
    fireEvent.click(screen.getByRole('button', { name: 'Close without changing' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(localStorage.getItem(KEY)).toBe('declined')
  })

  it('the link does not exist in the native apps', () => {
    m.native = true
    page()
    expect(screen.queryByRole('button', { name: 'Cookies' })).not.toBeInTheDocument()
  })
})
