import { Capacitor } from '@capacitor/core'
import { logger } from './logger'

const CONSENT_KEY = 'hockia-cookie-consent'
const GA_ID = import.meta.env.VITE_GA_MEASUREMENT_ID ?? 'G-NE620GQKTX'

type ConsentStatus = 'accepted' | 'declined' | null

/** Returns the stored consent status without showing UI. */
export function getConsentStatus(): ConsentStatus {
  try {
    const stored = localStorage.getItem(CONSENT_KEY)
    if (stored === 'accepted' || stored === 'declined') return stored
  } catch {
    // localStorage blocked (e.g. Safari incognito)
  }
  return null
}

/**
 * May Hockia measure how this person uses the site? (founder 2026-12-21: our own
 * statistics respect the answer too, not only Google Analytics and PostHog.)
 *   on    accepted, or a native app (it has no cookie question)
 *   held  not answered yet: keep in memory, store and send nothing
 *   off   declined
 */
export function measurement(): 'on' | 'held' | 'off' {
  if (Capacitor.isNativePlatform()) return 'on'
  const status = getConsentStatus()
  return status === 'accepted' ? 'on' : status === 'declined' ? 'off' : 'held'
}

/** Everything measurement keeps in the browser; removed when someone declines. */
const MEASUREMENT_KEYS = ['hockia_anon_id', 'hockia_session', 'hockia_first_touch', 'hockia_attr_v2', 'hockia_attr_submitted', 'hockia-acq', 'hockia_engagement_session_id', 'hockia_wall_intent', 'sentryReplaySession']

function forgetMeasurement(): void {
  try {
    for (const store of [localStorage, sessionStorage]) {
      for (const key of Object.keys(store)) {
        if (MEASUREMENT_KEYS.includes(key) || key.startsWith('ph_')) store.removeItem(key)
      }
    }
    // Google and PostHog set theirs on the widest domain they can.
    const host = window.location.hostname.split('.')
    const domains = ['', ...host.map((_, i) => `; domain=.${host.slice(i).join('.')}`)]
    for (const name of document.cookie.split('; ').map((c) => c.split('=')[0])) {
      if (/^(_ga|ph_)/.test(name)) for (const d of domains) document.cookie = `${name}=; path=/; max-age=0${d}`
    }
  } catch {
    // storage blocked: nothing was kept
  }
}

const listeners = new Set<() => void>()
/** Runs after every answer, the first one or a change of mind. */
export function onConsentChange(run: () => void): () => void {
  listeners.add(run)
  return () => { listeners.delete(run) }
}

/** Stores the answer and applies it to what is already running. */
export function saveConsent(status: 'accepted' | 'declined'): void {
  try { localStorage.setItem(CONSENT_KEY, status) } catch { /* storage blocked: asked again next time */ }
  if (status === 'accepted') enableGA4()
  else (window as unknown as Record<string, unknown>)[`ga-disable-${GA_ID}`] = true
  // One failing listener must not stop the others or the clean-up below.
  listeners.forEach((run) => { try { run() } catch (err) { logger.warn('[Consent] listener failed', err) } })
  if (status === 'declined') forgetMeasurement()
}

const OPEN_EVENT = 'hockia:cookie-choice'
/** Opens the question again, so an answer can be changed as easily as it was given. */
export function openCookieChoice(): void {
  window.dispatchEvent(new Event(OPEN_EVENT))
}
export function onOpenCookieChoice(run: () => void): () => void {
  window.addEventListener(OPEN_EVENT, run)
  return () => window.removeEventListener(OPEN_EVENT, run)
}

/** Returns true if the user has accepted analytics cookies. */
export function hasAnalyticsConsent(): boolean {
  return getConsentStatus() === 'accepted'
}

/**
 * Enable GA4 by loading the gtag script dynamically.
 * Only called after explicit user consent.
 *
 * IMPORTANT: The gtag function MUST use `arguments` (not rest params)
 * because gtag.js expects Arguments objects in the dataLayer, not arrays.
 */
export function enableGA4() {
  // Never load GA4 on native iOS/Android (Apple Guideline 5.1.2)
  if (Capacitor.isNativePlatform()) return

  // Don't load GA for automated browsers — Playwright/Selenium e2e set
  // navigator.webdriver=true. The e2e suite runs against production and was
  // firing thousands of GA hits (test routes like /clubs/e2e-test-fc), drowning
  // real users in bot noise — the single biggest distortion in the GA data.
  // Gating the script load here stops every automated hit at the source.
  if (typeof navigator !== 'undefined' && navigator.webdriver) return

  // Back on after a change of mind (Google's own off switch).
  ;(window as unknown as Record<string, unknown>)[`ga-disable-${GA_ID}`] = false

  // Don't load twice
  if (document.querySelector(`script[src*="googletagmanager"]`)) return

  // Load gtag.js
  const script = document.createElement('script')
  script.async = true
  script.src = `https://www.googletagmanager.com/gtag/js?id=${GA_ID}`
  document.head.appendChild(script)

  // Initialize dataLayer — must use `arguments` object, not rest params
  window.dataLayer = window.dataLayer || []
  // eslint-disable-next-line prefer-rest-params, @typescript-eslint/no-unused-vars -- gtag uses implicit `arguments` object per GA4 snippet
  function gtag(..._args: unknown[]) { window.dataLayer!.push(arguments) }
  gtag('js', new Date())
  // send_page_view: false because gtag's auto-fired initial page_view
  // would carry the raw window.location.href + document.title (both
  // can include UUIDs / profile names). lib/analytics.ts owns ALL
  // page_view events — trackPageView fires sanitized payloads from
  // App.tsx's route useEffect, including the first render after
  // consent is granted.
  gtag('config', GA_ID, { send_page_view: false })

  // Default everyone to logged-out so EVERY event before login carries the
  // logged_in property — the single most useful dimension for "why don't
  // logged-out visitors convert". setUserProperties flips it to 'true' on
  // login; clearUserProperties resets it to 'false' on logout.
  gtag('set', 'user_properties', { logged_in: 'false' })

  // Expose gtag globally for analytics.ts
  ;(window as unknown as Record<string, unknown>).gtag = gtag
}
