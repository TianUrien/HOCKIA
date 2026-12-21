import { useState, useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { Capacitor } from '@capacitor/core'
import { getConsentStatus, enableGA4 } from '@/lib/cookieConsent'
import { initPostHog } from '@/lib/posthog'
import { useBottomPrompt, useBottomPromptActive } from '@/lib/bottomPrompt'
import { COOKIE_BANNER_OVERLAY, HOCKIA_AI_SHEET_OVERLAY, TERMS_GATE_OVERLAY, matchesRoutePrefix } from '@/lib/overlaySequence'
import { webButtonClassName } from '@/components/ui/buttonClasses'
import { useBodyScrollLock } from '@/hooks/useBodyScrollLock'
import { useFocusTrap } from '@/hooks/useFocusTrap'
import { cn } from '@/lib/utils'
import { useCommonT } from '@/i18n/ns/common'
import { Trans } from 'react-i18next'

/**
 * GDPR cookie consent.
 * In the centre, over a dimmed page, until the user makes a choice (founder
 * 2026-12-21). There is no other way out: Escape and a tap outside do nothing.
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

/** Pages people read to decide: here it stays a small card at the bottom, over nothing. */
const LEGAL_PAGES = ['/privacy-policy', '/terms']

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

  // Prerender snapshot (scripts/prerender-landing.mjs): overlays must never be
  // baked into the static landing HTML. The flag is constant for the page's lifetime.
  const prerendering = typeof window !== 'undefined' && Boolean((window as unknown as { __PRERENDER__?: boolean }).__PRERENDER__)
  const open = shown && !aiSheetOpen && !prerendering
  const blocking = open && !matchesRoutePrefix(location.pathname, LEGAL_PAGES)
  const card = useRef<HTMLDivElement>(null)
  useBodyScrollLock(blocking)
  // Focus lands on the card itself, so no button looks already chosen.
  useFocusTrap({ containerRef: card, isActive: blocking, initialFocusRef: card })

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

  if (!open) return null

  // A headline that says why, then the choice (founder 2026-12-20). Decline is
  // a full button next to Accept: refusing must be as easy as accepting (GDPR).
  return (
    // z-[9990], deliberately BELOW the Terms/Age gates (z-[9999]). At equal
    // z-index this card won by DOM order and sat directly on top of the
    // gate's "I Agree — Continue" button on mobile — the one control that
    // lets a first-time user proceed.
    <div
      className={cn(
        'fixed inset-x-0 z-[9990] flex justify-center',
        blocking
          ? 'inset-y-0 items-center overflow-y-auto bg-night/70 p-4 backdrop-blur-[6px]'
          : 'pointer-events-none bottom-[calc(env(safe-area-inset-bottom)+80px)] px-3 pb-3 lg:bottom-0 lg:pb-6' /* above the phone's tab bar */,
      )}
      data-testid="cookie-consent"
    >
      <div
        ref={card}
        role={blocking ? 'dialog' : 'region'}
        aria-modal={blocking || undefined}
        aria-label={t('cookies.label')}
        tabIndex={-1}
        className="pointer-events-auto m-auto flex w-full max-w-[480px] flex-col gap-6 rounded-[28px] bg-white p-6 shadow-[0_0_0_1px_rgba(11,13,11,0.08),0_24px_64px_rgba(11,13,11,0.35)] focus:outline-none focus-visible:!rounded-[28px] sm:p-8"
      >
        <div>
          <p className="font-display text-[24px] font-bold leading-[1.15] tracking-[-0.02em] text-ink-1 sm:text-[28px]">{t('cookies.title')}</p>
          <p className="mt-3 text-[15px] leading-[22px] text-ink-2 sm:text-[16px] sm:leading-6">
            <Trans
              t={t}
              i18nKey="cookies.body"
              components={{ privacyLink: <a href="/privacy-policy" className="whitespace-nowrap font-medium text-ink-1 underline underline-offset-2" /> }}
            />
          </p>
        </div>
        {/* Side by side and equal; stacked at full width when the text is too large for that. */}
        <div className="flex flex-wrap gap-2.5">
          <button type="button" onClick={handleDecline} className={webButtonClassName({ variant: 'secondary', className: '!h-12 min-w-fit flex-1 basis-[130px] !px-2 !text-[15px]' })}>
            {t('cookies.decline')}
          </button>
          <button type="button" onClick={handleAccept} className={webButtonClassName({ className: '!h-12 min-w-fit flex-1 basis-[130px] !px-2 !text-[15px]' })}>
            {t('cookies.accept')}
          </button>
        </div>
      </div>
    </div>
  )
}
