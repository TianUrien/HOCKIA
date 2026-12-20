import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { Trans } from 'react-i18next'
import { Navigate, useNavigate, useLocation, Link } from 'react-router-dom'
import { Capacitor } from '@capacitor/core'
import StoreBadges from '@/components/StoreBadges'
import OpenRoles from '@/components/landing/OpenRoles'
import PublicNav from '@/components/public/PublicNav'
import PublicFooter from '@/components/public/PublicFooter'
import { webButtonClassName } from '@/components/ui/buttonClasses'
import { useAuthStore } from '@/lib/auth'
import { useNavTone } from '@/hooks/useNavTone'
import { logger } from '@/lib/logger'
import { safeRedirectPath } from '@/lib/safeRedirect'
import { SIGNED_IN_START } from '@/lib/redirectIntent'
import { trackSignupCtaClick } from '@/lib/analytics'
import { trackDbEvent } from '@/lib/trackDbEvent'
import { setStatusBarForBackground } from '@/lib/nativeUi'
import { currentLanguage } from '@/i18n'
import { useLandingT } from '@/i18n/ns/landing'
import { hasPersistedSession } from '@/lib/persistedSession'
import { HOME_PATHS, isSpanishHome } from '@/lib/publicHome'
import { bakedRoles, fetchLandingRoles, handOverRoles, isPrerendering, type LandingRoles } from '@/lib/landingRoles'

/**
 * Landing: the public home page ("Night", founder choice 2026-12-20, after
 * turning down the coloured club tiles of the same day).
 *
 * Opens near-black: one strong photo, very large type and the opportunities
 * open right now. Then it turns white (founder, same day): one large card for
 * players and one for clubs, each with its real app screen, stacking as you
 * scroll. Both stores at the top and at the end. Adult, high-level hockey
 * only, women and men. Photos and their licence: docs/design-handoff/decisions.md.
 *
 * English at "/", Spanish at "/es" (lib/publicHome), each prerendered at build
 * (scripts/prerender-landing.mjs). The script checks the <h1> of both against
 * the catalogs and bakes the list in. The
 * page loads in its own chunk (lib/landingRoute).
 *
 * NOTE: this page scrolls, so it must NOT use useImmersiveChrome.
 */

/** Inside the iOS/Android app. Constant for the lifetime of the process. */
const isNativeApp = Capacitor.isNativePlatform()

const CONTAINER = 'mx-auto w-full max-w-[1440px] px-5 lg:px-14'
const PRIMARY = webButtonClassName({ variant: 'primary', size: 'large' })
const PRIMARY_ON_DARK = webButtonClassName({ variant: 'primary', size: 'large', className: 'focus-visible:ring-white focus-visible:ring-offset-night' })
const OUTLINE = webButtonClassName({ variant: 'onDarkSecondary', size: 'large' })
const CARD = 'landing-card overflow-hidden rounded-[32px] border border-line bg-white shadow-[0_24px_64px_-24px_rgba(15,15,20,0.16)] lg:rounded-[48px]'
const H2 = 'font-display text-[clamp(36px,11.6vw,52px)] font-bold leading-[0.98] tracking-[-0.04em] [text-wrap:balance] lg:text-[clamp(60px,6vw,88px)]'
const LEAD = 'mt-5 max-w-[30em] [text-wrap:pretty] text-[17px] leading-[26px] text-ink-2 lg:mt-7 lg:text-[20px] lg:leading-[30px]'

/** A real app screen in a plain device frame. */
function Phone({ src, alt, className = '' }: { src: string; alt: string; className?: string }) {
  return (
    <div className={`landing-drift w-full rounded-[44px] bg-black p-2 shadow-[0_0_0_1.5px_rgba(255,255,255,0.22),0_40px_80px_-20px_rgba(0,0,0,0.7)] lg:rounded-[50px] lg:p-[9px] ${className}`}>
      <img src={src} alt={alt} width={720} height={1561} loading="lazy" decoding="async" className="h-auto w-full rounded-[36px] lg:rounded-[41px]" />
    </div>
  )
}

/** Store links have no place inside the app itself. */
function Stores({ source }: { source: 'hero' | 'closing' }) {
  if (isNativeApp) return null
  return (
    <div data-store-badges={source}>
      <StoreBadges heightClass="h-11 lg:h-12" source={`landing_${source}`} />
    </div>
  )
}

