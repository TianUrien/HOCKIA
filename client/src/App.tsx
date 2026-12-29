import { useState, useEffect, useRef, Suspense } from 'react'
import { takeStackNavigation } from '@/lib/navChrome'
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigationType, useParams } from 'react-router-dom'
import { TypedTextOutOfAddress } from '@/components/TypedTextOutOfAddress'
import { initializeAuth } from '@/lib/auth'
import { logger } from '@/lib/logger'
import { initGA, trackPageView } from '@/lib/analytics'
import * as Sentry from '@sentry/react'
// Direct imports, not the '@/components' barrel: through the barrel the bundler
// kept every component with a top-level effect in the start-up chunk
// (EditProfileModal, JourneyTab, CommentsTab... and their catalogs).
import ProtectedRoute from '@/components/ProtectedRoute'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { HockiaHelpLine } from '@/components/HockiaHelpLine'
import Layout from '@/components/Layout'
import SentryTestButton from '@/components/SentryTestButton'
import RecruiterOnlyRoute from '@/components/RecruiterOnlyRoute'
import ToastContainer from '@/components/ToastContainer'
import { BlockReasonSheet } from '@/components/safety/BlockReasonSheet'
import UploadIndicator from '@/components/UploadIndicator'
import { ImageCropProvider } from '@/components/media/ImageCropProvider'
import { ProfileImagePreviewProvider } from '@/components/ProfileImagePreviewProvider'
import InstallPrompt from '@/components/InstallPrompt'
import CookieConsent from '@/components/CookieConsent'
import { RouteMeta } from './components/RouteMeta'
import PushPrompt from '@/components/PushPrompt'
import NativeUpdatePrompt from '@/components/NativeUpdatePrompt'
import UpdateOnNavigate from '@/components/UpdateOnNavigate'
import AppRatingPrompt from '@/components/AppRatingPrompt'
import { GlobalHockiaAiSheet } from '@/components/hockiaAi/GlobalHockiaAiSheet'
import { DiscoverRedirect } from '@/components/hockiaAi/DiscoverRedirect'
import { useEngagementTracking } from '@/hooks/useEngagementTracking'
import { trackDbEvent } from '@/lib/trackDbEvent'
import { recordEntryTouch } from '@/lib/attribution'
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts'
import { AboutRoute, DevelopersRoute, FaqRoute, LandingRoute } from '@/lib/landingRoute'
import NativeWelcome from '@/pages/NativeWelcome'
import { IS_NATIVE } from '@/lib/isNative'
import { PageLoader } from '@/components/PageLoader'
import SignUp from '@/pages/SignUp'
import CreateWithEmail from '@/pages/CreateWithEmail'
import AuthScreen from '@/pages/AuthScreen'
import AuthCallback from '@/pages/AuthCallback'
import VerifyEmail from '@/pages/VerifyEmail'
import ForgotPassword from '@/pages/ForgotPassword'
import ResetPassword from '@/pages/ResetPassword'
import PrivacyPolicy from '@/pages/PrivacyPolicy'
import Terms from '@/pages/Terms'
import OfflinePage from '@/pages/OfflinePage'
import TermsGate from '@/components/TermsGate'
import ShortLinkGate from '@/components/ShortLinkGate'
import { MarketplaceEntry } from '@/components/camps/MarketplaceEntry'
import { lazyWithRetry } from '@/lib/lazyWithRetry'
import { useContactModal } from '@/lib/contact'
import { useGetReady } from '@/components/marketplace/getReadyStore'
import NativeDeepLinkRouter from '@/components/NativeDeepLinkRouter'
import NativePushBridge from '@/components/NativePushBridge'
import AgeGate from '@/components/AgeGate'
import { loadOpportunityDetail } from '@/lib/prefetchRole'
import { rememberEntry } from '@/lib/returnTo'
import { useAppKeyboardVar, useRevealFocusedField } from '@/hooks/useKeyboardInset'
import { CreateStartHost } from '@/components/create/CreateStartHost'

// Lazy load heavy components
// Neither is on a first-paint path: Settings sits behind the profile gear,
// Developers behind a footer link. Kept out of the eager shell so the
// initial-load gzip budget keeps headroom (2026-09-21: 477KB / 480KB).
const SettingsPage = lazyWithRetry(() => import('@/pages/SettingsPage'))
const DeleteAccountPage = lazyWithRetry(() => import('@/pages/DeleteAccountPage'))
const ContactModal = lazyWithRetry(() => import('@/components/ContactModal'))
const KeyboardShortcutsModal = lazyWithRetry(() => import('@/components/KeyboardShortcutsModal'))
const GetReadySheet = lazyWithRetry(() => import('@/components/marketplace/GetReadySheet').then((m) => ({ default: m.GetReadySheet })))
const OAuthConsentPage = lazyWithRetry(() => import('@/pages/OAuthConsentPage'))
const CompleteProfile = lazyWithRetry(() => import('@/pages/CompleteProfile'))
const DashboardRouter = lazyWithRetry(() => import('@/pages/DashboardRouter'))
const HomePage = lazyWithRetry(() => import('@/pages/HomePage'))
const OpportunitiesEntry = lazyWithRetry(() => import('@/pages/ClubRecruitingRoutes').then((m) => ({ default: m.OpportunitiesEntry })))
const OpportunitiesCountryEntry = lazyWithRetry(() => import('@/pages/ClubRecruitingRoutes').then((m) => ({ default: m.OpportunitiesCountryEntry })))
const CountryWordRedirect = lazyWithRetry(() => import('@/pages/ClubRecruitingRoutes').then((m) => ({ default: m.CountryWordRedirect })))
// Same import function the role cards prefetch with (lib/prefetchRole).
const OpportunityDetailPage = lazyWithRetry(loadOpportunityDetail)
const CommunityPage = lazyWithRetry(() => import('@/pages/CommunityPage'))
const QuestionDetailPage = lazyWithRetry(() => import('@/pages/QuestionDetailPage'))
const ApplicantsEntry = lazyWithRetry(() => import('@/pages/ClubRecruitingRoutes').then((m) => ({ default: m.ApplicantsEntry })))
const ApplicantReviewEntry = lazyWithRetry(() => import('@/pages/ClubRecruitingRoutes').then((m) => ({ default: m.ApplicantReviewEntry })))
const PostRoleEntry = lazyWithRetry(() => import('@/pages/ClubRecruitingRoutes').then((m) => ({ default: m.PostRoleEntry })))
const RolePostedEntry = lazyWithRetry(() => import('@/pages/ClubRecruitingRoutes').then((m) => ({ default: m.RolePostedEntry })))
const HockiaSuggestsEntry = lazyWithRetry(() => import('@/pages/ClubRecruitingRoutes').then((m) => ({ default: m.HockiaSuggestsEntry })))
const FindPlayersEntry = lazyWithRetry(() => import('@/pages/ClubRecruitingRoutes').then((m) => ({ default: m.FindPlayersEntry })))
const ShortlistEntry = lazyWithRetry(() => import('@/pages/ClubRecruitingRoutes').then((m) => ({ default: m.ShortlistEntry })))
const ClubEditEntry = lazyWithRetry(() => import('@/pages/ClubRecruitingRoutes').then((m) => ({ default: m.ClubEditEntry })))
const ShortlistsIndexPage = lazyWithRetry(() => import('@/pages/ShortlistsIndexPage'))
const ShortlistDetailPage = lazyWithRetry(() => import('@/pages/ShortlistDetailPage'))
const PublicPlayerProfile = lazyWithRetry(() => import('@/pages/PublicPlayerProfile'))
const PublicClubProfile = lazyWithRetry(() => import('@/pages/PublicClubProfile'))
const PublicUmpireProfile = lazyWithRetry(() => import('@/pages/PublicUmpireProfile'))
const MessagesPage = lazyWithRetry(() => import('@/pages/MessagesPage'))
const InboxPage = lazyWithRetry(() => import('@/pages/InboxPage'))
const MyApplicationsPage = lazyWithRetry(() => import('@/pages/MyApplicationsPage'))
// D4.5 / D4.6: the player confirms a signing (own chunk).
const ConfirmSigningPage = lazyWithRetry(() => import('@/pages/ConfirmSigningPage'))
const SearchPage = lazyWithRetry(() => import('@/pages/SearchPage'))

