/**
 * Fault 71: Hockia AI asks before it sends anything.
 * The setup file runs every other test as a member who already allowed it;
 * this file uses the real rule.
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import i18n from '@/i18n'
import es from '@/locales/es/hockiaAi.json'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

vi.unmock('@/lib/aiConsent')

const m = vi.hoisted(() => ({ userId: 'member-1' as string | null, invoke: vi.fn(() => Promise.resolve({ data: { ok: true }, error: null })) }))
vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke: m.invoke } } }))
vi.mock('@/lib/auth', () => {
  const state = () => ({ user: m.userId ? { id: m.userId } : null, profile: null })
  return { useAuthStore: Object.assign((sel?: (s: unknown) => unknown) => (sel ? sel(state()) : state()), { getState: state }) }
})
vi.mock('@/lib/outboundLink', () => ({ openOutbound: vi.fn(() => Promise.resolve()) }))

import { AI_PROVIDERS, AiConsentDeclined, aiInvoke, ensureAiConsent, hasAiConsent, setAiConsent } from '@/lib/aiConsent'
import { AiConsentButton } from '@/components/hockiaAi/AiConsentButton'
import { openOutbound } from '@/lib/outboundLink'

const sheet = () => screen.findByTestId('ai-consent-sheet')
const gone = () => waitFor(() => expect(screen.queryByTestId('ai-consent-sheet')).toBeNull(), { timeout: 3000 })

beforeEach(async () => {
  localStorage.clear()
  m.userId = 'member-1'
  m.invoke.mockClear()
  await act(async () => { await i18n.changeLanguage('en') })
})

// A sheet that was answered slides out, then its host goes: wait for that before the next test.
afterEach(async () => {
  await gone()
  // Unmounting the sheet's own root leaves React one scheduled task. Let it
  // run while the DOM still exists; after the last test it would otherwise
  // fire once jsdom is gone ("window is not defined", seen on CI 2026-12-23).
  await act(async () => { await new Promise((r) => setTimeout(r, 30)) })
})

// The sheet and its bottom sheet keep short timers of their own (slide out,
// focus return). On a slow CI runner 30 ms after each test was not always
// enough for the last of them: wait once more, generously, before the file's
// DOM is torn down. Seen twice on main, 2026-12-23, with every test green.
afterAll(async () => {
  await act(async () => { await new Promise((r) => setTimeout(r, 1200)) })
})

describe('the rule', () => {
  it('names the one provider used in production', () => {
    expect(AI_PROVIDERS).toBe('Anthropic')
  })

  it('nothing is sent before Allow: the call waits for the sheet', async () => {
    let done = false
    const call = aiInvoke('profile-builder', { body: { text: 'my cv' } }).then((r) => { done = true; return r })
    await sheet()
    expect(m.invoke).not.toHaveBeenCalled()
    expect(done).toBe(false)
    await act(async () => { fireEvent.click(screen.getByTestId('ai-consent-allow')) })
    const res = await call
    expect(m.invoke).toHaveBeenCalledTimes(1)
    expect(m.invoke).toHaveBeenCalledWith('profile-builder', { body: { text: 'my cv' } })
    expect(res.error).toBeNull()
    expect(hasAiConsent()).toBe(true)
  })

  it('Not now sends nothing and is asked again at the next send', async () => {
    const first = aiInvoke('post-draft', { body: { note: 'we won' } })
    await sheet()
    await act(async () => { fireEvent.click(screen.getByTestId('ai-consent-not-now')) })
    const res = await first
    expect(res.error).toBeInstanceOf(AiConsentDeclined)
    expect(m.invoke).not.toHaveBeenCalled()
    expect(hasAiConsent()).toBe(false)
    await gone()

    const second = ensureAiConsent()
    await sheet()
    await act(async () => { fireEvent.click(screen.getByTestId('ai-consent-allow')) })
    expect(await second).toBe(true)
  })

  it('once allowed it never asks again on this device, and sends at once', async () => {
    setAiConsent(true)
    await aiInvoke('profile-bio', { body: {} })
    expect(screen.queryByTestId('ai-consent-sheet')).toBeNull()
    expect(m.invoke).toHaveBeenCalledTimes(1)
  })

  it('the answer belongs to the member: another member on the same device is asked', async () => {
    setAiConsent(true)
    m.userId = 'member-2'
    expect(hasAiConsent()).toBe(false)
    m.userId = 'member-1'
    expect(hasAiConsent()).toBe(true)
  })

  it('two sends at the same moment share one sheet', async () => {
    const a = ensureAiConsent(); const b = ensureAiConsent()
    await sheet()
    expect(screen.getAllByTestId('ai-consent-sheet')).toHaveLength(1)
    await act(async () => { fireEvent.click(screen.getByTestId('ai-consent-allow')) })
    expect(await Promise.all([a, b])).toEqual([true, true])
  })

  it('signed out: nothing is asked and nothing is sent', async () => {
    m.userId = null
    const res = await aiInvoke('post-draft', { body: {} })
    expect(res.error).toBeInstanceOf(AiConsentDeclined)
    expect(screen.queryByTestId('ai-consent-sheet')).toBeNull()
    expect(m.invoke).not.toHaveBeenCalled()
  })

  it('turned off in Settings: asked again', async () => {
    setAiConsent(true)
    setAiConsent(false)
    const p = ensureAiConsent()
    await sheet()
    await act(async () => { fireEvent.click(screen.getByTestId('ai-consent-not-now')) })
    expect(await p).toBe(false)
  })
})

describe('the sheet', () => {
  it('says where the data goes, in English, with nothing preselected', async () => {
    const p = ensureAiConsent()
    const el = await sheet()
    expect(el).toHaveTextContent('Before Hockia AI answers')
    expect(el).toHaveTextContent('Hockia AI uses technology from Anthropic. To answer you, we send it what you write or attach, like your CV or photos, and the profile and opportunity details needed.')
    expect(el).toHaveTextContent('You check everything before it goes on your profile.')
    expect(screen.getByTestId('ai-consent-allow')).toHaveTextContent('Allow and continue')
    expect(screen.getByTestId('ai-consent-not-now')).toHaveTextContent('Not now')
    // Focus is on the sheet, not on a button.
    expect(document.activeElement).not.toBe(screen.getByTestId('ai-consent-allow'))
    await act(async () => { fireEvent.click(screen.getByTestId('ai-consent-not-now')) })
    await p
  })

  it('in Spanish', async () => {
    i18n.addResourceBundle('es', 'hockiaAi', es, true, true)
    await act(async () => { await i18n.changeLanguage('es') })
    const p = ensureAiConsent()
    const el = await sheet()
    expect(el).toHaveTextContent('Antes de que Hockia AI responda')
    expect(el).toHaveTextContent('Hockia AI usa tecnología de Anthropic. Para responderte, le enviamos lo que escribes o adjuntas')
    expect(screen.getByTestId('ai-consent-allow')).toHaveTextContent('Permitir y continuar')
    expect(screen.getByTestId('ai-consent-not-now')).toHaveTextContent('Ahora no')
    await act(async () => { fireEvent.click(screen.getByTestId('ai-consent-not-now')) })
    await p
  })

  it('the privacy policy opens outside and the question stays', async () => {
    const p = ensureAiConsent()
    await sheet()
    fireEvent.click(screen.getByTestId('ai-consent-privacy'))
    expect(openOutbound).toHaveBeenCalledWith('https://inhockia.com/privacy-policy')
    expect(screen.getByTestId('ai-consent-sheet')).toBeInTheDocument()
    await act(async () => { fireEvent.click(screen.getByTestId('ai-consent-not-now')) })
    await p
  })

  it('Escape is Not now', async () => {
    const p = ensureAiConsent()
    await sheet()
    await act(async () => { fireEvent.keyDown(document, { key: 'Escape' }) })
    expect(await p).toBe(false)
  })
})

describe('where Hockia AI used to run by itself', () => {
  it('the button asks, and Allow runs it at once', async () => {
    const onAllowed = vi.fn()
    render(<AiConsentButton kind="write" onAllowed={onAllowed} />)
    expect(screen.getByTestId('ai-consent-button')).toHaveTextContent('Write it with Hockia AI')
    fireEvent.click(screen.getByTestId('ai-consent-button'))
    await sheet()
    expect(onAllowed).not.toHaveBeenCalled()
    await act(async () => { fireEvent.click(screen.getByTestId('ai-consent-allow')) })
    await waitFor(() => expect(onAllowed).toHaveBeenCalledTimes(1))
  })

  it('Not now leaves it alone', async () => {
    const onAllowed = vi.fn()
    render(<AiConsentButton kind="show" onAllowed={onAllowed} />)
    expect(screen.getByTestId('ai-consent-button')).toHaveTextContent('Show with Hockia AI')
    fireEvent.click(screen.getByTestId('ai-consent-button'))
    await sheet()
    await act(async () => { fireEvent.click(screen.getByTestId('ai-consent-not-now')) })
    await gone()
    expect(onAllowed).not.toHaveBeenCalled()
  })
})

describe('a member who never allows it can still apply', () => {
  // The normal Apply button writes the application itself; only "apply with
  // Hockia AI" (ApplyFlow) drafts a note. These files must never reach the
  // permission rule or an AI function, or "Not now" would lock applying.
  const NORMAL_APPLY = [
    'src/components/ApplyToOpportunityModal.tsx',
    'src/components/OpportunitiesTab.tsx',
    'src/components/opportunities/OpportunityDetailMobile.tsx',
    'src/pages/OpportunityDetailPage.tsx',
  ]
  it.each(NORMAL_APPLY)('%s does not go through Hockia AI', (file) => {
    const source = readFileSync(resolve(process.cwd(), file), 'utf8')
    expect(source).not.toMatch(/aiConsent|aiInvoke|ensureAiConsent|apply-draft|functions\.invoke\(/)
  })
})

describe('the Settings switch', () => {
  // On must go through the sheet: only "Allow and continue" may store the
  // answer. Neither screen may flip it on by itself.
  it.each(['src/components/settings/SettingsMobile.tsx', 'src/pages/SettingsPage.tsx'])('%s turns on only through the sheet', (file) => {
    const source = readFileSync(resolve(process.cwd(), file), 'utf8')
    expect(source).toMatch(/if \(aiAllowed\) setAiConsent\(false\); else void ensureAiConsent\(\)/)
    expect(source).not.toMatch(/setAiConsent\((true|!aiAllowed)\)/)
  })

  it('on from Settings: the sheet, and "Not now" leaves it off', async () => {
    const p = ensureAiConsent()
    await sheet()
    expect(hasAiConsent()).toBe(false)
    await act(async () => { fireEvent.click(screen.getByTestId('ai-consent-not-now')) })
    expect(await p).toBe(false)
    expect(hasAiConsent()).toBe(false)
  })
})