/** A heading whose line breaks are part of the copy. */
function Lines({ children }: { children: string }) {
  return children.split('\n').map((line, i) => <Fragment key={line}>{i > 0 && <> <br /></>}{line}</Fragment>)
}

const soft = <span className="text-ink-3" />

/** The baked list first, then the live one. A failed read keeps what is there. */
function useLandingRoles(): { open: LandingRoles | null; failed: boolean } {
  const [open, setOpen] = useState<LandingRoles | null>(bakedRoles)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let cancelled = false
    fetchLandingRoles().then(
      (live) => {
        handOverRoles(live)
        if (!cancelled) setOpen(live)
      },
      (err) => {
        logger.debug('[Landing] open opportunities unavailable', err)
        // The static page keeps the loading shapes: the visitor's own read fills them.
        if (!cancelled && !isPrerendering()) setFailed(true)
      },
    )
    return () => { cancelled = true }
  }, [])
  return { open, failed }
}

export default function Landing() {
  const t = useLandingT()
  const navigate = useNavigate()
  const location = useLocation()
  const { user, profile, profileStatus, loading: authLoading } = useAuthStore()
  const { open, failed } = useLandingRoles()

  // Preserve any pre-login redirect intent (e.g. "Apply to Opportunity X"
  // → bounced here by ProtectedRoute) so the post-auth redirect honours it.
  const redirectTo =
    (location.state as { from?: string } | null)?.from ??
    (() => {
      try {
        return sessionStorage.getItem('hockia-redirect-after-login')
      } catch {
        return null
      }
    })()

  // The status bar and the colour behind a rubber-band scroll follow the section.
  const tone = useNavTone()
  useEffect(() => {
    void setStatusBarForBackground(tone === 'dark' ? 'dark-bg' : 'light-bg')
    const root = document.documentElement
    root.classList.toggle('bg-night', tone === 'dark')
    return () => root.classList.remove('bg-night')
  }, [tone])

  // ── Funnel instrumentation (unchanged from the previous landing) ──────────
  const firedDepths = useRef<Set<number>>(new Set())
  useEffect(() => {
    const onScroll = () => {
      const doc = document.documentElement
      const scrollable = doc.scrollHeight - window.innerHeight
      if (scrollable <= 0) return
      const pct = Math.round((window.scrollY / scrollable) * 100)
      for (const mark of [25, 50, 75, 100]) {
        if (pct >= mark && !firedDepths.current.has(mark)) {
          firedDepths.current.add(mark)
          trackDbEvent('landing_scroll_depth', undefined, undefined, { pct: mark })
        }
      }
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  // Navigation itself belongs to the links; this only records the funnel
  // event, so cmd/middle-click still opens a new tab and is still counted.
  const handleCta = useCallback(
    (cta: 'create_profile' | 'open_roles_all' | 'open_role_teaser' | 'for_clubs', place: string) => {
      trackDbEvent('cta_click', undefined, undefined, { cta, location: place })
      if (cta === 'create_profile') trackSignupCtaClick(`landing_${place}`)
    },
    [],
  )

  // ── Redirect already-authenticated users out ──
  useEffect(() => {
    logger.debug('[LANDING] Auth state check', {
      hasUser: !!user, hasProfile: !!profile, profileStatus, authLoading,
    })
    if (authLoading) return

    if (user && profile) {
      // Open-redirect guard: `redirectTo` traces back to the untrusted
      // `?next=` param / location.state.from.
      const destination = safeRedirectPath(redirectTo, SIGNED_IN_START)
      try {
        sessionStorage.removeItem('hockia-redirect-after-login')
      } catch {
        /* noop */
      }
      // Replace: Back from Home must not return here and bounce forward again.
      navigate(destination, { replace: true })
    } else if (
      user && !profile &&
      (profileStatus === 'missing' || profileStatus === 'error' || profileStatus === 'loaded')
    ) {
      navigate('/complete-profile')
    }
  }, [user, profile, profileStatus, authLoading, navigate, redirectTo])

  // One address per language: a visitor reading Hockia in Spanish who lands on
  // the English address (an in-app link to "/") goes to the Spanish one.
  const spanish = currentLanguage() === 'es'
  if (spanish && !isNativeApp && !isSpanishHome(location.pathname) && !hasPersistedSession()) {
    return <Navigate to={{ pathname: HOME_PATHS.es, search: location.search, hash: location.hash }} state={location.state} replace />
  }

  const screens = spanish ? '/landing/es' : '/landing'
  const total = open?.total ?? 0
  const showList = !failed || !!open
  const countries = open?.countries ?? null

  return (
    <div className="min-h-screen bg-night text-night-ink">
      <PublicNav tone={tone} onJoin={() => handleCta('create_profile', 'nav')} />

      {/* Layout already provides the page's <main>. */}
      <div className="overflow-x-clip">
        <section aria-labelledby="hero-title" data-testid="hero" className="relative isolate flex min-h-[100svh] flex-col justify-end lg:max-h-[1100px] lg:min-h-[max(100svh,720px)]">
          {/* Two members, cut out of their own match photos on the page's night
              (permission: docs/design-handoff/decisions.md, 2026-10-26, 2026-12-20). */}
          <picture>
            <source media="(max-width: 1023px)" srcSet="/landing/hero-phone.webp" width={900} height={1120} />
            <img
              src="/landing/hero.webp"
              alt={t('hero.photo')}
              width={1200}
              height={1300}
              fetchPriority="high"
              className="absolute inset-x-0 top-0 -z-10 mx-auto h-[62%] w-full max-w-[560px] object-cover object-top [mask-image:linear-gradient(#000_50%,transparent_94%)] max-[359px]:[mask-image:linear-gradient(#000_36%,transparent_72%)] sm:[mask-composite:intersect] sm:[mask-image:linear-gradient(90deg,transparent,#000_18%,#000_90%,transparent),linear-gradient(#000_50%,transparent_94%)] lg:bottom-0 lg:left-auto lg:right-[max(0px,calc(50vw-760px))] lg:top-auto lg:mx-0 lg:h-[calc(100%-56px)] lg:w-[58%] lg:max-w-none lg:object-contain lg:object-[100%_100%] lg:[mask-composite:intersect] lg:[mask-image:linear-gradient(90deg,transparent,#000_16%,#000_88%,transparent),linear-gradient(#000_88%,transparent)]"
            />
          </picture>
          <div className={`${CONTAINER} pb-8 pt-[38svh] lg:pb-14 lg:pt-28`}>
            <h1 id="hero-title" className={`font-display text-[clamp(48px,15.6vw,84px)] font-bold leading-[0.94] tracking-[-0.045em] ${spanish ? 'lg:text-[clamp(72px,7vw,112px)]' : 'lg:text-[clamp(84px,8.4vw,132px)]'}`}>
              <Lines>{t('hero.title')}</Lines>
            </h1>
            <p className="mt-4 max-w-[26em] [text-wrap:pretty] text-[17px] leading-[26px] text-night-ink/85 lg:mt-7 lg:max-w-[min(26em,40vw)] lg:text-[21px] lg:leading-[31px]">
              {t('hero.lead')}
            </p>
            <div className="mt-6 flex flex-wrap gap-2.5 max-sm:[&>a]:px-[18px] max-sm:[&>a]:text-[15px] lg:mt-8 lg:gap-3">
              <Link to="/opportunities" onClick={() => handleCta('open_roles_all', 'hero')} className={PRIMARY_ON_DARK}>
                {total > 1 ? t('hero.seeTotal', { total }) : t('hero.see')}
              </Link>
              <a href="#clubs" onClick={() => handleCta('for_clubs', 'hero')} className={OUTLINE}>{t('hero.club')}</a>
            </div>
            <div className="mt-6 lg:mt-7"><Stores source="hero" /></div>
          </div>
        </section>

        {showList && open?.roles.length !== 0 && (
          <section aria-labelledby="open-title" className="pb-14 pt-20 lg:pb-24 lg:pt-32">
            <div className={CONTAINER}>
              <h2 id="open-title" className={`${H2} mb-10 lg:mb-16`}>
                <Lines>{total < 2 ? t('open.title') : countries && countries > 1 ? t('open.titleCountries', { total, countries }) : t('open.titleTotal', { total })}</Lines>
              </h2>
              <OpenRoles roles={open?.roles ?? null} onOpen={() => handleCta('open_role_teaser', 'list')} />
              <Link to="/opportunities" onClick={() => handleCta('open_roles_all', 'list')} className={`${OUTLINE} mt-10`}>{t('open.all')}</Link>
            </div>
          </section>
        )}

        {/* The white half: a sheet that comes up over the dark one. */}
        <div data-nav-tone="light" className="rounded-t-[32px] bg-surface-subtle px-3 pb-3 pt-3 text-ink-1 lg:rounded-t-[56px] lg:px-6 lg:pb-6 lg:pt-24">
          <div className="mx-auto max-w-[1440px] space-y-3 lg:space-y-6">
            <section id="players" aria-labelledby="players-title" className={`${CARD} grid scroll-mt-20 lg:grid-cols-2`}>
              <div className="flex flex-col items-start justify-center px-5 pb-10 pt-12 sm:px-8 lg:p-12 xl:p-20">
                <h2 id="players-title" className={H2}><Trans t={t} i18nKey="players.title" components={{ soft }} /></h2>
                <p className={LEAD}>{t('players.lead')}</p>
                <Link to="/signup" onClick={() => handleCta('create_profile', 'players')} className={`${PRIMARY} mt-8`}>{t('players.cta')}</Link>
              </div>
              <div className="relative h-[520px] overflow-hidden lg:h-auto lg:min-h-[720px]">
                <img src="/landing/dribble.webp" alt={t('players.photo')} width={1200} height={1500} loading="lazy" decoding="async" className="landing-zoom absolute inset-0 h-full w-full object-cover object-[100%_100%]" />
                <Phone src={`${screens}/profile.webp`} alt={t('players.screen')} className="absolute -bottom-32 left-4 !w-[200px] lg:-bottom-24 lg:left-10 lg:!w-[300px]" />
              </div>
            </section>

            <section id="clubs" aria-labelledby="clubs-title" className={`${CARD} grid scroll-mt-20 lg:grid-cols-2`}>
              <div className="flex flex-col items-start justify-center px-5 pb-10 pt-12 sm:px-8 lg:p-12 xl:p-20">
                <h2 id="clubs-title" className={H2}><Trans t={t} i18nKey="clubs.title" components={{ soft }} /></h2>
                <p className={LEAD}>{t('clubs.lead')}</p>
                <Link to="/signup" onClick={() => handleCta('create_profile', 'clubs')} className={`${PRIMARY} mt-8`}>{t('clubs.cta')}</Link>
              </div>
              <div className="relative h-[520px] overflow-hidden bg-surface-muted lg:h-auto lg:min-h-[720px]">
                <Phone src={`${screens}/opportunity.webp`} className="absolute inset-x-0 top-12 mx-auto !w-[min(280px,82%)] lg:top-20 lg:!w-[360px]" alt={t('clubs.screen')} />
              </div>
            </section>

            <section aria-labelledby="join-title" className="relative isolate flex min-h-[640px] flex-col justify-end overflow-hidden rounded-[32px] bg-night text-night-ink lg:min-h-[720px] lg:justify-center lg:rounded-[48px]">
              <img src="/landing/keeper.webp" alt={t('join.photo')} width={1400} height={1441} loading="lazy" decoding="async" className="absolute inset-x-0 top-0 -z-10 h-[56%] w-full object-cover object-[60%_70%] [mask-image:linear-gradient(#000_60%,transparent)] lg:left-auto lg:h-full lg:w-[58%] lg:object-[50%_100%] lg:[mask-image:linear-gradient(90deg,transparent,#000_36%)]" />
              <div className="flex flex-col items-start px-5 pb-10 pt-[320px] sm:px-8 lg:max-w-[60%] lg:p-12 xl:p-20">
                <h2 id="join-title" className={H2}>{t('join.title')}</h2>
                <p className="mt-5 max-w-[30em] text-[17px] leading-[26px] text-night-ink/85 lg:mt-7 lg:max-w-[min(26em,40vw)] lg:text-[20px] lg:leading-[30px]">{t('join.lead')}</p>
                <Link to="/signup" onClick={() => handleCta('create_profile', 'closing_cta')} className={`${PRIMARY_ON_DARK} mt-8`}>{t('join.cta')}</Link>
                <div className="mt-6"><Stores source="closing" /></div>
              </div>
            </section>
          </div>
        </div>
      </div>

      <PublicFooter />
    </div>
  )
}
