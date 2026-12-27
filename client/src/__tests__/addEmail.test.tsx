/**
 * "Add your email" (founder 2026-12-25): members Apple signs in without an
 * email add one from Home or Settings, and it is confirmed from their inbox.
 */
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

type FakeUser = { id: string; email?: string; new_email?: string }
const state = vi.hoisted(() => ({
  store: { user: null as unknown, profile: null as unknown, setProfile: () => {}, setUser: (u: unknown) => { void u }, refreshProfile: async () => {} },
  updateUser: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  refreshSession: vi.fn<() => Promise<unknown>>(),
  tracked: [] as unknown[][],
}))

vi.mock('@/lib/supabase', () => ({ supabase: { rpc: vi.fn(async () => ({ data: null, error: null })), auth: { updateUser: (...a: unknown[]) => state.updateUser(...a), refreshSession: () => state.refreshSession() } } }))
vi.mock('@/lib/auth', () => ({ useAuthStore: Object.assign((sel: (s: unknown) => unknown) => sel(state.store), { getState: () => state.store }) }))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() } }))
vi.mock('@/lib/trackDbEvent', () => ({ trackDbEvent: (...a: unknown[]) => { state.tracked.push(a) } }))
vi.mock('@/lib/haptics', () => ({ hapticLight: vi.fn(), hapticSelection: vi.fn() }))
vi.mock('@/hooks/useWeeklyVisibility', () => ({ useWeeklyVisibility: () => ({ visibility: { views_7d: 0 }, loading: false }) }))
vi.mock('@/hooks/useOpportunitiesForYou', () => ({ useOpportunitiesForYou: () => ({ items: [], mode: 'none', loading: false }) }))
vi.mock('@/hooks/useMyApplications', () => ({ useMyApplications: () => ({ applications: [], loading: false }) }))
vi.mock('@/hooks/useRolesHealth', () => ({ useRolesHealth: () => ({ roles: [], totals: { pending: 0 }, loading: false }) }))
vi.mock('@/hooks/useScopedMatches', () => ({ useScopedMatches: () => ({ matches: [], loading: false }) }))
vi.mock('@/hooks/useMyPulse', () => ({ useMyPulse: () => ({ items: [], isLoading: false, markActionCompleted: vi.fn(), markDismissed: vi.fn() }) }))
vi.mock('@/hooks/useCoachPulseMode', () => ({ useCoachPulseMode: () => ['talent', vi.fn()] }))
vi.mock('@/hooks/useSearchAppearances', () => ({ useSearchAppearances: () => ({ summary: null }) }))

import { useNextStep } from '@/components/home/v1/useNextStep'
import AddEmailCard from '@/components/home/v1/AddEmailCard'
import AddEmailSheet from '@/components/settings/AddEmailSheet'
import { checkPendingEmail, sendEmailLink } from '@/lib/accountEmail'
import { useToastStore } from '@/lib/toast'

const user = (over: Partial<FakeUser> = {}): FakeUser => ({ id: 'u1', ...over })
const toasts = () => useToastStore.getState().toasts.map((x) => x.message)
const keys = () => renderHook(() => useNextStep()).result.current.steps.map((s) => s.key)

beforeEach(() => {
  localStorage.clear()
  useToastStore.setState({ toasts: [] })
  state.tracked.length = 0
  state.updateUser.mockReset().mockResolvedValue({ error: null })
  state.refreshSession.mockReset().mockResolvedValue({ data: { user: null } })
  state.store.user = user()
  state.store.profile = { id: 'u1', role: 'player', avatar_url: null, career_entry_count: 0, profile_completeness_pct: 100 }
})

