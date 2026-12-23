import { useState, useEffect } from 'react'
import { useParams } from 'react-router-dom'
import { prefetchProfileVideoPosters } from '@/lib/playbackToken'
import { supabase } from '../lib/supabase'
import { logger } from '../lib/logger'
import { requestCache } from '../lib/requestCache'
import { PUBLIC_PROFILE_TTL, publicProfileCacheKey, safeSeedPublicProfile, rememberBlockedPair } from '../lib/publicProfileCache'
import type { Profile } from '../lib/supabase'
import PlayerDashboard, { type PlayerProfileShape } from './PlayerDashboard'
import CoachDashboard from './CoachDashboard'
import { useAuthStore } from '../lib/auth'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { trackDbEvent } from '../lib/trackDbEvent'
import { trackProfileView, trackPublicProfileViewed } from '../lib/analytics'
import { usePublicProfileMeta } from '@/hooks/usePublicProfileMeta'
import ProfileUnavailable from '@/components/profile/ProfileUnavailable'
import PublicProfileFooterCTA from '@/components/profile/PublicProfileFooterCTA'
import { useProfileT } from '@/i18n/ns/profile'
import { useEnumsT } from '@/i18n/ns/enums'

type PublicProfileBase = Pick<
  Profile,
  | 'id'
  | 'role'
  | 'username'
  | 'full_name'
  | 'avatar_url'
  | 'base_location'
  | 'bio'
  | 'highlight_video_url'
  | 'highlight_visibility'
  | 'full_match_visibility'
  | 'nationality'
  | 'nationality_country_id'
  | 'nationality2_country_id'
  | 'current_club'
  | 'gender'
  | 'playing_category'
  | 'coaching_categories'
  | 'position'
  | 'secondary_position'
  | 'specialist_skills'
  | 'contact_email'
  | 'contact_email_public'
  | 'open_to_play'
  | 'open_to_coach'
  | 'last_active_at'
  | 'accepted_reference_count'
  | 'career_entry_count'
> & {
  is_test_account?: boolean
  is_verified?: boolean | null
  verified_at?: string | null
  // Server-computed age (get_profile_ages) — raw DOB is owner-only.
  server_age?: number | null
}

type PublicPlayerProfileShape = PublicProfileBase & { role: 'player' }
type PublicCoachProfileShape = PublicProfileBase & { role: 'coach' }

type PublicProfile = PublicPlayerProfileShape | PublicCoachProfileShape

// SELECT list moved to `client/src/lib/publicProfileFields.ts` so a
// regression test can import the constant without dragging the .tsx page
// into the test bundle (and to satisfy the react-refresh lint rule).
import { PUBLIC_PROFILE_FIELDS } from '@/lib/publicProfileFields'
import { ProfileSkeleton } from '@/components/ScreenSkeletons'