// World directory pages
const WorldPage = lazyWithRetry(() => import('@/pages/WorldPage'))
const WorldCountryPage = lazyWithRetry(() => import('@/pages/WorldCountryPage'))
const WorldProvincePage = lazyWithRetry(() => import('@/pages/WorldProvincePage'))
const WorldLeaguePage = lazyWithRetry(() => import('@/pages/WorldLeaguePage'))
const WorldClubPage = lazyWithRetry(() => import('@/pages/WorldClubPage'))
const PostPage = lazyWithRetry(() => import('@/pages/PostPage'))

// Brand pages
const BrandProfilePage = lazyWithRetry(() => import('@/pages/BrandProfilePage'))
const BrandIdRedirect = lazyWithRetry(() => import('@/pages/BrandIdRedirect'))
const BrandOnboardingPage = lazyWithRetry(() => import('@/pages/BrandOnboardingPage'))
// BrandDashboardPage was the legacy /dashboard/brand page; replaced by the
// rich BrandDashboard component used by DashboardRouter at /dashboard/profile.
// Import removed; legacy route now redirects.
const NeedPage = lazyWithRetry(() => import('@/pages/NeedPage'))
const BrandOffersPage = lazyWithRetry(() => import('@/pages/BrandOffersPage'))
const BrandResultsPage = lazyWithRetry(() => import('@/pages/BrandResultsPage'))
const CampaignReportPage = lazyWithRetry(() => import('@/pages/CampaignReportPage'))
const BrandAmbassadorsPage = lazyWithRetry(() => import('@/pages/BrandAmbassadorsPage'))
const BrandPartnershipsPage = lazyWithRetry(() => import('@/pages/BrandPartnershipsPage'))
const OfferDetailPage = lazyWithRetry(() => import('@/pages/OfferDetailPage'))

