import { useEffect } from 'react'
import * as Sentry from '@sentry/react'
import { useNavigate } from 'react-router-dom'
import { useAuthStore } from '@/lib/auth'
import { logger } from '@/lib/logger'
import PlayerDashboard from './PlayerDashboard'
import CoachDashboard from './CoachDashboard'
import ClubDashboard from './ClubDashboard'
import BrandDashboard from './BrandDashboard'
import UmpireDashboard from './UmpireDashboard'
import { ProfileViewersLinkSheet } from '@/components/profile/ProfileViewersSheet'
import { ProfileSkeleton } from '@/components/ScreenSkeletons'
import { useProfileT } from '@/i18n/ns/profile'

// Module-level set so we only report each unrecognised role once per session.
// The component re-renders on auth-store updates; without dedup we'd capture
// the same role value many times. Pattern mirrors HomeFeedItemCard.
const reportedUnknownRoles = new Set<string>()

/**
 * DashboardRouter - Single source of truth for profile-based routing
 * 
 * This component is the ONLY place that makes routing decisions based on profile state.
 * 
 * Routing logic:
 * 1. No user → redirect to landing page
 * 2. User but no profile → wait (profile is being fetched)
 * 3. User with incomplete profile → redirect to /complete-profile (once only)
 * 4. User with complete profile → render role-based dashboard
 * 
 * Uses persistent state (hasCompletedOnboardingRedirect) to prevent redirect loops
 */
