import { useState, useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { Capacitor } from '@capacitor/core'
import { X } from 'lucide-react'
import { getConsentStatus, enableGA4, onOpenCookieChoice, saveConsent } from '@/lib/cookieConsent'
import { initPostHog, stopPostHog } from '@/lib/posthog'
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
 * "Cookies" in the footers and in the Privacy policy opens it again with the
 * current answer; then it can also be closed without changing anything.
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
const LEGAL_PAGES = ['/privacy-policy', '/terms', '/delete-account']

export default function CookieConsent() {
  const t = useCommonT()
  const [visible, setVisible] = useState(false)
  /** The answer it was reopened with; null while it asks for the first time. */
  const [current, setCurrent] = useState<'accepted' | 'declined' | null>(null)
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
    return onOpenCookieChoice(() => {
      setCurrent(getConsentStatus())
      setVisible(true)
    })
  }, [])

  // Prerender snapshot (scripts/prerender-landing.mjs): overlays must never be
  // baked into the static landing HTML. The flag is constant for the page's lifetime.
  const prerendering = typeof window !== 'undefined' && Boolean((window as unknown as { __PRERENDER__?: boolean }).__PRERENDER__)
  const open = shown && !aiSheetOpen && !prerendering
  const blocking = open && (current !== null || !matchesRoutePrefix(location.pathname, LEGAL_PAGES))
  const card = useRef<HTMLDivElement>(null)
  useBodyScrollLock(blocking)
  // Focus lands on the card itself, so no button looks already chosen.
  useFocusTrap({ containerRef: card, isActive: blocking, initialFocusRef: card })

  const close = () => {
    setVisible(false)
    setCurrent(null)
  }

  const canClose = blocking && current !== null
  useEffect(() => {
    if (!canClose) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [canClose])

  const answer = (status: 'accepted' | 'declined') => {
    if (status === 'declined') stopPostHog()
    saveConsent(status)
    if (status === 'accepted') initPostHog()
    close()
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
      onClick={canClose ? (e) => { if (e.target === e.currentTarget) close() } : undefined}
    >
      <div
        ref={card}
        role={blocking ? 'dialog' : 'region'}
        aria-modal={blocking || undefined}
        aria-label={t('cookies.label')}
        tabIndex={-1}
        className="pointer-events-auto relative m-auto flex w-full max-w-[480px] flex-col gap-6 rounded-[28px] bg-white p-6 shadow-[0_0_0_1px_rgba(11,13,11,0.08),0_24px_64px_rgba(11,13,11,0.35)] focus:outline-none focus-visible:!rounded-[28px] sm:p-8"
      >
        {canClose && (
          <button type="button" onClick={close} aria-label={t('cookies.close')} className="absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-full text-ink-2 hover:text-ink-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring">
            <X className="h-5 w-5" aria-hidden />
          </button>
        )}
        <div>
          <p className={cn('font-display text-[24px] font-bold leading-[1.15] tracking-[-0.02em] text-ink-1 sm:text-[28px]', canClose && 'pr-9')}>{t('cookies.title')}</p>
          <p className="mt-3 text-[15px] leading-[22px] text-ink-2 sm:text-[16px] sm:leading-6">
            <Trans
              t={t}
              i18nKey="cookies.body"
              components={{ privacyLink: <a href="/privacy-policy" className="inline-block font-medium text-ink-1 underline underline-offset-2" /> }}
            />
          </p>
          {current && <p className="mt-3 text-[15px] font-medium leading-[22px] text-ink-1">{t(current === 'accepted' ? 'cookies.nowAccepted' : 'cookies.nowDeclined')}</p>}
        </div>
        {/* Side by side and equal; stacked at full width when the text is too large for that. */}
        <div className="flex flex-wrap gap-2.5">
          <button type="button" onClick={() => answer('declined')} className={webButtonClassName({ variant: 'secondary', className: '!h-12 min-w-fit flex-1 basis-[130px] !px-2 !text-[15px]' })}>
            {t('cookies.decline')}
          </button>
          <button type="button" onClick={() => answer('accepted')} className={webButtonClassName({ className: '!h-12 min-w-fit flex-1 basis-[130px] !px-2 !text-[15px]' })}>
            {t('cookies.accept')}
          </button>
        </div>
      </div>
    </div>
  )
}