export default function PublicPlayerProfile() {
  const { username, id } = useParams<{ username?: string; id?: string }>()
  const { profile: currentUserProfile } = useAuthStore()
  const isCurrentUserTestAccount = currentUserProfile?.is_test_account ?? false
  // Staging shows test accounts to everyone for QA.
  const isStaging = import.meta.env.VITE_SUPABASE_URL?.includes('ivjkdaylalhsteyyclvl')

  // Cache key for the public profile row. Computed up front so the FIRST render can
  // SEED from cache synchronously — otherwise a fresh mount (e.g. tapping "View
  // Profile" from the Community preview, which crosses routes) paints one full-screen
  // spinner frame before the effect's peek runs.
  const cacheKey = publicProfileCacheKey('public-profile', { username, id })

  // Only seed the cached row when it's SAFE to paint for this viewer — the test gate
  // passes and (for a logged-in viewer) a recent block check said not-blocked — so a
  // blocked/hidden profile never flashes before the async gate runs.
  const seededProfile = safeSeedPublicProfile<PublicProfile>(cacheKey, {
    viewerId: currentUserProfile?.id,
    viewerIsTest: isCurrentUserTestAccount,
    isStaging,
  })
  const [profile, setProfile] = useState<PublicProfile | null>(seededProfile)
  const [isLoading, setIsLoading] = useState(!seededProfile)
  const t = useProfileT()
  const tEnum = useEnumsT()
  // A catalog key, so the message follows the interface language.
  const [error, setError] = useState<'invalidUrl' | 'notFound' | 'unavailable' | 'loadFailed' | null>(null)

  // Tab title resolves to the player/coach name once loaded; falls back
  // to a neutral "Player" / "Coach" while the fetch resolves so the tab
  // doesn't flash the static index.html title.
  const profileRoleLabel = profile?.role === 'coach' ? tEnum('role.coach') : tEnum('role.player')
  useDocumentTitle(profile?.full_name ? t('publicPlayerProfile.documentTitle', { name: profile.full_name, role: profileRoleLabel }) : profileRoleLabel)

  // Pure: returns the block status, sets no state (so a late-resolving check from a
  // previous profile can't stamp an error onto the profile you navigated to).
  const checkBlocked = async (myId: string, otherId: string): Promise<boolean> => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data } = await (supabase as any).rpc('is_blocked_pair', { p_user_a: myId, p_user_b: otherId })
      return !!data
    } catch { /* fail open */ return false }
  }

  // Start the first video posters now, in parallel with the profile row and
  // gates (see prefetchProfileVideoPosters): by id or by username, whichever
  // the URL carries.
  useEffect(() => { prefetchProfileVideoPosters(id ? { id } : { username }) }, [id, username])

  useEffect(() => {
    let cancelled = false
    const fetchProfile = async () => {
      if (!cacheKey) {
        setError('invalidUrl')
        setIsLoading(false)
        return
      }

      // Warm-cache fast path — paint from cache ONLY when it's safe for this viewer
      // (test gate + cached-not-blocked); otherwise show the loader and let the async
      // gate below decide, so a blocked/hidden profile never flashes.
      const cached = safeSeedPublicProfile<PublicProfile>(cacheKey, {
        viewerId: currentUserProfile?.id,
        viewerIsTest: isCurrentUserTestAccount,
        isStaging,
      })
      if (cached) {
        setProfile(cached)
        setIsLoading(false)
      } else {
        setIsLoading(true)
      }
      setError(null)

      try {
        // The profiles row is viewer-independent, so it's cached per-profile and
        // shared across navigations. Not-found is returned as null (cheap negative
        // cache); transient errors throw and are NOT cached.
        const typed = await requestCache.dedupe<PublicProfile | null>(
          cacheKey,
          async () => {
            const base = supabase
              .from('profiles')
              .select(PUBLIC_PROFILE_FIELDS)
              .in('role', ['player', 'coach']) // Support both players and coaches
            const { data, error: fetchError } = await (
              username ? base.eq('username', username) : base.eq('id', id!)
            ).maybeSingle()
            // maybeSingle: 0 rows is DATA (null), not an error — .single() made every
            // hidden/unknown profile visit log a 406 in the console.
            if (fetchError) throw fetchError
            if (!data) return null
            // Age is server-computed (raw DOB is owner-only post age-gate).
            const profileId = (data as unknown as { id: string }).id
            const { data: ages } = await supabase.rpc('get_profile_ages', { p_ids: [profileId] })
            const serverAge = ages?.find((a) => a.profile_id === profileId)?.age ?? null
            // Coach status pill ("Recruiting" when the coach recruits and is
            // not open to coach): coach_recruits_for_team is readable by
            // signed-in members only — anon has no grant on the column, so it
            // is read on its own and never joins the shared field list (one
            // ungranted column would fail the whole anon select).
            let recruits: boolean | null = null
            if ((data as unknown as { role: string }).role === 'coach' && useAuthStore.getState().user) {
              const { data: flag, error: flagError } = await supabase.from('profiles').select('coach_recruits_for_team').eq('id', profileId).maybeSingle()
              if (!flagError) recruits = (flag as { coach_recruits_for_team: boolean | null } | null)?.coach_recruits_for_team ?? null
            }
            return { ...(data as object), server_age: serverAge, ...(recruits === null ? {} : { coach_recruits_for_team: recruits }) } as unknown as PublicProfile
          },
          PUBLIC_PROFILE_TTL,
        )
        if (cancelled) return

        if (!typed) {
          setProfile(null)
          setError('notFound')
          return
        }

        // Test-profile gating (per viewer)
        if (typed.is_test_account && !isCurrentUserTestAccount && !isStaging) {
          setProfile(null)
          setError('notFound')
          return
        }

        // Block check (per viewer pair). Remember the result so the NEXT visit can
        // gate the cache seed synchronously and never flash a blocked profile.
        if (currentUserProfile) {
          const blocked = await checkBlocked(currentUserProfile.id, typed.id)
          if (cancelled) return
          rememberBlockedPair(currentUserProfile.id, typed.id, blocked)
          if (blocked) {
            setProfile(null)
            setError('unavailable')
            return
          }
        }

        setProfile(typed)
      } catch (err) {
        if (cancelled) return
        logger.error('Error fetching profile:', err)
        setError('loadFailed')
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    }

    fetchProfile()
    return () => { cancelled = true }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [username, id, isCurrentUserTestAccount, currentUserProfile?.id])

  // Track profile view (skip own profile)
  const isOwnProfile = currentUserProfile?.id === profile?.id
  useEffect(() => {
    if (!profile || isOwnProfile) return
    const ref = new URLSearchParams(window.location.search).get('ref') || 'direct'
    trackDbEvent('profile_view', 'profile', profile.id, { viewed_role: profile.role, source: ref })
    void trackProfileView(profile.role, profile.id)
    // Anon-only counterpart — fires for external/share-link visitors so we
    // can measure the share funnel without logging identifying info.
    if (!currentUserProfile) trackPublicProfileViewed(profile.role)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.id])

  // Per-profile <title> + OG meta description for WhatsApp/Slack/iMessage previews.
  // Per-profile OG image deferred to v2 — link previews still use the site default.
  usePublicProfileMeta({
    displayName: profile?.full_name ?? null,
    roleLabel: profile?.role ?? 'player',
    description: profile?.bio ?? null,
    canonicalUrl: profile
      ? `https://inhockia.com/${profile.role === 'coach' ? 'coaches' : 'players'}/${profile.username || `id/${profile.id}`}`
      : undefined,
  })

  if (isLoading) {
    return <ProfileSkeleton variant="person" visited />
  }

  if (error || !profile) {
    // Coach and player share this page; the URL says which noun to use.
    const noun = window.location.pathname.startsWith('/coaches') ? 'coach' : 'player'
    return <ProfileUnavailable noun={noun} message={error ? t(`publicPlayerProfile.errors.${error}`) : null} />
  }

  // Coerce nullable verification fields to the stricter shape the dashboard
  // components expect (boolean | undefined, not boolean | null). Same trick
  // for both player and coach paths below.
  const verifiedBoolean = profile.is_verified ?? undefined
  const verifiedAtString = profile.verified_at ?? undefined

  if (profile.role === 'coach') {
    return (
      <>
        <CoachDashboard
          profileData={{
            ...profile,
            email: '',
            contact_email_public: profile.contact_email_public ?? false,
            is_verified: verifiedBoolean,
            verified_at: verifiedAtString,
          }}
          readOnly={true}
          isOwnProfile={isOwnProfile}
        />
        <PublicProfileFooterCTA />
      </>
    )
  }

  const playerProfileData: PlayerProfileShape = {
    ...profile,
    email: '',
    contact_email_public: profile.contact_email_public ?? false,
    is_verified: verifiedBoolean,
    verified_at: verifiedAtString,
  }

  return (
    <>
      <PlayerDashboard profileData={playerProfileData} readOnly={true} isOwnProfile={isOwnProfile} viewerRole={currentUserProfile?.role ?? null} />
      <PublicProfileFooterCTA />
    </>
  )
}