describe('the card', () => {
  it('leads Activity for every role without an email, and never shows with one', () => {
    for (const role of ['player', 'coach', 'club', 'brand', 'umpire']) {
      state.store.profile = { id: 'u1', role, avatar_url: null }
      state.store.user = user()
      expect(keys()[0]).toBe('email')
      state.store.user = user({ email: 'a@b.co' })
      expect(keys()).not.toContain('email')
    }
  })

  it('is on Home only for a member without an email', () => {
    state.store.user = user({ email: 'a@b.co' })
    const { container } = render(<AddEmailCard />)
    expect(container.innerHTML).toBe('')
  })

  it('says to open the link while one is waiting', () => {
    state.store.user = user({ new_email: 'sofia@email.com' })
    render(<AddEmailCard />)
    expect(screen.getByTestId('home-add-email').textContent).toContain('Confirm your email')
    expect(screen.getByTestId('home-add-email').textContent).toContain('Open the link we sent to sofia@email.com.')
    expect(renderHook(() => useNextStep()).result.current.steps[0]).toMatchObject({ key: 'email', title: 'Confirm your email', cta: 'View' })
  })

  it('"Not now" takes it off Home and puts it last in Activity, also on the next visit', async () => {
    const { unmount } = render(<AddEmailCard />)
    fireEvent.click(screen.getByRole('button', { name: /Add your email/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Not now' }))
    expect(screen.queryByTestId('home-add-email')).toBeNull()
    unmount(); render(<AddEmailCard />)
    expect(screen.queryByTestId('home-add-email')).toBeNull()
    const k = keys()
    expect(k[0]).toBe('photo')
    expect(k[k.length - 1]).toBe('email')
  })
})

describe('sheet', () => {
  const open = (onNotNow = vi.fn(), onClose = vi.fn()) => { render(<AddEmailSheet open surface="home" onClose={onClose} onNotNow={onNotNow} />); return { onNotNow, onClose } }
  const submit = (address: string) => {
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: address } })
    fireEvent.click(screen.getByRole('button', { name: 'Send link' }))
  }

  it('sends the link, shows where, and never records the address', async () => {
    open()
    submit(' Sofia@Email.com ')
    expect(await screen.findByText('Check your inbox')).toBeTruthy()
    expect(screen.getByText('sofia@email.com')).toBeTruthy()
    expect(state.updateUser.mock.calls[0]?.[0]).toEqual({ email: 'sofia@email.com', data: { ui_language: 'en' } })
    expect((state.updateUser.mock.calls[0]?.[1] as { emailRedirectTo: string }).emailRedirectTo).toMatch(/\/auth\/callback\?link=email$/)
    expect(state.tracked).toEqual([['account_email_link_sent', 'profile', undefined, { surface: 'home' }]])
    fireEvent.click(screen.getByRole('button', { name: 'Use another email' }))
    expect(screen.getByLabelText('Email')).toBeTruthy()
  })

  it.each([
    [{ code: 'email_exists' }, 'sofia@email.com', /already has a Hockia account/],
    [{ code: 'over_email_send_rate_limit' }, 'sofia@email.com', /Wait a minute/],
    [{ code: 'unexpected_failure' }, 'sofia@email.com', /Couldn’t send the link/],
    [null, 'sofia', /Enter an email like/],
  ])('explains a refusal and keeps what was typed (%o)', async (error, address, text) => {
    state.updateUser.mockResolvedValue({ error })
    open()
    submit(address)
    expect((await screen.findByRole('alert')).textContent).toMatch(text)
    expect((screen.getByLabelText('Email') as HTMLInputElement).value).toBe(address)
    expect(state.tracked).toEqual([])
  })

  it('opens on "Check your inbox" while a link is waiting', () => {
    state.store.user = user({ new_email: 'sofia@email.com' })
    open()
    expect(screen.getByText('Check your inbox')).toBeTruthy()
  })

  it('sends it again to the same address, and says to wait when asked too soon', async () => {
    state.store.user = user({ new_email: 'sofia@email.com' })
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Send again' }))
    expect((await screen.findByRole('status')).textContent).toBe('Link sent')
    expect(state.updateUser.mock.calls[0]?.[0]).toMatchObject({ email: 'sofia@email.com' })
    state.updateUser.mockResolvedValue({ error: { code: 'over_email_send_rate_limit' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send again' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/Wait a minute/)
    expect(screen.queryByText('Link sent')).toBeNull()
    expect(toasts()).toEqual([])
  })
})

describe('after the link is opened somewhere else', () => {
  it('takes the confirmed email, once, and refreshes the profile', async () => {
    state.store.user = user({ new_email: 'sofia@email.com' })
    const setUser = vi.fn(); const refreshProfile = vi.fn(async () => {})
    Object.assign(state.store, { setUser, refreshProfile })
    const confirmed = user({ email: 'sofia@email.com' })
    state.refreshSession.mockResolvedValue({ data: { user: confirmed } })
    await act(async () => { await Promise.all([checkPendingEmail(), checkPendingEmail()]) })
    expect(state.refreshSession).toHaveBeenCalledTimes(1)
    expect(setUser).toHaveBeenCalledExactlyOnceWith(confirmed)
    await waitFor(() => expect(refreshProfile).toHaveBeenCalled())
    expect(toasts()).toEqual(['Email confirmed'])
  })

  it('asks nothing when no link is waiting', async () => {
    await checkPendingEmail()
    state.store.user = user({ email: 'a@b.co', new_email: 'c@d.co' })
    await checkPendingEmail()
    expect(state.refreshSession).not.toHaveBeenCalled()
  })

  it('a dropped connection is a failure to send, not a crash', async () => {
    state.updateUser.mockRejectedValue(new Error('offline'))
    expect(await sendEmailLink('a@b.co')).toBe('failed')
  })
})
