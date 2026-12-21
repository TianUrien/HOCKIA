import { useState, useEffect, useCallback } from 'react'
import { useLocation } from 'react-router-dom'
import { Capacitor } from '@capacitor/core'
import { X, Download } from 'lucide-react'
import { buttonClassName } from '@/components/ui/buttonClasses'
import { trackCtaClick, trackPwaInstall, trackPwaInstallDismiss } from '@/lib/analytics'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/lib/auth'
import { logger } from '@/lib/logger'
import { detectPlatform } from '@/lib/detectPlatform'
import { useBottomPrompt, useBottomPromptActive } from '@/lib/bottomPrompt'
import { COOKIE_BANNER_OVERLAY, INSTALL_OVERLAY, TERMS_GATE_OVERLAY, hasPriorAppSession, matchesRoutePrefix, onActionBarScreen, recordAppVisit } from '@/lib/overlaySequence'
import { APP_STORE_URL, PLAY_STORE_URL } from '@/lib/shortLinks'
import { useCommonT } from '@/i18n/ns/common'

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

type InstallState = 'idle' | 'can-install' | 'installed'

// Version key — bumped to force re-tracking for users who hit the v1 bug
/** Routes where the install prompt must NEVER render. */
const AUTH_FLOW_PREFIXES = ['/signup', '/signin', '/auth', '/verify-email', '/complete-profile', '/forgot-password', '/reset-password', '/email-action', '/juniors-waitlist']

const TRACKED_KEY = 'pwa-install-tracked-v2'
const DISMISSED_KEY = 'pwa-install-dismissed'
const STORE_OPENED_KEY = 'store-card-opened'

/**
 * Phones and tablets are sent to their store (founder 2026-12-21); a computer
 * keeps the browser's own install. iPadOS reports itself as a Mac, so a Mac
 * with a touch screen is an iPad.
 */
function deviceStore(): 'ios' | 'android' | null {
  const platform = detectPlatform()
  if (platform !== 'desktop') return platform
  return /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1 ? 'ios' : null
}

/** Null when storage is blocked: this runs on the first paint and must not throw. */
function stored(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function dismissedThisWeek(): boolean {
  const at = parseInt(stored(DISMISSED_KEY) ?? '', 10)
  return Date.now() - at < 7 * 24 * 60 * 60 * 1000
}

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
  const [isDismissed, setIsDismissed] = useState(dismissedThisWeek)
  const [store] = useState(deviceStore)
  // A page cannot tell whether the app is installed: one visit to the store is enough.
  const [storeOpened, setStoreOpened] = useState(() => stored(STORE_OPENED_KEY) === '1')

  // Subscribe to auth state so we can react when user becomes available
  const userId = useAuthStore(state => state.user?.id)

  // Check if running as installed PWA
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true

  // Inside the native (Capacitor) app this banner must NEVER show — a native build
  // updates through the App Store (see NativeUpdatePrompt), not Add-to-Home-Screen.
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
<<<<<<< HEAD
  const onActionBar = onActionBarScreen(location.pathname)
  const hasInstallOption = !isStandalone && installState !== 'installed' && (store ? !storeOpened : installState === 'can-install')
  // Members only: on a visitor's iPhone the card covered the home page's
  // buttons and competed with the App Store link beside it (2026-12-21).
  const shown = !!userId && !isNative && !isDismissed && hasInstallOption && !onAuthRoute && !onActionBar && priorSession && !termsOpen && !cookieOpen
=======
  const hasInstallOption = installState !== 'installed' && installState !== 'idle'
  // Members only: on a visitor's iPhone the card covered the home page's
  // buttons and competed with the App Store link beside it (2026-12-21).
  const shown = !!userId && !isNative && !isDismissed && hasInstallOption && !onAuthRoute && priorSession && !termsOpen && !cookieOpen
>>>>>>> origin/staging

  // Coordinate with the other bottom prompts so they never stack.
  useBottomPrompt(INSTALL_OVERLAY, shown)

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

  // Listen for the install prompt. On phones too: preventDefault keeps the
  // browser's own prompt quiet while the card points to the store.
  useEffect(() => {
    const handleBeforeInstallPrompt = (e: BeforeInstallPromptEvent) => {
      e.preventDefault()
      setDeferredPrompt(e)
      setInstallState('can-install')
    }

    const handleAppInstalled = () => {
      setInstallState('installed')
      setDeferredPrompt(null)
      localStorage.removeItem(DISMISSED_KEY)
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

  const handleStoreOpen = useCallback(() => {
    // A store visit, not an install: nothing goes to pwa_installs.
    trackCtaClick(store === 'ios' ? 'app_store_ios' : 'google_play_android', 'install_card')
    localStorage.setItem(STORE_OPENED_KEY, '1')
    // After the browser has followed the link.
    setTimeout(() => setStoreOpened(true), 0)
  }, [store])

  const handleDismiss = useCallback(() => {
    setIsDismissed(true)
    localStorage.setItem(DISMISSED_KEY, Date.now().toString())
    trackPwaInstallDismiss()
  }, [])

  // Never during auth or onboarding. Found in the pre-release QA of
  // 2026-08-17: on iPhone this card rendered over /signup and physically
  // covered the "Sign up with email" link — the only route to the email form
  // — and it competed with the Terms modal and the cookie banner for the same
  // bottom strip during a first-time user's most fragile moments. A stranger
  // mid-signup is not the audience for an install pitch; a member who has
  // finished onboarding is. Sitting inside <BrowserRouter>, so useLocation is
  // safe here.
<<<<<<< HEAD
  // `shown` holds that rule and the others: visitors, the native app, the first
  // app visit, Terms, cookies and screens with their own bottom buttons.
=======
  if (onAuthRoute) {
    return null
  }

  // A visitor, the first app visit, or the Terms gate / cookie banner holds the slot.
>>>>>>> origin/staging
  if (!shown) return null

  if (store) {
    return (
      <div
        data-testid="store-card"
        className="fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] left-4 right-4 z-50 flex animate-slide-up items-center gap-3 rounded-[20px] border border-line bg-white py-3 pl-4 pr-1 shadow-float md:bottom-6 md:left-auto md:w-[360px]"
      >
        <img src="/brand/app-icons/hockia-pwa-192.png?v=2" alt="" width={48} height={48} className="hidden h-12 w-12 shrink-0 rounded-[11px] min-[360px]:block" />
        <div className="min-w-0 flex-1">
          <p className="text-row font-semibold text-ink-1">{t('install.storeTitle')}</p>
          <p className="text-secondary text-ink-2">{t(`install.${store}Line`)}</p>
        </div>
        <div className="flex shrink-0 items-center">
          <a
            href={store === 'ios' ? APP_STORE_URL : PLAY_STORE_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t(`install.${store}GetLabel`)}
            onClick={handleStoreOpen}
            className={buttonClassName({ size: 'small' })}
          >
            {t('install.get')}
          </a>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label={t('install.dismiss')}
            className="flex h-11 w-11 items-center justify-center rounded-full text-ink-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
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
