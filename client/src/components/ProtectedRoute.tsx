import { useEffect } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuthStore } from '@/lib/auth'
import { IS_NATIVE } from '@/lib/isNative'
import { logger } from '@/lib/logger'
import { hasPersistedSession } from '@/lib/persistedSession'
import { isPaintedPage } from '@/lib/publicHome'
import { PageLoader } from '@/components/PageLoader'

interface ProtectedRouteProps {
  children: React.ReactNode
}

const PUBLIC_ROUTES = ['/', '/es', '/signup', '/signin', '/verify-email', '/auth/callback', '/forgot-password', '/reset-password', '/privacy-policy', '/terms', '/delete-account', '/developers', '/about', '/faq', '/offline', '/opportunities', '/community', '/world', '/investors', '/invite', '/brands', '/marketplace', '/post', '/players', '/coaches', '/clubs', '/umpires', '/members', '/email-action', '/juniors-waitlist', '/oauth/consent']

/**
 * ProtectedRoute - Centralized auth guard
 *
 * Uses global auth store (useAuthStore) instead of local state
 * to prevent duplicate auth listeners and state management conflicts.
 *
 * PUBLIC ROUTES (no auth required):
 * - /                    Landing page (hero + CTAs only after 2026 redesign)
 * - /es                  The landing page in Spanish
 * - /signup              Role selection → AuthScreen in signup mode
 * - /signin              AuthScreen in signin mode (added in redesign)
 * - /verify-email        Email verification instructions
 * - /auth/callback       OAuth/email verification handler
 * - /forgot-password     Password reset request
 * - /reset-password      Password reset form
 * - /privacy-policy      Legal page
 * - /terms               Legal page  
 * - /developers          API documentation
 * - /about, /faq         What Hockia is; frequently asked questions
 * - /offline             PWA offline fallback
 * - /opportunities/*     Public vacancy listings (read-only)
 * - /community/*         Public Q&A (read-only)
 * - /world/*             Country/league/club directory (read-only)
 * - /brands/*            Brand directory, profiles, and feed (read-only)
 * - /players/*           Public player profiles (shareable externally)
 * - /coaches/*           Public coach profiles (shareable externally)
 * - /clubs/*             Public club profiles (shareable externally)
 * - /umpires/*           Public umpire profiles (shareable externally)
 * - /members/*           Public member profiles (alias, shareable externally)
 *
 * PROTECTED ROUTES (require authentication):
 * - /dashboard/*         User dashboard & profile
 * - /messages/*          Messaging
 * - /settings            User settings
 * - /complete-profile    Onboarding
 * - /admin/*             Admin portal
 * - /inbox/*, /pulse     Member inbox and activity
 * - /applications/*      Signing confirmation
 * - /opportunities/applications  "My applications" (under the public prefix)
 * 
 * IMPORTANT: Never redirect from /auth/callback or /verify-email
 * before auth processing completes
 * 
 * Uses shallow selectors to minimize re-renders
 */
// Routes an authenticated-but-NOT-onboarded account may still reach: the
// onboarding itself, auth plumbing, legal pages (linked from onboarding),
// and the email-action/waitlist endpoints. Everything else redirects to
// onboarding until it is completed.
// Every surface that genuinely requires auth, by prefix. A path matching
// neither this list nor PUBLIC_ROUTES is an unknown URL and falls through to
// the router's `*` NotFoundPage instead of bouncing anon visitors to the
// landing page (soft-404). Keep in step with the route table in App.tsx.
const PROTECTED_ROUTE_PREFIXES = [
  '/home', '/dashboard', '/messages', '/settings', '/notifications',
  '/search', '/discover', '/discovery', '/complete-profile', '/admin',
  // Release audit 2026-10-05: these three were in neither list, so a
  // signed-out or expired-session visitor got an empty Inbox / Pulse / "This
  // signing isn't available." instead of sign-in, and was not brought back.
  '/inbox', '/pulse', '/applications',
  // Brand offers for members (Phase 2): the detail is members-only, like the
  // RPC behind it (get_brand_offer_detail is not granted to anon).
  '/offers',
]

// Personal pages that live UNDER a public prefix. "My applications" sits at
// /opportunities/applications, inside the public /opportunities listings, so
// the prefix match alone would let a signed-out visitor see the page shell.
// Checked before the public-route match. Exact paths (plus sub-paths).
const PROTECTED_EXACT_ROUTES = ['/opportunities/applications', '/community/brands/need']