// Lazy load admin components (code splitting)
const AdminGuard = lazyWithRetry(() => import('@/features/admin/components/AdminGuard').then(m => ({ default: m.AdminGuard })))
const AdminLayout = lazyWithRetry(() => import('@/features/admin/components/AdminLayout').then(m => ({ default: m.AdminLayout })))
const AdminOverview = lazyWithRetry(() => import('@/features/admin/pages/AdminOverview').then(m => ({ default: m.AdminOverview })))
const AdminMap = lazyWithRetry(() => import('@/features/admin/pages/AdminMap').then(m => ({ default: m.AdminMap })))
const AdminGoals = lazyWithRetry(() => import('@/features/admin/pages/AdminGoals').then(m => ({ default: m.AdminGoals })))
const AdminPeople = lazyWithRetry(() => import('@/features/admin/pages/AdminPeople').then(m => ({ default: m.AdminPeople })))
const AdminPeopleCountries = lazyWithRetry(() => import('@/features/admin/pages/AdminPeopleCountries').then(m => ({ default: m.AdminPeopleCountries })))
const AdminPeopleGender = lazyWithRetry(() => import('@/features/admin/pages/AdminPeopleGender').then(m => ({ default: m.AdminPeopleGender })))
const AdminDataIssues = lazyWithRetry(() => import('@/features/admin/pages/AdminDataIssues').then(m => ({ default: m.AdminDataIssues })))
const AdminDirectory = lazyWithRetry(() => import('@/features/admin/pages/AdminDirectory').then(m => ({ default: m.AdminDirectory })))
const AdminAuditLog = lazyWithRetry(() => import('@/features/admin/pages/AdminAuditLog').then(m => ({ default: m.AdminAuditLog })))
const AdminReports = lazyWithRetry(() => import('@/features/admin/pages/AdminReports').then(m => ({ default: m.AdminReports })))
const AdminSettings = lazyWithRetry(() => import('@/features/admin/pages/AdminSettings').then(m => ({ default: m.AdminSettings })))
const AdminOpportunitiesSummary = lazyWithRetry(() => import('@/features/admin/pages/AdminOpportunitiesSummary').then(m => ({ default: m.AdminOpportunitiesSummary })))
const AdminUsage = lazyWithRetry(() => import('@/features/admin/pages/AdminUsage').then(m => ({ default: m.AdminUsage })))
const AdminUsageRetention = lazyWithRetry(() => import('@/features/admin/pages/AdminUsageRetention').then(m => ({ default: m.AdminUsageRetention })))
const AdminUsageActive = lazyWithRetry(() => import('@/features/admin/pages/AdminUsageActive').then(m => ({ default: m.AdminUsageActive })))
const AdminCosts = lazyWithRetry(() => import('@/features/admin/pages/AdminCosts').then(m => ({ default: m.AdminCosts })))
const AdminUsageMessages = lazyWithRetry(() => import('@/features/admin/pages/AdminUsageMessages').then(m => ({ default: m.AdminUsageMessages })))
const AdminOpportunities = lazyWithRetry(() => import('@/features/admin/pages/AdminOpportunities').then(m => ({ default: m.AdminOpportunities })))
const AdminOpportunityDetail = lazyWithRetry(() => import('@/features/admin/pages/AdminOpportunityDetail').then(m => ({ default: m.AdminOpportunityDetail })))
const AdminUsers = lazyWithRetry(() => import('@/features/admin/pages/AdminUsers').then(m => ({ default: m.AdminUsers })))
const AdminEngagement = lazyWithRetry(() => import('@/features/admin/pages/AdminEngagement').then(m => ({ default: m.AdminEngagement })))
const AdminFeatureUsage = lazyWithRetry(() => import('@/features/admin/pages/AdminFeatureUsage').then(m => ({ default: m.AdminFeatureUsage })))
const AdminAccountDeletions = lazyWithRetry(() => import('@/features/admin/pages/AdminAccountDeletions').then(m => ({ default: m.AdminAccountDeletions })))
const AdminHockiaAiFeedback = lazyWithRetry(() => import('@/features/admin/pages/AdminHockiaAiFeedback').then(m => ({ default: m.AdminHockiaAiFeedback })))
const AdminAIOpinions = lazyWithRetry(() => import('@/features/admin/pages/AdminAIOpinions').then(m => ({ default: m.AdminAIOpinions })))
const AdminFeedback = lazyWithRetry(() => import('@/features/admin/pages/AdminFeedback').then(m => ({ default: m.AdminFeedback })))
const AdminAppRatings = lazyWithRetry(() => import('@/features/admin/pages/AdminAppRatings').then(m => ({ default: m.AdminAppRatings })))
const AdminSpamSignals = lazyWithRetry(() => import('@/features/admin/pages/AdminSpamSignals').then(m => ({ default: m.AdminSpamSignals })))
const AdminMemberBlocks = lazyWithRetry(() => import('@/features/admin/pages/AdminMemberBlocks').then(m => ({ default: m.AdminMemberBlocks })))
const AdminSignInTraffic = lazyWithRetry(() => import('@/features/admin/pages/AdminSignInTraffic').then(m => ({ default: m.AdminSignInTraffic })))
const AdminDiscovery = lazyWithRetry(() => import('@/features/admin/pages/AdminDiscovery').then(m => ({ default: m.AdminDiscovery })))
const AdminDeviceUsers = lazyWithRetry(() => import('@/features/admin/pages/AdminDeviceUsers').then(m => ({ default: m.AdminDeviceUsers })))
const AdminInvestorDashboard = lazyWithRetry(() => import('@/features/admin/pages/AdminInvestorDashboard').then(m => ({ default: m.AdminInvestorDashboard })))
const AdminClubChanges = lazyWithRetry(() => import('@/features/admin/pages/AdminClubChanges').then(m => ({ default: m.AdminClubChanges })))
const AdminClubClaims = lazyWithRetry(() => import('@/features/admin/pages/AdminClubClaims').then(m => ({ default: m.AdminClubClaims })))
const AdminClubAccounts = lazyWithRetry(() => import('@/features/admin/pages/AdminClubAccounts').then(m => ({ default: m.AdminClubAccounts })))
const AdminClubPairs = lazyWithRetry(() => import('@/features/admin/pages/AdminClubPairs').then(m => ({ default: m.AdminClubPairs })))
const AdminCrestColors = lazyWithRetry(() => import('@/features/admin/pages/AdminCrestColors').then(m => ({ default: m.AdminCrestColors })))
const AdminLeagues = lazyWithRetry(() => import('@/features/admin/pages/AdminLeagues').then(m => ({ default: m.AdminLeagues })))
const AdminClubsHome = lazyWithRetry(() => import('@/features/admin/pages/AdminClubsHome').then(m => ({ default: m.AdminClubsHome })))
const AdminEmail = lazyWithRetry(() => import('@/features/admin/pages/AdminEmail').then(m => ({ default: m.AdminEmail })))
const AdminEmailTemplateEditor = lazyWithRetry(() => import('@/features/admin/pages/AdminEmailTemplateEditor').then(m => ({ default: m.AdminEmailTemplateEditor })))
const AdminOutreach = lazyWithRetry(() => import('@/features/admin/pages/AdminOutreach'))
const AdminPreferences = lazyWithRetry(() => import('@/features/admin/pages/AdminPreferences'))
const AdminFeedAnalytics = lazyWithRetry(() => import('@/features/admin/pages/AdminFeedAnalytics').then(m => ({ default: m.AdminFeedAnalytics })))
// Phase 2D: AdminFunnels / AdminOnboardingFunnel / AdminChurn are now
// rendered INSIDE AdminProductHealth's tabbed shell — they're imported
// statically by that component, no longer by App.tsx. Direct routes
// to /admin/funnels, /admin/onboarding, /admin/churn redirect into
// the matching tab below.
const AdminProductHealth = lazyWithRetry(() => import('@/features/admin/pages/AdminProductHealth').then(m => ({ default: m.AdminProductHealth })))
const AdminCommunity = lazyWithRetry(() => import('@/features/admin/pages/AdminCommunity').then(m => ({ default: m.AdminCommunity })))
const AdminMonthlyReport = lazyWithRetry(() => import('@/features/admin/pages/AdminMonthlyReport').then(m => ({ default: m.AdminMonthlyReport })))
const AdminMessagingHealth = lazyWithRetry(() => import('@/features/admin/pages/AdminMessagingHealth').then(m => ({ default: m.AdminMessagingHealth })))
const AdminAttribution = lazyWithRetry(() => import('@/features/admin/pages/AdminAttribution').then(m => ({ default: m.AdminAttribution })))
const AdminEcosystemReach = lazyWithRetry(() => import('@/features/admin/pages/AdminEcosystemReach').then(m => ({ default: m.AdminEcosystemReach })))
const AdminBrandOffers = lazyWithRetry(() => import('@/features/admin/pages/AdminBrandOffers'))
const AdminCountries = lazyWithRetry(() => import('@/features/admin/pages/AdminCountries').then(m => ({ default: m.AdminCountries })))

// Public investor dashboard (no auth required)
const PublicInvestorDashboard = lazyWithRetry(() => import('@/pages/PublicInvestorDashboard'))
const ClubInviteLanding = lazyWithRetry(() => import('@/pages/ClubInviteLanding'))
const EmailActionPage = lazyWithRetry(() => import('@/pages/EmailActionPage'))
const JuniorsWaitlistPage = lazyWithRetry(() => import('@/pages/JuniorsWaitlistPage'))

// 404 page
const NotFoundPage = lazyWithRetry(() => import('@/pages/NotFoundPage'))

// /notifications deep-link handler — opens the global drawer + redirects to home.
const NotificationsRedirect = lazyWithRetry(() => import('@/pages/NotificationsRedirect'))

