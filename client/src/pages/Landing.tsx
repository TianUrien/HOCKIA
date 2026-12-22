import { useCallback, useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate, useLocation, Link } from 'react-router-dom'
import { Capacitor } from '@capacitor/core'
import FiveRoles from '@/components/landing/FiveRoles'
import ForClubs from '@/components/landing/ForClubs'
import InTouch from '@/components/landing/InTouch'
import OpenNow, { Crest } from '@/components/landing/OpenNow'
import PublicNav from '@/components/public/PublicNav'
import PublicFooter from '@/components/public/PublicFooter'
import Lines from '@/components/public/Lines'
import Stores from '@/components/public/Stores'
import JoinCard from '@/components/public/JoinCard'
import { CONTAINER, OUTLINE, PRIMARY_ON_DARK } from '@/components/public/look'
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
import { bakedRoles, fetchLandingRoles, handOver, isPrerendering, type LandingRoles } from '@/lib/landingRoles'

/**
 * Landing: the public home page ("Night", founder choice 2026-12-20, after
 * turning down the coloured club tiles of the same day).
 *
 * Rebuilt 2026-12-22 (founder: more premium, better information and motion,
 * every role, and how clubs and players reach each other), on what his own
 * posts showed: the ones people share name a country, its clubs with their
 * crests, and the positions they need. In order: one strong photo and who is
 * looking now; the clubs by country; how a player and a club reach each other,
 * in three screens; the clubs' own door; the five roles; both stores.
 * Dark, white, dark, white. Photos and their licence: docs/design-handoff/decisions.md.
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

/** The baked list first, then the live one. A failed read keeps what is there. */
function useLandingRoles(): { open: LandingRoles | null; failed: boolean } {
  const [open, setOpen] = useState<LandingRoles | null>(bakedRoles)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let cancelled = false
    fetchLandingRoles().then(
      (live) => {
        handOver(live)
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
    (cta: 'create_profile' | 'open_roles_all' | 'open_role_teaser' | 'for_clubs' | 'see_players', place: string) => {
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
  const crests = [...new Set(open?.countries.flatMap((c) => c.clubs.map((club) => club.crestUrl)).filter((url) => url !== null))].slice(0, 7)

  return (
    <div className="min-h-screen bg-night text-night-ink">
      <PublicNav tone={tone} onJoin={() => handleCta('create_profile', 'nav')} />

      {/* Layout already provides the page's <main>. */}
      <div className="overflow-x-clip">
        <section aria-labelledby="hero-title" data-testid="hero" className="relative isolate flex min-h-[100svh] flex-col justify-end lg:max-h-[1100px] lg:min-h-[max(100svh,720px)]">
          {/* The photo runs into the page's night on the side of the words. On phones it fills the space above the title, so the ball always stays whole and clear of it. */}
          <picture className="relative -z-10 block min-h-[max(33svh,210px)] flex-1 lg:static lg:min-h-0 lg:flex-none">
            <source media="(max-width: 1023px)" srcSet="/landing/dribble-phone.webp" width={720} height={770} />
            <img
              src="/landing/dribble.webp"
              alt={t('hero.photo')}
              width={1500}
              height={1875}
              fetchPriority="high"
              className="landing-hero absolute inset-x-0 top-0 -z-10 h-full w-full object-cover object-bottom [mask-image:linear-gradient(#000_92%,rgb(0_0_0/0.8)_95%,transparent)] lg:left-auto lg:h-full lg:w-[60%] lg:[mask-composite:intersect] lg:[mask-image:linear-gradient(90deg,transparent,#000_38%),linear-gradient(#000_74%,transparent)]"
            />
          </picture>
          <div className={`${CONTAINER} pb-8 pt-3 lg:pb-14 lg:pt-28`}>
            <h1 id="hero-title" className={`font-display text-[clamp(48px,15.6vw,84px)] font-bold leading-[1.06] tracking-[-0.045em] ${spanish ? 'lg:text-[clamp(72px,7vw,112px)]' : 'lg:text-[clamp(84px,8.4vw,132px)]'}`}>
              <Lines>{t('hero.title')}</Lines>
            </h1>
            <p className="mt-4 max-w-[26em] [text-wrap:pretty] text-[17px] leading-[26px] text-night-ink/85 lg:mt-7 lg:max-w-[min(26em,40vw)] lg:text-[21px] lg:leading-[31px]">
              {t('hero.lead')}
            </p>
            {crests.length > 3 && (
              <div className="mt-5 flex items-center gap-3 max-[374px]:hidden [@media(max-height:679px)]:hidden lg:mt-8 lg:gap-4 lg:[@media(max-height:799px)]:hidden">
                <span className="flex gap-1.5 lg:gap-2">
                  {crests.map((url, i) => <Crest key={url} url={url} className={`landing-crest h-9 w-9 lg:h-[52px] lg:w-[52px] ${i > 4 ? 'max-sm:hidden' : ''}`} />)}
                </span>
                <span className="max-w-[9em] text-[15px] font-semibold leading-5 lg:max-w-none lg:text-[18px] lg:leading-6">{t('hero.clubs', { count: open?.clubs ?? 0 })}</span>
              </div>
            )}
            <div className="mt-6 flex flex-wrap gap-2.5 max-sm:[&>a]:px-4 max-sm:[&>a]:text-[15px] lg:mt-8 lg:gap-3">
              <Link to="/opportunities" onClick={() => handleCta('open_roles_all', 'hero')} className={PRIMARY_ON_DARK}>
                {total > 1 ? t('hero.seeTotal', { total }) : t('hero.see')}
              </Link>
              <a href="#clubs" onClick={() => handleCta('for_clubs', 'hero')} className={OUTLINE}>{t('hero.club')}</a>
            </div>
            <div className="mt-6 lg:mt-7"><Stores source="landing_hero" /></div>
          </div>
        </section>

        {/* The white parts are sheets that come up over the dark ones. */}
        {showList && open?.countries.length !== 0 && (
          <div data-nav-tone="light" className="relative rounded-[32px] bg-surface-subtle text-ink-1 lg:rounded-[56px]">
            <OpenNow open={open} onOpen={() => handleCta('open_role_teaser', 'list')} onAll={() => handleCta('open_roles_all', 'list')} />
          </div>
        )}

        <InTouch screens={screens} />

        <div data-nav-tone="light" className="rounded-t-[32px] bg-surface-subtle px-3 pb-3 pt-3 text-ink-1 lg:rounded-t-[56px] lg:px-6 lg:pb-6 lg:pt-6">
          <div className="mx-auto max-w-[1440px] space-y-3 lg:space-y-6">
            <ForClubs screens={screens} onJoin={() => handleCta('create_profile', 'clubs')} onSee={() => handleCta('see_players', 'clubs')} />
            <FiveRoles screens={screens} onJoin={(role) => handleCta('create_profile', role)} />
            <JoinCard source="landing_closing" onJoin={() => handleCta('create_profile', 'closing_cta')} />
          </div>
        </div>
      </div>

      <PublicFooter />
    </div>
  )
}
