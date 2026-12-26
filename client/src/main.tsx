import './lib/typedTextBoot'
import { StrictMode } from 'react'
import { IS_NATIVE } from '@/lib/isNative'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import * as Sentry from '@sentry/react'
import { initSentry } from '@/lib/sentryInit'
import { scrubReplayRecordingEvent } from '@/lib/sentryScrub'
import './globals.css'
import App from './App.tsx'
import LaunchSplashController from './components/LaunchSplashController'
import LaunchIntro from './components/LaunchIntro'
import { paintBootLaunchCanvas, warmLaunchArtwork } from './lib/launchSplash'
import { initWebVitals } from './lib/monitor'
import { queryClient } from './lib/queryClient'
import { logger } from './lib/logger'
import { purgeStaleApiCaches } from './lib/purgeStaleApiCaches'
import { initSentryInAppBrowserContext } from './lib/sentryHelpers'
import { claimStaleChunkRecovery, isBackgroundImportRunning, handleStaleChunkRejection, isSafeSilentUpdate, recoverFromStaleChunk, registerServiceWorker } from './lib/swUpdate'
import { hasPersistedSession } from './lib/persistedSession'
import { showUpdatePrompt } from './lib/updatePromptRoot'
import { Capacitor } from '@capacitor/core'
import { hasAnalyticsConsent, enableGA4, onConsentChange } from './lib/cookieConsent'
import { initPostHog } from './lib/posthog'
import { initNativeBack } from './lib/nativeBack'
import { applyResolvedLanguage, startupNeedsCatalogs } from './i18n'
import { loadPublicPage } from './lib/landingRoute'
import { isSpanishSite } from './lib/publicHome'
import { LanguageBoundary } from './i18n/LanguageBoundary'
import { rerouteSpentEmailLink } from './lib/spentEmailLink'

// Register the service worker (production builds only; the dev server has no
// /sw.js). Prompt-based updates — the page never reloads on its own on the
// web: a new version waits until the user taps Reload — except a signed-out
// arrival on Home / Sign up / Log in with nothing typed. See lib/swUpdate.ts.
if (import.meta.env.PROD) {
  registerServiceWorker({
    isNative: Capacitor.isNativePlatform(),
    showPrompt: showUpdatePrompt,
    canApplySilently: () =>
      isSafeSilentUpdate({
        signedIn: hasPersistedSession(),
        path: window.location.pathname,
        sinceLoadMs: performance.now(),
        doc: document,
      }),
  })
}

// A lazy chunk replaced by a newer release (any dynamic import, not only the
// routes behind lazyWithRetry): activate the new worker and reload, unless a
// recovery already ran in the last minute (prod 2026-10-18: /admin showed
// "Something went wrong"). preventDefault makes the import resolve to
// undefined; lazyWithRetry keeps the route waiting for the reload.
window.addEventListener('vite:preloadError', (event) => {
  // Nobody is waiting for it: no reload. A chunk someone did open and that fails
  // at the same moment is still recovered by lazyWithRetry or the handler below.
  if (isBackgroundImportRunning()) return
  if (!claimStaleChunkRecovery()) return
  event.preventDefault()
  void recoverFromStaleChunk()
})
// Plain import() calls outside lazyWithRetry fail as unhandled rejections;
// registered before initSentry so the recovery has started (and Sentry's
// beforeSend drops the event) by the time Sentry sees it.
window.addEventListener('unhandledrejection', (event) => { handleStaleChunkRejection(event) })

// A spent email link that fell back to the home page: show the notice on
// /auth/callback instead of a silent landing page. Before the router mounts.
rerouteSpentEmailLink()

const isNativePlatform = Capacitor.isNativePlatform()
// Native builds use the platform font (SF Pro / Roboto); the web keeps Inter.
// globals.css switches --font-sans on this attribute.
if (IS_NATIVE && typeof document !== 'undefined') document.documentElement.dataset.native = '1'

// Web: @sentry/react. Native: @sentry/capacitor wrapping the same React SDK
// (native crash reporting). Options, filters, PII scrubbing and the
// platform / app_version / app_build tags live in lib/sentryInit.ts.
initSentry()

