import { useState, useEffect, useCallback } from 'react'
import { useLocation } from 'react-router-dom'
import { Capacitor } from '@capacitor/core'
import { X, Download, Share, Plus } from 'lucide-react'
import { trackPwaInstall, trackPwaInstallDismiss } from '@/lib/analytics'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/lib/auth'
import { logger } from '@/lib/logger'
import { detectPlatform } from '@/lib/detectPlatform'
import { useBottomPrompt, useBottomPromptActive } from '@/lib/bottomPrompt'
import { COOKIE_BANNER_OVERLAY, INSTALL_OVERLAY, TERMS_GATE_OVERLAY, hasPriorAppSession, matchesRoutePrefix, recordAppVisit } from '@/lib/overlaySequence'
import { useCommonT } from '@/i18n/ns/common'
import { Trans } from 'react-i18next'

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[]
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed'
    platform: string
  }>
  prompt(): Promise<void>
}

declare global {
  interface WindowEventMap {
    beforeinstallprompt: BeforeInstallPromptEvent
  }
}

type InstallState = 'idle' | 'can-install' | 'ios-safari' | 'installed'

// Version key — bumped to force re-tracking for users who hit the v1 bug
/** Routes where the install prompt must NEVER render. */
const AUTH_FLOW_PREFIXES = ['/signup', '/signin', '/auth', '/verify-email', '/complete-profile', '/forgot-password', '/reset-password', '/email-action', '/juniors-waitlist']

const TRACKED_KEY = 'pwa-install-tracked-v2'

async function persistInstallToDb(platform: 'ios' | 'android' | 'desktop'): Promise<boolean> {
  const userId = useAuthStore.getState().user?.id
  if (!userId) return false
  // One row per (profile_id, platform), first install only: a repeat install
  // is a no-op (ON CONFLICT DO NOTHING). A plain upsert would UPDATE the
  // existing row, which members can't do on this table, and fail.
  const { error } = await supabase.from('pwa_installs')
    .upsert(
      { profile_id: userId, platform, user_agent: navigator.userAgent },
      { onConflict: 'profile_id,platform', ignoreDuplicates: true }
    )
  if (error) {
    logger.warn('[PWA] Failed to persist install:', error.message)
    return false
  }
  logger.info('[PWA] Install tracked:', platform)
  return true
}