// Route-level error fallback — keeps nav alive so user can recover
const RouteErrorFallback = () => (
  <div className="min-h-[60vh] flex items-center justify-center px-4">
    <div className="max-w-sm w-full text-center">
      <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-red-100 mb-4">
        <svg className="w-7 h-7 text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
        </svg>
      </div>
      <h2 className="text-xl font-bold text-gray-900 mb-2">Something went wrong</h2>
      <p className="text-gray-600 text-sm mb-6">This page encountered an error. You can try reloading or go back home.</p>
      <div className="space-y-3">
        <button type="button" onClick={() => window.location.reload()} className="w-full px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-colors text-sm">
          Reload Page
        </button>
        <button type="button" onClick={() => { window.location.href = '/home' }} className="w-full px-4 py-2 bg-gray-200 text-gray-700 rounded-lg hover:bg-gray-300 transition-colors text-sm">
          Go to Home
        </button>
      </div>
      <HockiaHelpLine moment="route_error" hard className="mt-4" />
    </div>
  </div>
)

// /pulse → Inbox › Activity, keeping the query (?viewers=1 opens who viewed you).
function PulseRedirect() {
  const { search } = useLocation()
  return <Navigate to={`/inbox/activity${search}`} replace />
}

// Engagement tracking wrapper - tracks time in app via heartbeats
function EngagementTracker() {
  useEngagementTracking()
  return null
}

// Google Analytics page view tracker
function AnalyticsTracker() {
  const location = useLocation()

  // Attribution: every page entry is a touch (utm / referrer / deep link);
  // the engine decides what it means (lib/attribution). Re-run when the
  // query string changes so an in-app navigation carrying utm counts too.
  // Keyed on pathname too (audit 2026-08-28): a short-link resolver that
  // falls back to "/" changes the path but not the search, and the entry
  // touch (with the external referrer) must still be recorded. The engine
  // is idempotent for signal-less entries within a session.
  useEffect(() => {
    recordEntryTouch()
  }, [location.pathname, location.search])

  useEffect(() => {
    // Tag current route on every event sent to Sentry (critical for debugging
    // auth/onboarding flows where the crashing route is the key signal).
    Sentry.setTag('route', location.pathname)
    Sentry.addBreadcrumb({
      category: 'navigation',
      level: 'info',
      message: `route.${location.pathname}`,
      data: { pathname: location.pathname, search: location.search },
    })

    // Fire on every route change INCLUDING the first render. We
    // disabled gtag's send_page_view in cookieConsent.ts as part of
    // the PII scrub (initial auto pageview leaked raw URLs / titles),
    // so trackPageView is now the single source of all page_view
    // events. Sanitization is applied inside trackPageView.
    trackPageView(location.pathname + location.search)
  }, [location])

  return null
}

// Map route paths to feature categories for analytics attribution
function getFeatureFromPath(path: string): string {
  if (path.startsWith('/home') || path === '/') return 'feed'
  if (path.startsWith('/messages')) return 'messaging'
  if (path.startsWith('/inbox')) return 'messaging'
  if (path.startsWith('/opportunities')) return 'marketplace'
  if (path.startsWith('/marketplace')) return 'marketplace'
  if (path.startsWith('/community')) return 'community'
  if (path.startsWith('/search')) return 'search'
  // Public profile routes use plural prefixes (matches App.tsx routes).
  // Earlier this checked singular forms (/player/, /club/, /coach/, /brand/)
  // which never match — every public-profile page-view was tagged 'other'.
  if (
    path.startsWith('/players/') ||
    path.startsWith('/coaches/') ||
    path.startsWith('/clubs/') ||
    path.startsWith('/umpires/') ||
    path.startsWith('/brands/') ||
    path.startsWith('/members/')
  ) return 'profiles'
  if (path.startsWith('/dashboard/profile')) return 'profiles'
  if (path.startsWith('/dashboard')) return 'dashboard'
  if (path.startsWith('/settings')) return 'settings'
  if (path.startsWith('/world')) return 'world'
  if (path.startsWith('/admin')) return 'admin'
  return 'other'
}

// Track page views to the DB events table (separate from GA4 tracking above).
// NOTE: unlike before, this fires on the FIRST render too — the entry/landing
// page-view is the single most important row for funnel analysis, and skipping
// it left every landing hit uncounted in first-party data. First-touch
// (referrer/UTM/landing path) is captured once at mount for signup attribution.
function DbPageViewTracker() {
  const location = useLocation()

  useEffect(() => {
    trackDbEvent('page_view', undefined, undefined, {
      path: location.pathname,
      feature: getFeatureFromPath(location.pathname),
    })
  }, [location])

  return null
}

// Track session starts to the DB events table
function SessionTracker() {
  const lastActiveRef = useRef<number>(Date.now())

  useEffect(() => {
    const sessionId = sessionStorage.getItem('hockia_engagement_session_id')
    trackDbEvent('session_start', undefined, undefined, { session_id: sessionId })

    const handleVisibility = () => {
      if (!document.hidden) {
        const elapsed = Date.now() - lastActiveRef.current
        if (elapsed > 30 * 60 * 1000) {
          trackDbEvent('session_start', undefined, undefined, {
            session_id: sessionStorage.getItem('hockia_engagement_session_id'),
            resumption: true,
          })
        }
      }
      lastActiveRef.current = Date.now()
    }

    document.addEventListener('visibilitychange', handleVisibility)
    return () => document.removeEventListener('visibilitychange', handleVisibility)
  }, [])

  return null
}

// Scroll to top on forward navigation; skip on back/forward (POP) to allow scroll restoration
function ScrollToTop() {
  const { pathname, search, key } = useLocation()
  const navigationType = useNavigationType()
  // Every entry, so "Back to a list" can find the one the member left.
  useEffect(() => { rememberEntry(pathname + search) }, [pathname, search, key])
  const shown = useRef<string | null>(null)
  useEffect(() => {
    // The same screen writing its own URL (a search, a filter) after a cold open
    // or a Back is not a navigation: it sent the list to the top (2026-12-19).
    const same = shown.current === pathname
    shown.current = pathname
    if (navigationType === 'POP' || same) return
    // A profile sub-screen pushed or popped by PushStack keeps its own scroll.
    if (takeStackNavigation()) return
    // behavior: 'instant' overrides `scroll-smooth` on <html> so route
    // changes don't visibly animate scroll-to-top after the new page
    // has already rendered at the previous scroll position.
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
  }, [pathname, navigationType])
  return null
}

// Global keyboard shortcuts (/, g+key, ?)
function KeyboardShortcutsManager() {
  const [showHelp, setShowHelp] = useState(false)
  useKeyboardShortcuts({ onShowHelp: () => setShowHelp(true) })
  // Loaded on first use, outside the first-load budget; stays mounted after.
  const [used, setUsed] = useState(false)
  if (showHelp && !used) setUsed(true)
  if (!used) return null
  return <Suspense fallback={null}><KeyboardShortcutsModal isOpen={showHelp} onClose={() => setShowHelp(false)} /></Suspense>
}

