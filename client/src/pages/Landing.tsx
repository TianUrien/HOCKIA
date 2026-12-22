import { useCallback, useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate, useLocation, Link } from 'react-router-dom'
import { Capacitor } from '@capacitor/core'
import ClubStrip from '@/components/landing/ClubStrip'
import InTouch from '@/components/landing/InTouch'
import OpenNow from '@/components/landing/OpenNow'
import RoleBanners from '@/components/landing/RoleBanners'
import RoleTiles from '@/components/landing/RoleTiles'
import PublicNav from '@/components/public/PublicNav'
import PublicFooter from '@/components/public/PublicFooter'
import Lines from '@/components/public/Lines'
import Stores from '@/components/public/Stores'
import JoinCard from '@/components/public/JoinCard'
import { OUTLINE, PRIMARY_ON_DARK } from '@/components/public/look'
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
import { bakedCommunity, bakedPlayers, bakedRoles, fetchCommunity, fetchLandingRoles, fetchPlayersOpen, handOver, isPrerendering, type Community, type LandingRoles } from '@/lib/landingRoles'

/**
 * Landing: the public home page.
 *
 * Third version (founder, 2026-12-22): whoever arrives sees a real field
 * hockey community at once, the way a marketplace shows its shops. A banner
 * with its button, one door per role, the crests of the clubs, the clubs
 * looking right now by country, one banner per role, how a player and a club
 * reach each other, and both stores. White, with the night photo of the first
 * version in the banner. It follows what his own posts showed: people share
 * the ones with clubs, crests and countries. Photos, 3D objects and what was
 * turned down: docs/design-handoff/decisions.md.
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

/** The clubs, the brands and how many players are open to play. Baked first, then live. */
function useCommunity(): { community: Community | null; players: number } {
  const [community, setCommunity] = useState<Community | null>(bakedCommunity)
  const [players, setPlayers] = useState(() => bakedPlayers() ?? 0)
  useEffect(() => {
    let cancelled = false
    fetchCommunity().then(
      (live) => { handOver({ community: live }); if (!cancelled) setCommunity(live) },
      (err) => logger.debug('[Landing] clubs unavailable', err),
    )
    fetchPlayersOpen().then(
      (live) => { handOver({ players: live }); if (!cancelled) setPlayers(live) },
      (err) => logger.debug('[Landing] available players unavailable', err),
    )
    return () => { cancelled = true }
  }, [])
  return { community, players }
}

export default function Landing() {
  const t = useLandingT()
  const navigate = useNavigate()
  const location = useLocation()
  const { user, profile, profileStatus, loading: authLoading } = useAuthStore()
  const { open, failed } = useLandingRoles()
  const { community, players } = useCommunity()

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
  const tone = useNavTone('light')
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
    (cta: 'create_profile' | 'open_roles_all' | 'open_role_teaser' | 'role_tile' | 'clubs', place: string) => {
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

  return (
    <div className="min-h-screen bg-white text-ink-1">
      <PublicNav plain tone={tone} onJoin={() => handleCta('create_profile', 'nav')} />

      {/* Layout already provides the page's <main>. */}
      <div className="overflow-x-clip">
        <div data-nav-tone="light">
          <div className="px-3 pt-[calc(env(safe-area-inset-top)+68px)] lg:px-[max(24px,calc((100vw-1440px)/2+24px))] lg:pt-[84px]">
            <section aria-labelledby="hero-title" data-testid="hero" className="relative isolate flex flex-col justify-end overflow-hidden rounded-[28px] bg-night text-night-ink lg:min-h-[clamp(360px,44svh,500px)] lg:rounded-[40px]">
              {/* On phones the photo has its own room above the title, so the ball always stays whole. */}
              <picture className="relative -z-10 block h-[clamp(120px,17svh,230px)] lg:static lg:h-auto">
                <source media="(max-width: 1023px)" srcSet="/landing/dribble-phone.webp" width={720} height={770} />
                <img
                  src="/landing/dribble.webp"
                  alt={t('hero.photo')}
                  width={1500}
                  height={1875}
                  fetchPriority="high"
                  className="landing-hero absolute inset-x-0 top-0 -z-10 h-full w-full object-cover object-bottom [mask-image:linear-gradient(#000_88%,transparent)] lg:left-auto lg:w-[56%] lg:object-[50%_96%] lg:[mask-image:linear-gradient(90deg,transparent,#000_42%)]"
                />
              </picture>
              <div className="px-5 pb-6 pt-3 lg:px-12 lg:py-9">
                <h1 id="hero-title" className={`font-display font-bold leading-[1.04] tracking-[-0.045em] [text-wrap:balance] max-lg:[&_br]:hidden ${spanish ? 'text-[clamp(36px,11.2vw,60px)] lg:text-[clamp(46px,4.5vw,72px)]' : 'text-[clamp(38px,12vw,64px)] lg:text-[clamp(56px,5.5vw,88px)]'}`}>
                  <Lines>{t('hero.title')}</Lines>
                </h1>
                <p className="mt-3 max-w-[27em] [text-wrap:pretty] text-[16px] leading-6 text-night-ink/85 lg:mt-4 lg:text-[19px] lg:leading-[28px]">{t('hero.lead')}</p>
                <div className="mt-5 flex flex-wrap items-center gap-2.5 max-sm:[&>a]:px-4 max-sm:[&>a]:text-[15px] lg:mt-6 lg:gap-3">
                  <Link to="/opportunities" onClick={() => handleCta('open_roles_all', 'hero')} className={PRIMARY_ON_DARK}>
                    {total > 1 ? t('hero.seeTotal', { total }) : t('hero.see')}
                  </Link>
                  <Link to="/signup" onClick={() => handleCta('create_profile', 'hero')} className={`${OUTLINE} max-sm:hidden`}>{t('hero.join')}</Link>
                  <span className="max-lg:mt-1 max-lg:w-full lg:ml-3"><Stores source="landing_hero" /></span>
                </div>
              </div>
            </section>
          </div>

          {/* On a phone the crests come first: they must be on the first screen. */}
          <div className="mt-5 flex flex-col-reverse gap-6 lg:mt-5 lg:flex-col lg:gap-7">
            <RoleTiles onOpen={() => handleCta('role_tile', 'tiles')} />
            {community && community.clubs.length > 3 && <ClubStrip clubs={community.clubs} total={community.clubTotal} onOpen={() => handleCta('clubs', 'strip')} />}
          </div>

          {showList && open?.countries.length !== 0 && (
            <div className="mt-14 lg:mt-24"><OpenNow open={open} onOpen={() => handleCta('open_role_teaser', 'list')} onAll={() => handleCta('open_roles_all', 'list')} /></div>
          )}

          <div className="mt-16 pb-16 lg:mt-28 lg:pb-28"><RoleBanners screens={screens} players={players} brands={community?.brands ?? []} onJoin={(role) => handleCta('create_profile', role)} /></div>
        </div>

        <InTouch screens={screens} />

        <div data-nav-tone="light" className="px-3 py-3 lg:px-6 lg:py-6">
          <div className="mx-auto max-w-[1440px]"><JoinCard source="landing_closing" onJoin={() => handleCta('create_profile', 'closing_cta')} /></div>
        </div>
      </div>

      <PublicFooter />
    </div>
  )
}