export default function DashboardRouter() {
  const t = useProfileT()
  const navigate = useNavigate()
  const { user, profile, loading, hasCompletedOnboardingRedirect, setHasCompletedOnboardingRedirect, profileStatus } = useAuthStore()

  useEffect(() => {
    logger.debug('[DASHBOARD_ROUTER]', {
      loading,
      hasUser: !!user,
      hasProfile: !!profile,
      fullName: profile?.full_name,
      // onboarding_completed field exists in DB but not in types yet
      hasCompletedOnboardingRedirect,
      profileStatus
    })

    // Wait for auth to finish loading
    if (loading) return

    // No user → redirect to landing
    if (!user) {
      logger.debug('[DASHBOARD_ROUTER] No user, redirecting to landing')
      navigate('/', { replace: true })
      return
    }

    // No profile yet
    if (!profile) {
      if (profileStatus === 'missing') {
        logger.debug('[DASHBOARD_ROUTER] Profile missing, routing to /complete-profile')
        if (!hasCompletedOnboardingRedirect) {
          setHasCompletedOnboardingRedirect(true)
        }
        navigate('/complete-profile', { replace: true })
      } else {
        logger.debug('[DASHBOARD_ROUTER] No profile yet, waiting...')
      }
      return
    }

    // Profile exists but incomplete (onboarding not completed) → route to complete-profile
    // Only attempt redirect once to prevent loops
    if (!profile.onboarding_completed && !hasCompletedOnboardingRedirect) {
      setHasCompletedOnboardingRedirect(true)
      logger.debug('[DASHBOARD_ROUTER] Profile incomplete (onboarding_completed=false), routing to /complete-profile')
      navigate('/complete-profile', { replace: true })
      return
    }

    // Profile complete → continue to render dashboard below
    if (profile.onboarding_completed) {
      logger.debug('[DASHBOARD_ROUTER] Profile complete, rendering dashboard')
      if (hasCompletedOnboardingRedirect) {
        setHasCompletedOnboardingRedirect(false)
      }
    }

  }, [user, profile, loading, navigate, hasCompletedOnboardingRedirect, setHasCompletedOnboardingRedirect, profileStatus])

  // Profile-shaped skeleton while auth settles (no spinner on a full screen).
  if (loading) {
    return <ProfileSkeleton variant={profile?.role === 'club' ? 'club' : 'person'} />
  }

  if (!profile) {
    if (profileStatus === 'error') {
      return (
        <div className="min-h-screen flex items-center justify-center">
          <div className="text-center">
            <p className="text-gray-600 mb-2">{t('dashboardRouter.loadError.title')}</p>
            <p className="text-sm text-gray-500 mb-4">{t('dashboardRouter.loadError.body')}</p>
            <button
              onClick={() => window.location.reload()}
              className="px-6 py-3 bg-gradient-to-r from-hockia-primary to-hockia-secondary text-white rounded-lg hover:opacity-90 transition-opacity font-medium"
            >
              {t('dashboardRouter.loadError.refresh')}
            </button>
          </div>
        </div>
      )
    }
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <p className="text-gray-600 mb-4">{t('dashboardRouter.noProfile.body')}</p>
          <button
            onClick={() => navigate('/complete-profile')}
            className="px-6 py-3 bg-gradient-to-r from-hockia-primary to-hockia-secondary text-white rounded-lg hover:opacity-90 transition-opacity font-medium"
          >
            {t('dashboardRouter.noProfile.complete')}
          </button>
        </div>
      </div>
    )
  }

  // If profile incomplete, show loading (useEffect will redirect)
  if (!profile.onboarding_completed) {
    return <ProfileSkeleton variant={profile.role === 'club' ? 'club' : 'person'} />
  }

  // Route based on role
  if (profile.role === 'player') {
    return <div data-testid="dashboard-player"><PlayerDashboard /><ProfileViewersLinkSheet profileId={profile.id} /></div>
  }

  if (profile.role === 'coach') {
    // isOwnProfile=true: DashboardRouter ALWAYS renders the auth
    // viewer's own dashboard. CoachDashboard / ClubDashboard mount
    // recruiter chrome (ContextSwitcher, etc.) under this gate; the
    // visitor-mode (readOnly + isOwnProfile=false) path lives in the
    // public profile routes, not here. QA caught the dashboard chip
    // missing because the gate was previously defaulting to false.
    return <div data-testid="dashboard-coach"><CoachDashboard isOwnProfile /><ProfileViewersLinkSheet profileId={profile.id} /></div>
  }

  // Brand users: render BrandDashboard (handles its own loading/redirect logic,
  // and its own who-viewed sheet, which carries the searches line).
  if (profile.role === 'brand') {
    return <div data-testid="dashboard-brand"><BrandDashboard /></div>
  }

  if (profile.role === 'umpire') {
    return <div data-testid="dashboard-umpire"><UmpireDashboard /><ProfileViewersLinkSheet profileId={profile.id} /></div>
  }

  if (profile.role === 'club') {
    return <div data-testid="dashboard-club"><ClubDashboard isOwnProfile /><ProfileViewersLinkSheet profileId={profile.id} club /></div>
  }

  // Unrecognised role — surface explicitly instead of silently rendering
  // ClubDashboard. This shouldn't happen in normal flow (the role enum on
  // profiles is constrained), but if DB drift or a future role lands
  // without a dashboard, an explicit error beats a misleading UI.
  // logger.error alone only adds a Sentry breadcrumb (and summarises object
  // args to "[object]"), so the structured payload never reaches monitoring.
  // Use captureMessage with tags/extra so this surfaces as a real Sentry
  // issue with the role value attached.
  const unknownRole = profile.role ?? '<missing>'
  if (!reportedUnknownRoles.has(unknownRole)) {
    reportedUnknownRoles.add(unknownRole)
    Sentry.captureMessage('dashboard_router.unknown_role', {
      level: 'error',
      tags: { feature: 'dashboard_router', role: unknownRole },
      extra: { user_id: profile.id },
    })
  }
  logger.error('[DashboardRouter] unknown profile.role:', unknownRole, 'userId:', profile.id)
  return (
    <div data-testid="dashboard-unknown-role" className="min-h-screen flex items-center justify-center bg-gray-50 px-6">
      <div className="max-w-md text-center">
        <p className="text-lg font-semibold text-gray-900">{t('dashboardRouter.unknownRole.title')}</p>
        <p className="mt-2 text-sm text-gray-600">
          {t('dashboardRouter.unknownRole.body')}
        </p>
      </div>
    </div>
  )
}