const ONBOARDING_EXEMPT_ROUTES = [
  // '/brands/onboarding' is the ONE onboarding surface that lives outside
  // /complete-profile: brands finish signup there (CompleteProfile redirects
  // role='brand' → /brands/onboarding). Without it in this list the gate
  // below bounces the un-onboarded brand to /complete-profile, which bounces
  // it right back — an infinite loop that made brand signup impossible.
  '/complete-profile', '/brands/onboarding', '/auth/callback', '/verify-email',
  '/terms', '/privacy-policy', '/delete-account', '/offline', '/email-action', '/juniors-waitlist',
  // A recovery link signs the account in and lands on /reset-password; an
  // un-onboarded account was bounced to set-up before it could set the new
  // password (release audit 2026-10-05, finding 17).
  '/reset-password',
]

export default function ProtectedRoute({ children }: ProtectedRouteProps) {
  const location = useLocation()
  const user = useAuthStore(state => state.user)
  const profile = useAuthStore(state => state.profile)
  const profileStatus = useAuthStore(state => state.profileStatus)
  const loading = useAuthStore(state => state.loading)

  useEffect(() => {
    logger.debug('[PROTECTED_ROUTE]', {
      path: location.pathname,
      loading,
      hasUser: !!user,
      isPublic: PUBLIC_ROUTES.some(route => route === '/' ? location.pathname === '/' : location.pathname === route || location.pathname.startsWith(route + '/'))
    })
  }, [location.pathname, loading, user])

  // Show loading while checking auth. On NATIVE this continues the system
  // launch screen (violet + white mark) instead of a gray spinner, so a cold
  // launch is one uninterrupted splash: system splash → this → the right
  // screen. Part of the 2026-08-17 launch-flicker fix — no unauthenticated
  // (or off-brand) frame may paint while the session restores.
  //
  // The website's painted pages with no stored session are the exception: nobody
  // can turn out to be signed in, and the prerendered page is already on
  // screen. A loader here wiped it for a moment on every visit.
  const isSignedOutVisit = !IS_NATIVE && isPaintedPage(location.pathname) && !hasPersistedSession()
  if (loading && !isSignedOutVisit) {
    // The route's own loader is the same one, so the two read as one wait.
    return <PageLoader />
  }

  // ONBOARDING GATE (the founder's age-gate decision 3, 2026-07-11): an authenticated
  // account must finish onboarding — which contains the 18+ DOB step — before
  // reaching ANY surface, public pages included. Leaving and returning resumes
  // at onboarding. Applies only once the profile row has loaded (no redirect
  // flicker mid-fetch); server-side RLS already keeps these accounts invisible
  // and uncontactable, this closes the browse path.
  //
  // Same gate for a signed-in account with NO profile row yet (profileStatus
  // 'missing': brand-new, role not chosen). Without it a fresh account could
  // open /home, /search, /messages or /settings before choosing a role
  // (release audit 2026-10-05, finding 2). 'fetching' / 'idle' are not
  // gated (no flicker mid-fetch); 'error' is left to the pages' retry UI.
  const profileRowMissing = !profile && profileStatus === 'missing'
  if (user && ((profile && !profile.onboarding_completed) || profileRowMissing)) {
    const isOnboardingExempt = ONBOARDING_EXEMPT_ROUTES.some(route =>
      location.pathname === route || location.pathname.startsWith(route + '/'))
    if (!isOnboardingExempt) {
      return <Navigate to="/complete-profile" replace />
    }
  }

  const isProtectedExactRoute = PROTECTED_EXACT_ROUTES.some(route =>
    location.pathname === route || location.pathname.startsWith(route + '/'))

  // Check if current route is public (exact match for /, prefix match for others)
  const isPublicRoute = !isProtectedExactRoute && PUBLIC_ROUTES.some(route => {
    if (route === '/') return location.pathname === '/'
    // Ensure prefix match doesn't collide: /opportunities must not match /opportunities-admin
    return location.pathname === route || location.pathname.startsWith(route + '/')
  })

  // Public routes - allow access regardless of auth status
  if (isPublicRoute) {
    return <>{children}</>
  }

  // Unknown routes: neither public nor any protected surface. Fall through to
  // the router so the `*` NotFoundPage renders. Without this, a logged-out
  // visitor with a typo'd or dead link was silently redirected to the landing
  // page — a soft-404 with no feedback that the link was wrong (and the bad
  // path was even stored as their post-login redirect target). The 404 page
  // carries no data, so letting anon reach it is safe by construction.
  const isKnownProtectedRoute = isProtectedExactRoute || PROTECTED_ROUTE_PREFIXES.some(route =>
    location.pathname === route || location.pathname.startsWith(route + '/'))
  if (!isKnownProtectedRoute) {
    return <>{children}</>
  }

  // Protected routes - require authentication
  if (!user) {
    // Store intended destination for redirect after login (state for email/password, sessionStorage for OAuth)
    try { sessionStorage.setItem('hockia-redirect-after-login', location.pathname) } catch { /* noop */ }
    return <Navigate to="/" state={{ from: location.pathname }} replace />
  }

  return <>{children}</>
}