export default function InstallPrompt() {
  const location = useLocation()
  const t = useCommonT()
  const [installState, setInstallState] = useState<InstallState>('idle')
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [isDismissed, setIsDismissed] = useState(false)

  // Subscribe to auth state so we can react when user becomes available
  const userId = useAuthStore(state => state.user?.id)

  // Check if running as installed PWA
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true

  // Check if iOS Safari
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) &&
    !('MSStream' in window)
  const isSafari = /^((?!chrome|android).)*safari/i.test(navigator.userAgent)
  const isIOSSafari = isIOS && isSafari

  // Inside the native (Capacitor) app this banner must NEVER show — a native build
  // updates through the App Store (see NativeUpdatePrompt), not Add-to-Home-Screen.
  // Until now it was avoided only because the WKWebView UA lacks "Safari"; this is
  // the explicit, robust guard.
  const isNative = Capacitor.isNativePlatform()

  // Never on the first app visit (founder rulings 2026-10-04): a member who
  // has just finished onboarding gets the Terms gate and the cookie banner,
  // not an install pitch on top. The session onboarding completed in counts as
  // the first visit (lib/overlaySequence); the card waits for a later session.
  const [priorSession] = useState(() => {
    recordAppVisit()
    return hasPriorAppSession()
  })
  // One overlay at a time: never while the Terms gate or cookie banner shows.
  const termsOpen = useBottomPromptActive(TERMS_GATE_OVERLAY)
  const cookieOpen = useBottomPromptActive(COOKIE_BANNER_OVERLAY)
  const onAuthRoute = matchesRoutePrefix(location.pathname, AUTH_FLOW_PREFIXES)
  const hasInstallOption = installState !== 'installed' && installState !== 'idle'
  // Members only: on a visitor's iPhone the card covered the home page's
  // buttons and competed with the App Store link beside it (2026-12-21).
  const shown = !!userId && !isNative && !isDismissed && hasInstallOption && !onAuthRoute && priorSession && !termsOpen && !cookieOpen

  // Coordinate with the other bottom prompts so they never stack.
  useBottomPrompt(INSTALL_OVERLAY, shown)

  // Check localStorage for dismissal
  useEffect(() => {
    const dismissed = localStorage.getItem('pwa-install-dismissed')
    if (dismissed) {
      const dismissedTime = parseInt(dismissed, 10)
      // Show again after 7 days
      if (Date.now() - dismissedTime < 7 * 24 * 60 * 60 * 1000) {
        setIsDismissed(true)
      }
    }

    if (isStandalone) {
      setInstallState('installed')
    } else if (isIOSSafari) {
      setInstallState('ios-safari')
    }
  }, [isStandalone, isIOSSafari])

  // Track standalone installs — waits for auth to be ready before persisting
  useEffect(() => {
    if (!isStandalone) return
    if (!userId) return
    if (localStorage.getItem(TRACKED_KEY)) return

    const platform = detectPlatform()
    trackPwaInstall(platform)
    persistInstallToDb(platform).then(success => {
      if (success) {
        localStorage.setItem(TRACKED_KEY, '1')
      }
    })
  }, [isStandalone, userId])

  // Signal visibility to other components (PushPrompt reads this)
  useEffect(() => {
    if (shown) {
      localStorage.setItem('pwa-install-visible', '1')
    } else {
      localStorage.removeItem('pwa-install-visible')
    }
    return () => localStorage.removeItem('pwa-install-visible')
  }, [shown])

  // Listen for the install prompt
  useEffect(() => {
    const handleBeforeInstallPrompt = (e: BeforeInstallPromptEvent) => {
      e.preventDefault()
      setDeferredPrompt(e)
      setInstallState('can-install')
    }

    const handleAppInstalled = () => {
      setInstallState('installed')
      setDeferredPrompt(null)
      localStorage.removeItem('pwa-install-dismissed')
    }

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
    window.addEventListener('appinstalled', handleAppInstalled)

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
      window.removeEventListener('appinstalled', handleAppInstalled)
    }
  }, [])

  const handleInstall = useCallback(async () => {
    if (!deferredPrompt) return

    await deferredPrompt.prompt()
    const { outcome } = await deferredPrompt.userChoice

    if (outcome === 'accepted') {
      setInstallState('installed')
      const platform = detectPlatform()
      trackPwaInstall(platform)
      const success = await persistInstallToDb(platform)
      if (success) localStorage.setItem(TRACKED_KEY, '1')
    }
    setDeferredPrompt(null)
  }, [deferredPrompt])

  const handleDismiss = useCallback(() => {
    setIsDismissed(true)
    localStorage.setItem('pwa-install-dismissed', Date.now().toString())
    trackPwaInstallDismiss()
  }, [])

  // Never inside the native app; and not if dismissed, already installed, or no
  // install option.
  if (isNative || isDismissed || !hasInstallOption) {
    return null
  }

  // Never during auth or onboarding. Found in the pre-release QA of
  // 2026-08-17: on iPhone this card rendered over /signup and physically
  // covered the "Sign up with email" link — the only route to the email form
  // — and it competed with the Terms modal and the cookie banner for the same
  // bottom strip during a first-time user's most fragile moments. A stranger
  // mid-signup is not the audience for an install pitch; a member who has
  // finished onboarding is. Sitting inside <BrowserRouter>, so useLocation is
  // safe here.
  if (onAuthRoute) {
    return null
  }

  // A visitor, the first app visit, or the Terms gate / cookie banner holds the slot.
  if (!shown) return null

  // iOS Safari instructions
  if (installState === 'ios-safari') {
    return (
      <div className="fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] left-4 right-4 md:left-auto md:right-4 md:bottom-6 md:w-80 bg-white rounded-xl shadow-2xl border border-gray-200 p-4 z-50 animate-slide-up">
        <button
          onClick={handleDismiss}
          className="absolute top-2 right-2 p-1 hover:bg-gray-100 rounded-full transition-colors"
          aria-label={t('install.dismiss')}
        >
          <X className="w-4 h-4 text-gray-500" />
        </button>

        <div className="flex items-start gap-3">
          <img
            src="/apple-touch-icon.png"
            alt="HOCKIA"
            className="w-10 h-10 rounded-xl flex-shrink-0"
          />
          <div className="flex-1 min-w-0">
            <h3 className="font-semibold text-gray-900 text-sm">{t('install.title')}</h3>
            <p className="text-xs text-gray-600 mt-0.5">
              {t('install.iosBody')}
            </p>
          </div>
        </div>

        <div className="mt-3 pt-3 border-t border-gray-100">
          <p className="text-xs text-gray-600 flex items-center gap-2">
            <span className="inline-flex items-center justify-center w-5 h-5 bg-gray-100 rounded text-[10px] font-medium">1</span>
            <Trans t={t} i18nKey="install.iosStepShare" components={{ icon: <Share className="w-4 h-4 text-accent-blue inline mx-1" /> }} />
          </p>
          <p className="text-xs text-gray-600 flex items-center gap-2 mt-2">
            <span className="inline-flex items-center justify-center w-5 h-5 bg-gray-100 rounded text-[10px] font-medium">2</span>
            <Trans t={t} i18nKey="install.iosStepAdd" components={{ icon: <Plus className="w-4 h-4 text-gray-700 inline mx-1" /> }} />
          </p>
        </div>
      </div>
    )
  }

  // Standard install prompt (Chrome, Edge, Samsung, etc.)
  // Prerender snapshot (scripts/prerender-landing.mjs): overlays must
  // never be baked into the static landing HTML. Placed AFTER all hooks
  // (rules-of-hooks); the flag is constant for the page's lifetime.
  if (typeof window !== 'undefined' && (window as unknown as { __PRERENDER__?: boolean }).__PRERENDER__) return null

  return (
    <div className="fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] left-4 right-4 md:left-auto md:right-4 md:bottom-6 md:w-80 bg-white rounded-xl shadow-2xl border border-gray-200 p-4 z-50 animate-slide-up">
      <button
        onClick={handleDismiss}
        className="absolute top-2 right-2 p-1 hover:bg-gray-100 rounded-full transition-colors"
        aria-label={t('install.dismiss')}
      >
        <X className="w-4 h-4 text-gray-500" />
      </button>

      <div className="flex items-start gap-3">
        <img
          src="/brand/app-icons/hockia-pwa-192.png?v=2"
          alt="HOCKIA"
          className="w-10 h-10 rounded-xl flex-shrink-0"
        />
        <div className="flex-1 min-w-0">
          <h3 className="font-semibold text-gray-900 text-sm">{t('install.title')}</h3>
          <p className="text-xs text-gray-600 mt-0.5">
            {t('install.body')}
          </p>
        </div>
      </div>

      <button
        onClick={handleInstall}
        className="mt-3 w-full py-2.5 px-4 bg-gradient-to-r from-hockia-primary to-hockia-secondary text-white text-sm font-medium rounded-lg hover:opacity-90 transition-opacity flex items-center justify-center gap-2"
      >
        <Download className="w-4 h-4" />
        {t('install.button')}
      </button>
    </div>
  )
}