// The get-ready sheet loads the first time it opens, outside the first-load
// budget, and stays mounted after so it can slide out.
function GetReadySheetHost() {
  const open = useGetReady((s) => s.open)
  const [used, setUsed] = useState(false)
  if (open && !used) setUsed(true)
  if (!used) return null
  return <Suspense fallback={null}><GetReadySheet /></Suspense>
}

// The contact dialog loads the first time it opens, outside the first-load
// budget, and stays mounted after so it can animate out.
function ContactModalHost() {
  const isOpen = useContactModal((s) => s.isOpen)
  const [used, setUsed] = useState(false)
  if (isOpen && !used) setUsed(true)
  if (!used) return null
  return <Suspense fallback={null}><ContactModal /></Suspense>
}

/** /opportunities/:id is a role; a word there (/opportunities/australia) may be a country. */
function RoleOrCountryRoute() {
  const { id } = useParams<{ id: string }>()
  if (id && /^[a-z][a-z-]{2,60}$/i.test(id)) return <CountryWordRedirect word={id} fallback={<OpportunityDetailPage />} />
  return <OpportunityDetailPage />
}

function App() {
  const initRef = useRef(false)
  useRevealFocusedField()
  useAppKeyboardVar()

  useEffect(() => {
    // Initialize Google Analytics
    initGA()
  }, [])

  useEffect(() => {
    // Guard against React 18 Strict Mode double initialization
    if (initRef.current) {
      logger.debug('[APP] Already initialized, skipping')
      return
    }
    
    initRef.current = true
    logger.debug('[APP] Initializing auth')
    
    // Initialize auth listener
    const subscription = initializeAuth()
    
    return () => {
      logger.debug('[APP] Cleaning up auth')
      subscription.unsubscribe()
      // Reset on actual unmount (not Strict Mode)
      initRef.current = false
    }
  }, [])

  return (
    <ErrorBoundary>
      <BrowserRouter>
        <ProfileImagePreviewProvider>
        <ImageCropProvider>
          <TypedTextOutOfAddress />
          <RouteMeta />
          <ToastContainer />
          <BlockReasonSheet />
          <UploadIndicator />
          <InstallPrompt />
          <CookieConsent />
          <PushPrompt />
          <NativeUpdatePrompt />
          <UpdateOnNavigate />
          <AppRatingPrompt />
          <ContactModalHost />
          <EngagementTracker />
          <AnalyticsTracker />
          <NativeDeepLinkRouter />
          <NativePushBridge />
          <DbPageViewTracker />
          <SessionTracker />
          <ScrollToTop />
          <KeyboardShortcutsManager />
          <GlobalHockiaAiSheet />
          <CreateStartHost />
          <GetReadySheetHost />
          {import.meta.env.DEV && <SentryTestButton />}
          <ShortLinkGate>
          <TermsGate>
          <AgeGate>
          <ProtectedRoute>
            <Layout>
              <Suspense fallback={<PageLoader />}>
                <Routes>
                {/* Public Routes (allowlisted in ProtectedRoute) */}
                {/* "/" — the website gets the Web A marketing landing; the
                    iOS/Android apps get their own first-run screen (Figma
                    02-F3). Someone who opened the app from a store has
                    already converted on intent and doesn't need the scroll.
                    Decided once at module load — the platform can't change
                    for the lifetime of the process. */}
                <Route path="/" element={<ErrorBoundary fallback={<RouteErrorFallback />}>{IS_NATIVE ? <NativeWelcome /> : <LandingRoute />}</ErrorBoundary>} />
                <Route path="/signup" element={<ErrorBoundary fallback={<RouteErrorFallback />}><SignUp /></ErrorBoundary>} />
                <Route path="/signup/email" element={<ErrorBoundary fallback={<RouteErrorFallback />}><CreateWithEmail /></ErrorBoundary>} />
                <Route path="/signin" element={<ErrorBoundary fallback={<RouteErrorFallback />}><AuthScreen /></ErrorBoundary>} />
                <Route path="/auth/callback" element={<ErrorBoundary fallback={<RouteErrorFallback />}><AuthCallback /></ErrorBoundary>} />
                <Route path="/verify-email" element={<ErrorBoundary fallback={<RouteErrorFallback />}><VerifyEmail /></ErrorBoundary>} />
                <Route path="/forgot-password" element={<ErrorBoundary fallback={<RouteErrorFallback />}><ForgotPassword /></ErrorBoundary>} />
                <Route path="/reset-password" element={<ErrorBoundary fallback={<RouteErrorFallback />}><ResetPassword /></ErrorBoundary>} />
                <Route path="/privacy-policy" element={<PrivacyPolicy />} />
                <Route path="/terms" element={<Terms />} />
                <Route path="/delete-account" element={<DeleteAccountPage />} />
                <Route path="/oauth/consent" element={<ErrorBoundary fallback={<RouteErrorFallback />}><OAuthConsentPage /></ErrorBoundary>} />
                <Route path="/es" element={IS_NATIVE ? <Navigate to="/" replace /> : <ErrorBoundary fallback={<RouteErrorFallback />}><LandingRoute /></ErrorBoundary>} />
                <Route path="/about" element={<AboutRoute />} />
                <Route path="/faq" element={<FaqRoute />} />
                <Route path="/developers" element={<DevelopersRoute />} />
                <Route path="/es/about" element={<AboutRoute />} />
                <Route path="/es/faq" element={<FaqRoute />} />
                <Route path="/es/developers" element={<DevelopersRoute />} />
                <Route path="/offline" element={<OfflinePage />} />
                
                {/* World Directory (public) */}
                <Route path="/world" element={<WorldPage />} />
                <Route path="/world/clubs/:id" element={<WorldClubPage />} />
                <Route path="/world/:countrySlug" element={<WorldCountryPage />} />
                <Route path="/world/:countrySlug/leagues/:leagueId" element={<WorldLeaguePage />} />
                <Route path="/world/:countrySlug/:provinceSlug" element={<WorldProvincePage />} />

                {/* Single-post permalink. Public-readable (matches the
                    user_posts RLS posture) so external share links work
                    for unauthenticated visitors. Like/comment actions
                    still require auth via the underlying RLS. */}
                <Route path="/post/:postId" element={<PostPage />} />

                {/* Marketplace (canonical brand discovery surface — products + brand directory) */}
                {/* Marketplace by need and place (founder 2026-10-25): the hub is Community › Brands. */}
                {/* Phones, with the switch on: Camps & brands (founder 2026-12-28). */}
                <Route path="/marketplace" element={<MarketplaceEntry />} />

                {/* Legacy brand routes — redirect to canonical marketplace.
                    Note: /community/brands is NOT redirected here — it's
                    a real role filter inside the Community page now
                    (May 2026 QA pass). Marketplace still exists for the
                    products surface and featured brand discovery. */}
                <Route path="/brands" element={<Navigate to="/community/brands" replace />} />
                <Route path="/brands/onboarding" element={<ErrorBoundary fallback={<RouteErrorFallback />}><BrandOnboardingPage /></ErrorBoundary>} />
                {/* id-fallback for brands — mirrors /players/id/:id etc.
                    Resolves brand profile_id → slug, then redirects to
                    /brands/:slug. Used when notifications or friend lists
                    only know the brand's auth user id. */}
                <Route path="/brands/id/:id" element={<BrandIdRedirect />} />
                <Route path="/brands/:slug" element={<BrandProfilePage />} />
                {/* Legacy /dashboard/brand was a stripped-down edit-only page;
                    canonical brand UX now lives at /dashboard/profile (rich
                    BrandDashboard via DashboardRouter). Redirect any stale
                    bookmarks rather than 404. */}
                <Route path="/dashboard/brand" element={<Navigate to="/dashboard/profile" replace />} />
                {/* Brand offers, Phase 1 (Figma 08 · Brands P1). */}
                {/* Brand offers for members, Phase 2 (Figma 08 · Brands P2 OD1 / OD2). */}
                <Route path="/offers/:offerId" element={<ErrorBoundary fallback={<RouteErrorFallback />}><OfferDetailPage /></ErrorBoundary>} />
                <Route path="/dashboard/offers" element={<ErrorBoundary fallback={<RouteErrorFallback />}><BrandOffersPage /></ErrorBoundary>} />
                <Route path="/dashboard/results" element={<ErrorBoundary fallback={<RouteErrorFallback />}><BrandResultsPage /></ErrorBoundary>} />
                <Route path="/dashboard/ambassadors" element={<ErrorBoundary fallback={<RouteErrorFallback />}><BrandAmbassadorsPage /></ErrorBoundary>} />
                <Route path="/dashboard/offers/new" element={<ErrorBoundary fallback={<RouteErrorFallback />}><BrandOffersPage mode="new" /></ErrorBoundary>} />
                <Route path="/dashboard/offers/:offerId/report" element={<ErrorBoundary fallback={<RouteErrorFallback />}><CampaignReportPage /></ErrorBoundary>} />
                <Route path="/dashboard/offers/:offerId/edit" element={<ErrorBoundary fallback={<RouteErrorFallback />}><BrandOffersPage mode="edit" /></ErrorBoundary>} />

                {/* Public Investor Dashboard (shareable link) */}
                <Route path="/investors/:token" element={<PublicInvestorDashboard />} />

                {/* Club invite link (public — sign-in prompted for guests) */}
                <Route path="/invite/club/:token" element={<ClubInviteLanding />} />

                {/* Digest email one-click triage landing (public — the token
                    is the authorization; see EmailActionPage) */}
                <Route path="/email-action" element={<EmailActionPage />} />
                {/* Goodbye email's logged-out waitlist touchpoint (public —
                    frozen minors cannot sign in; see JuniorsWaitlistPage) */}
                <Route path="/juniors-waitlist" element={<JuniorsWaitlistPage />} />
                
                {/* Protected Routes (require authentication) - Lazy loaded */}
                <Route path="/complete-profile" element={<ErrorBoundary fallback={<RouteErrorFallback />}><CompleteProfile /></ErrorBoundary>} />
                <Route path="/home" element={<ErrorBoundary fallback={<RouteErrorFallback />}><HomePage /></ErrorBoundary>} />
                {/* "Your activity" lives in Inbox › Activity (founder 2026-11-24); old apps and emails still link here. */}
                <Route path="/pulse" element={<PulseRedirect />} />
                <Route path="/search" element={<ErrorBoundary fallback={<RouteErrorFallback />}><SearchPage /></ErrorBoundary>} />
                {/* Hockia AI is one sheet (2026-10-22): /discover and the
                    /discovery alias open it over Home; ?q= goes into the composer. */}
                <Route path="/discover" element={<DiscoverRedirect />} />
                <Route path="/discovery" element={<DiscoverRedirect />} />
                <Route path="/discovery/:rest" element={<DiscoverRedirect />} />
                <Route path="/community" element={<ErrorBoundary fallback={<RouteErrorFallback />}><CommunityPage /></ErrorBoundary>} />
                {/* Questions are a post kind in the Home feed now (2026-09-20). */}
                <Route path="/community/questions" element={<Navigate to="/home" replace />} />
                <Route path="/community/brands/need/:need" element={<ErrorBoundary fallback={<RouteErrorFallback />}><NeedPage /></ErrorBoundary>} />
                <Route path="/community/:tab" element={<ErrorBoundary fallback={<RouteErrorFallback />}><CommunityPage /></ErrorBoundary>} />
                <Route path="/community/questions/:questionId" element={<ErrorBoundary fallback={<RouteErrorFallback />}><QuestionDetailPage /></ErrorBoundary>} />
                <Route path="/opportunities" element={<ErrorBoundary fallback={<RouteErrorFallback />}><OpportunitiesEntry /></ErrorBoundary>} />
                <Route path="/opportunities/applications" element={<ErrorBoundary fallback={<RouteErrorFallback />}><MyApplicationsPage /></ErrorBoundary>} />
                <Route path="/applications/:applicationId/signing" element={<ErrorBoundary fallback={<RouteErrorFallback />}><ConfirmSigningPage /></ErrorBoundary>} />
                <Route path="/opportunities/in/:slug" element={<ErrorBoundary fallback={<RouteErrorFallback />}><OpportunitiesCountryEntry /></ErrorBoundary>} />
                <Route path="/opportunities/:id" element={<ErrorBoundary fallback={<RouteErrorFallback />}><RoleOrCountryRoute /></ErrorBoundary>} />
                <Route path="/messages" element={<ErrorBoundary fallback={<RouteErrorFallback />}><MessagesPage /></ErrorBoundary>} />
                <Route path="/messages/:conversationId" element={<ErrorBoundary fallback={<RouteErrorFallback />}><MessagesPage /></ErrorBoundary>} />
                {/* Inbox tab (Figma 03 Player): Messages · Requests · Activity */}
                <Route path="/inbox" element={<ErrorBoundary fallback={<RouteErrorFallback />}><InboxPage /></ErrorBoundary>} />
                <Route path="/inbox/:segment" element={<ErrorBoundary fallback={<RouteErrorFallback />}><InboxPage /></ErrorBoundary>} />
                {/* /notifications was an unrouted dead-link (the UI lives in
                    a global drawer, not a page). Email/bookmark deep-links
                    used to hit the 404. Handler opens the drawer + redirects
                    to /home so the URL has a real destination. */}
                <Route path="/notifications" element={<ErrorBoundary fallback={<RouteErrorFallback />}><NotificationsRedirect /></ErrorBoundary>} />
                <Route path="/settings" element={<ErrorBoundary fallback={<RouteErrorFallback />}><SettingsPage /></ErrorBoundary>} />
                <Route path="/settings/brand-partnerships" element={<ErrorBoundary fallback={<RouteErrorFallback />}><BrandPartnershipsPage /></ErrorBoundary>} />
                <Route path="/settings/:section" element={<ErrorBoundary fallback={<RouteErrorFallback />}><SettingsPage /></ErrorBoundary>} />
                {/* Bare /dashboard 404'd in production — the bottom-nav
                    label is "Dashboard" and users typed it directly. Redirect
                    to the canonical /dashboard/profile. */}
                <Route path="/dashboard" element={<Navigate to="/dashboard/profile" replace />} />
                {/* /dashboard/community was a stale link target that 404'd
                    in the wild (QA found it in a notification path). Send
                    it to the player Community hub instead of nowhere. */}
                <Route path="/dashboard/community" element={<Navigate to="/dashboard/profile/community" replace />} />
                <Route path="/dashboard/profile" element={<ErrorBoundary fallback={<RouteErrorFallback />}><DashboardRouter /></ErrorBoundary>} />
                {/* PR2 — promote the player Bento Grid card CTAs from
                    ?tab=X to /:section route segments. Coach/Club/Umpire/
                    Brand dashboards stay on ?tab= until their own Bento
                    conversion lands; if a non-player role mounts under
                    /:section, their dashboard renders its landing
                    (section param is silently ignored, no crash). */}
                <Route path="/dashboard/profile/:section" element={<ErrorBoundary fallback={<RouteErrorFallback />}><DashboardRouter /></ErrorBoundary>} />
                <Route path="/dashboard/opportunities/new" element={<ErrorBoundary fallback={<RouteErrorFallback />}><PostRoleEntry /></ErrorBoundary>} />
                <Route path="/dashboard/opportunities/:opportunityId/edit" element={<ErrorBoundary fallback={<RouteErrorFallback />}><PostRoleEntry /></ErrorBoundary>} />
                <Route path="/dashboard/opportunities/:opportunityId/posted" element={<ErrorBoundary fallback={<RouteErrorFallback />}><RolePostedEntry /></ErrorBoundary>} />
                <Route path="/dashboard/opportunities/:opportunityId/applicants" element={<ErrorBoundary fallback={<RouteErrorFallback />}><ApplicantsEntry /></ErrorBoundary>} />
                <Route path="/dashboard/opportunities/:opportunityId/suggested" element={<ErrorBoundary fallback={<RouteErrorFallback />}><HockiaSuggestsEntry /></ErrorBoundary>} />
                <Route path="/dashboard/opportunities/:opportunityId/suggested/ask" element={<ErrorBoundary fallback={<RouteErrorFallback />}><HockiaSuggestsEntry refine /></ErrorBoundary>} />
                <Route path="/dashboard/opportunities/:opportunityId/applicants/:applicationId" element={<ErrorBoundary fallback={<RouteErrorFallback />}><ApplicantReviewEntry /></ErrorBoundary>} />
                {/* Save / shortlists: clubs + recruiting coaches only. */}
                {/* The first saved list became the default shortlist; old links land there. */}
                <Route path="/dashboard/saved" element={<Navigate to="/dashboard/shortlists" replace />} />
                <Route path="/dashboard/find-players" element={<ErrorBoundary fallback={<RouteErrorFallback />}><FindPlayersEntry /></ErrorBoundary>} />
                <Route path="/dashboard/shortlist" element={<ErrorBoundary fallback={<RouteErrorFallback />}><ShortlistEntry /></ErrorBoundary>} />
                {/* Edit club profile (Figma 04 Club D1.27): phone clubs; others → ?action=edit. */}
                <Route path="/dashboard/club/edit" element={<ErrorBoundary fallback={<RouteErrorFallback />}><ClubEditEntry /></ErrorBoundary>} />
                <Route path="/dashboard/shortlists" element={<ErrorBoundary fallback={<RouteErrorFallback />}><RecruiterOnlyRoute><ShortlistsIndexPage /></RecruiterOnlyRoute></ErrorBoundary>} />
                <Route path="/dashboard/shortlists/:id" element={<ErrorBoundary fallback={<RouteErrorFallback />}><RecruiterOnlyRoute><ShortlistDetailPage /></RecruiterOnlyRoute></ErrorBoundary>} />

                {/* Network-only profile routes (alias for clarity; still behind auth) */}
                <Route path="/members/:username" element={<PublicPlayerProfile />} />
                <Route path="/members/id/:id" element={<PublicPlayerProfile />} />
                <Route path="/members/:username/:section" element={<PublicPlayerProfile />} />
                <Route path="/members/id/:id/:section" element={<PublicPlayerProfile />} />

                <Route path="/players/:username" element={<PublicPlayerProfile />} />
                <Route path="/players/id/:id" element={<PublicPlayerProfile />} />
                <Route path="/players/:username/:section" element={<PublicPlayerProfile />} />
                <Route path="/players/id/:id/:section" element={<PublicPlayerProfile />} />
                {/* Coaches share PublicPlayerProfile (multi-role union per
                    PublicPlayerProfile.tsx) but several call sites build
                    /coaches/<...> URLs directly (BrandDashboard followers,
                    ProfileCompletionCard, etc). Without these aliases those
                    clicks 404. Cheap fix; same component renders coach view. */}
                <Route path="/coaches/:username" element={<PublicPlayerProfile />} />
                <Route path="/coaches/id/:id" element={<PublicPlayerProfile />} />
                {/* Coach Bento Grid (May 2026) promoted each section to
                    its own URL segment, mirroring the Player redesign.
                    PublicPlayerProfile dispatches coach profiles to
                    CoachDashboard which reads :section from the route. */}
                <Route path="/coaches/:username/:section" element={<PublicPlayerProfile />} />
                <Route path="/coaches/id/:id/:section" element={<PublicPlayerProfile />} />
                <Route path="/clubs/:username" element={<PublicClubProfile />} />
                <Route path="/clubs/id/:id" element={<PublicClubProfile />} />
                {/* Club Bento Grid (May 2026) promoted each section to
                    its own URL segment, mirroring the Coach redesign.
                    PublicClubProfile dispatches to ClubDashboard which
                    reads :section from the route. */}
                <Route path="/clubs/:username/:section" element={<PublicClubProfile />} />
                <Route path="/clubs/id/:id/:section" element={<PublicClubProfile />} />
                <Route path="/umpires/:username" element={<PublicUmpireProfile />} />
                <Route path="/umpires/id/:id" element={<PublicUmpireProfile />} />
                
                {/* Admin Routes - Protected + Admin Guard */}
                <Route path="/admin" element={<ErrorBoundary fallback={<RouteErrorFallback />}><AdminGuard><AdminLayout /></AdminGuard></ErrorBoundary>}>
                  <Route index element={<Navigate to="/admin/overview" replace />} />
                  <Route path="overview" element={<AdminOverview />} />
                  <Route path="opportunities" element={<AdminOpportunitiesSummary />} />
                  <Route path="usage" element={<AdminUsage />} />
                  <Route path="usage/retention" element={<AdminUsageRetention />} />
                  <Route path="usage/active" element={<AdminUsageActive />} />
                  <Route path="costs" element={<AdminCosts />} />
                  <Route path="usage/messages" element={<AdminUsageMessages />} />
                  <Route path="opportunities/list" element={<AdminOpportunities />} />
                  <Route path="opportunities/:id" element={<AdminOpportunityDetail />} />
                  {/* Phase 2C: Player / Club / Brand Analytics consolidated
                      into a tabbed Users & Roles page. Old per-role URLs
                      redirect into the matching tab so bookmarks survive. */}
                  <Route path="users" element={<AdminUsers />} />
                  <Route path="users/:role" element={<AdminUsers />} />
                  <Route path="players" element={<Navigate to="/admin/users/players" replace />} />
                  <Route path="clubs" element={<Navigate to="/admin/users/clubs" replace />} />
                  <Route path="brands" element={<Navigate to="/admin/users/brands" replace />} />
                  <Route path="player-analytics" element={<Navigate to="/admin/users/players" replace />} />
                  {/* Phase 2A: removed-from-sidebar pages still answer URLs
                      (kept reachable for bookmarks; pages themselves remain).
                      search-quality was subsumed by Discovery; networking
                      duplicated Messaging Health; investors moved to a
                      button on Overview but the page is still useful. */}
                  <Route path="search-quality" element={<Navigate to="/admin/discovery" replace />} />
                  <Route path="networking" element={<Navigate to="/admin/messaging-health" replace />} />
                  <Route path="offers" element={<AdminBrandOffers />} />
                  <Route path="engagement" element={<AdminEngagement />} />
                  <Route path="feature-usage" element={<AdminFeatureUsage />} />
                  <Route path="ai-opinions" element={<AdminAIOpinions />} />
                  <Route path="hockia-ai-feedback" element={<AdminHockiaAiFeedback />} />
                  <Route path="account-deletions" element={<AdminAccountDeletions />} />
                  <Route path="feedback" element={<AdminFeedback />} />
                  <Route path="app-ratings" element={<AdminAppRatings />} />
                  <Route path="discovery" element={<AdminDiscovery />} />
                  {/* networking page removed Phase 2A — old URL caught by redirect above */}
                  <Route path="devices" element={<AdminDeviceUsers />} />
                  <Route path="devices/:platform" element={<AdminDeviceUsers />} />
                  <Route path="email" element={<AdminEmail />} />
                  <Route path="email/template/:templateId" element={<AdminEmailTemplateEditor />} />
                  <Route path="outreach" element={<AdminOutreach />} />
                  <Route path="preferences" element={<AdminPreferences />} />
                  <Route path="feed" element={<AdminFeedAnalytics />} />
                  <Route path="community" element={<AdminCommunity />} />
                  <Route path="monthly-report" element={<AdminMonthlyReport />} />
                  {/* search-quality page removed Phase 2A — old URL caught by redirect above */}
                  <Route path="messaging-health" element={<AdminMessagingHealth />} />
                  <Route path="attribution" element={<AdminAttribution />} />
                  <Route path="ecosystem" element={<AdminEcosystemReach />} />
                  <Route path="countries" element={<AdminCountries />} />
                  {/* Phase 2D: Funnels & Health / Onboarding Funnel / Churn
                      consolidated into a tabbed Product Health page. Old
                      per-page URLs redirect into the matching tab so
                      bookmarks survive. The underlying components are
                      still rendered (composed inside AdminProductHealth). */}
                  <Route path="product-health" element={<AdminProductHealth />} />
                  <Route path="product-health/:tab" element={<AdminProductHealth />} />
                  <Route path="funnels" element={<Navigate to="/admin/product-health/activation" replace />} />
                  <Route path="onboarding" element={<Navigate to="/admin/product-health/onboarding" replace />} />
                  <Route path="churn" element={<Navigate to="/admin/product-health/retention" replace />} />
                  <Route path="goals" element={<AdminGoals />} />
                  <Route path="map" element={<AdminMap />} />
                  <Route path="people" element={<AdminPeople />} />
                  <Route path="people/countries" element={<AdminPeopleCountries />} />
                  <Route path="people/gender" element={<AdminPeopleGender />} />
                  <Route path="investors" element={<AdminInvestorDashboard />} />
                  <Route path="world" element={<AdminClubsHome />} />
                  <Route path="world/pairs" element={<AdminClubPairs />} />
                  <Route path="world/colours" element={<AdminCrestColors />} />
                  <Route path="world/changes" element={<AdminClubChanges />} />
                  <Route path="world/claims" element={<AdminClubClaims />} />
                  <Route path="world/accounts" element={<AdminClubAccounts />} />
                  <Route path="world/leagues" element={<AdminLeagues />} />
                  <Route path="data-issues" element={<AdminDataIssues />} />
                  <Route path="directory" element={<AdminDirectory />} />
                  <Route path="reports" element={<AdminReports />} />
                  <Route path="spam-signals" element={<AdminSpamSignals />} />
                  <Route path="member-blocks" element={<AdminMemberBlocks />} />
                  <Route path="sign-in-traffic" element={<AdminSignInTraffic />} />
                  <Route path="audit-log" element={<AdminAuditLog />} />
                  <Route path="settings" element={<AdminSettings />} />
                </Route>
                
                  {/* 404 */}
                  <Route path="*" element={<NotFoundPage />} />
                </Routes>
              </Suspense>
            </Layout>
          </ProtectedRoute>
          </AgeGate>
          </TermsGate>
          </ShortLinkGate>
        </ImageCropProvider>
        </ProfileImagePreviewProvider>
      </BrowserRouter>
    </ErrorBoundary>
  )
}

export default App
