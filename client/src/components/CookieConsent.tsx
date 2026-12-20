import { useState, useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { Capacitor } from '@capacitor/core'
import { getConsentStatus, enableGA4 } from '@/lib/cookieConsent'
import { initPostHog } from '@/lib/posthog'
import { useBottomPrompt, useBottomPromptActive } from '@/lib/bottomPrompt'
import { COOKIE_BANNER_OVERLAY, HOCKIA_AI_SHEET_OVERLAY, TERMS_GATE_OVERLAY, matchesRoutePrefix } from '@/lib/overlaySequence'
import { webButtonClassName } from '@/components/ui/buttonClasses'
import { isPublicHome } from '@/lib/publicHome'
import { cn } from '@/lib/utils'
import { useCommonT } from '@/i18n/ns/common'
import { Trans } from 'react-i18next'

/**
 * GDPR cookie consent banner.
 * Shown at the bottom of the page until user makes a choice.
 * Choice is persisted in localStorage.
 *
 * Hidden on native iOS/Android apps — no cookies are used in Capacitor
 * and showing this prompt triggers Apple's ATT requirements (Guideline 5.1.2).
 */
/**
 * Routes where the banner must NEVER render: auth and onboarding. Same bug
 * class as the 2026-08-17 OAuth-return wall (the install card over /signup,
 * this banner over the Terms gate): a stranger's first screens get no
 * competing bottom strip (founder ruling 2026-10-03). The banner is only
 * hidden here — consent is still asked on the first route after these, and
 * previously granted consent still enables analytics on mount.
 */
const AUTH_FLOW_PREFIXES = ['/signup', '/signin', '/auth', '/verify-email', '/complete-profile', '/brands/onboarding', '/forgot-password', '/reset-password', '/email-action', '/juniors-waitlist']

export default function CookieConsent() {
  const t = useCommonT()
  const [visible, setVisible] = useState(false)
  // Mounted inside <BrowserRouter> (App.tsx, next to InstallPrompt).
  const location = useLocation()
  // One overlay at a time (founder rulings 2026-10-04): the Terms gate comes
  // first; this banner waits until it is accepted, then holds the slot the
  // install and push cards wait on.
  const termsOpen = useBottomPromptActive(TERMS_GATE_OVERLAY)
  const onAuthRoute = matchesRoutePrefix(location.pathname, AUTH_FLOW_PREFIXES)
  const shown = visible && !onAuthRoute && !termsOpen
  useBottomPrompt(COOKIE_BANNER_OVERLAY, shown)
  // The Hockia AI sheet fills the bottom of the phone: the banner sat on top of
  // its choices. It steps aside while the sheet is open and comes back when it
  // closes; it keeps its slot meanwhile, so the install card still waits.
  const aiSheetOpen = useBottomPromptActive(HOCKIA_AI_SHEET_OVERLAY)

  useEffect(() => {
    // Native apps don't use cookies — skip consent prompt entirely
    if (Capacitor.isNativePlatform()) return

    const status = getConsentStatus()
    if (status === null) {
      setVisible(true)
    } else if (status === 'accepted') {
      enableGA4()
      initPostHog()
    }
  }, [])

  const handleAccept = () => {
    try { localStorage.setItem('hockia-cookie-consent', 'accepted') } catch { /* ignore */ }
    enableGA4()
    initPostHog()
    setVisible(false)
  }

  const handleDecline = () => {
    try { localStorage.setItem('hockia-cookie-consent', 'declined') } catch { /* ignore */ }
    setVisible(false)
  }

  if (!shown || aiSheetOpen) return null

  // A headline that says why, then the choice (founder 2026-12-20). Keep it
  // short: a tall card here once covered the phone's bottom nav and the feed's
  // post actions. It sits above the bottom nav, and on the public home page,
  // which has none, at the very bottom. On desktop it
  // takes the right corner, clear of the page's own buttons on the left. Decline is a full button next to
  // Accept: refusing must be as easy as accepting (GDPR).
  // Prerender snapshot (scripts/prerender-landing.mjs): overlays must
  // never be baked into the static landing HTML. Placed AFTER all hooks
  // (rules-of-hooks); the flag is constant for the page's lifetime.
  if (typeof window !== 'undefined' && (window as unknown as { __PRERENDER__?: boolean }).__PRERENDER__) return null

  return (
    // z-[9990], deliberately BELOW the Terms/Age gates (z-[9999]). At equal
    // z-index this banner won by DOM order and sat directly on top of the
    // gate's "I Agree — Continue" button on mobile — the one control that
    // lets a first-time user proceed. A blocking legal gate must always be
    // above an informational banner.
    <div
      className={cn(
        'pointer-events-none fixed inset-x-0 z-[9990] px-3 pb-3 sm:px-6 sm:pb-6 lg:bottom-0',
        isPublicHome(location.pathname) ? 'bottom-[env(safe-area-inset-bottom)]' : 'bottom-[calc(env(safe-area-inset-bottom)+80px)]',
      )}
      role="region"
      aria-label={t('cookies.label')}
    >
      <div className="pointer-events-auto mx-auto flex max-w-[560px] flex-col gap-4 lg:mr-0 lg:max-w-[440px] rounded-[24px] bg-white p-5 shadow-[0_0_0_1px_rgba(11,13,11,0.08),0_24px_64px_rgba(11,13,11,0.35)] sm:p-6">
        <div>
          <p className="font-display text-[19px] font-bold leading-[1.2] tracking-[-0.02em] text-ink-1 sm:text-[24px]">{t('cookies.title')}</p>
          <p className="mt-1.5 text-[14px] leading-5 text-ink-2 sm:text-[15px] sm:leading-[22px]">
            <Trans
              t={t}
              i18nKey="cookies.body"
              components={{ privacyLink: <a href="/privacy-policy" className="whitespace-nowrap font-medium text-ink-1 underline underline-offset-2" /> }}
            />
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <button type="button" onClick={handleDecline} className={webButtonClassName({ variant: 'secondary', className: '!h-12 !px-5 !text-[15px]' })}>
            {t('cookies.decline')}
          </button>
          <button type="button" onClick={handleAccept} className={webButtonClassName({ className: '!h-12 !px-5 !text-[15px]' })}>
            {t('cookies.accept')}
          </button>
        </div>
      </div>
    </div>
  )
}