// Attach the heavyweight integrations once the page has painted and the
// main thread is idle. Errors before this point are still captured by the
// minimal init above; we only defer performance tracing and replay.
// Recording a visit needs a yes to the cookie question (founder 2026-12-21).
// Error reports themselves do not depend on it.
let replayStopped: Promise<void> | undefined
const followConsentWithReplay = () => {
  const replay = Sentry.getReplay()
  if (!hasAnalyticsConsent()) {
    replayStopped = replay?.stop()
  } else if (!replay) Sentry.addIntegration(Sentry.replayIntegration({ beforeAddRecordingEvent: scrubReplayRecordingEvent }))
  else if (replayStopped) {
    // Accepted again in the same visit: from here on, kept only if an error happens.
    const stopped = replayStopped
    replayStopped = undefined
    void stopped.then(() => { if (hasAnalyticsConsent()) replay.startBuffering() }).catch(() => {})
  }
}
const attachDeferredSentryIntegrations = () => {
  try {
    // idleTimeout 3 s (default 1 s): Home loads in waves, and requests that
    // start after the page-load span closed were dropped as "no parent span"
    // (~30k in 30 days, Sentry visibility pass 2026-10-19).
    Sentry.addIntegration(Sentry.browserTracingIntegration({ idleTimeout: 3000 }))
    // Disable session replay on native — sends user interaction data to
    // sentry.io which Apple considers third-party tracking (Guideline 5.1.2)
    if (!isNativePlatform) {
      followConsentWithReplay()
      onConsentChange(followConsentWithReplay)
    }
  } catch (e) {
    logger.debug('[SENTRY] deferred integration attach failed', e)
  }
}
if (typeof window !== 'undefined') {
  const idle = (cb: () => void) =>
    typeof window.requestIdleCallback === 'function'
      ? window.requestIdleCallback(cb, { timeout: 4000 })
      : window.setTimeout(cb, 1500)
  // Devices that installed an earlier service worker still carry a populated
  // `supabase-api-cache` holding user-scoped API responses keyed by URL alone.
  // The caching rule is gone (vite.config.ts, 2026-08-08) but existing entries
  // only disappear when we delete them — do it once, off the critical path.
  const purgeOnce = () => { void purgeStaleApiCaches('startup') }
  if (document.readyState === 'complete') idle(() => { attachDeferredSentryIntegrations(); purgeOnce() })
  else window.addEventListener('load', () => idle(() => { attachDeferredSentryIntegrations(); purgeOnce() }), { once: true })
}

// Set up in-app browser context for all Sentry events
// This helps track issues specific to Instagram, WhatsApp, etc. WebViews
initSentryInAppBrowserContext()
// Android system Back closes the open sheet or modal before it navigates.
initNativeBack()

const RootErrorFallback = () => (
  <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-gray-50 text-center">
    <p className="text-lg font-semibold text-gray-800">Something went wrong.</p>
    <p className="text-sm text-gray-500">Our team has been notified via Sentry.</p>
  </div>
)

// Initialize Web Vitals tracking
initWebVitals()

// Load GA4 immediately if user previously consented (no flash of unconsented tracking)
// Skip on native apps — no cookies/GA4 in Capacitor (Apple Guideline 5.1.2)
if (!Capacitor.isNativePlatform() && hasAnalyticsConsent()) {
  enableGA4()
  initPostHog()
}

export function RootApp() {
  return (
    <Sentry.ErrorBoundary fallback={<RootErrorFallback />}>
      <StrictMode>
        <QueryClientProvider client={queryClient}>
          {/* The cookie banner lives inside App's router (next to
              InstallPrompt) so it can stay off the auth and onboarding routes. */}
          <LanguageBoundary>
            <App />
          </LanguageBoundary>
          {/* Last sibling: releases the native launch splash once the first
              frame is real (see components/LaunchSplashController). */}
          <LaunchSplashController />
          {/* Splash intro: first launch after install or update only (founder 2026-10-26). */}
          <LaunchIntro />
        </QueryClientProvider>
      </StrictMode>
    </Sentry.ErrorBoundary>
  )
}

// Native only: have the in-app splash artwork fetched + decoded before the
// first React frame needs it (see lib/launchSplash).
warmLaunchArtwork()
// Native only: the page canvas is the artwork's bottom violet until the first
// commit (no white home-indicator band under the in-app splash on iOS).
paintBootLaunchCanvas()

// Interface language: English renders at once. Any other stored choice waits
// for its catalogs (bundled on native, cached on the web) so the first frame
// is already in that language; after 2 s it starts in English and switches
// when they arrive. "/es/…" waits longer: its Spanish page is already on screen.
const mount = () => createRoot(document.getElementById('root')!).render(<RootApp />)
const startup: Promise<unknown>[] = []
if (startupNeedsCatalogs()) {
  startup.push(Promise.race([applyResolvedLanguage(), new Promise((resolve) => setTimeout(resolve, isSpanishSite(window.location.pathname) ? 10_000 : 2000))]))
}
// Public site: the prerendered HTML stays up until its chunk is here. A
// failed load mounts anyway, and the route's own retry takes over.
const publicPage = IS_NATIVE ? null : loadPublicPage(window.location.pathname)
if (publicPage) startup.push(publicPage)
if (startup.length > 0) {
  void Promise.allSettled(startup).then(mount)
} else {
  mount()
}

export default RootApp
