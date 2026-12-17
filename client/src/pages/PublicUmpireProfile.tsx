/**
 * PublicUmpireProfile
 *
 * Read-only public view for umpire profiles. Mirrors PublicClubProfile's
 * shape (single role, no ambiguous player/coach fallthrough). Fetches
 * with an explicit `role = 'umpire'` filter so player/coach rows can't
 * bleed in if a URL collision ever occurs.
 */

import { useState, useEffect } from 'react'
import { useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { logger } from '../lib/logger'
import { requestCache } from '../lib/requestCache'
import { PUBLIC_PROFILE_TTL, publicProfileCacheKey, safeSeedPublicProfile, rememberBlockedPair } from '../lib/publicProfileCache'
import type { Profile } from '../lib/supabase'
import UmpireDashboard, { type UmpireProfileShape } from './UmpireDashboard'
import { useAuthStore } from '../lib/auth'
import { trackDbEvent } from '../lib/trackDbEvent'
import { trackProfileView, trackPublicProfileViewed } from '../lib/analytics'
import { usePublicProfileMeta } from '@/hooks/usePublicProfileMeta'
import ProfileUnavailable from '@/components/profile/ProfileUnavailable'
import PublicProfileFooterCTA from '@/components/profile/PublicProfileFooterCTA'
import { useProfileT } from '@/i18n/ns/profile'

type PublicUmpireShape = Partial<Profile> &
  Pick<
    Profile,
    | 'id'
    | 'role'
    | 'username'
    | 'full_name'
    | 'avatar_url'
    | 'base_location'
    | 'bio'
    | 'nationality'
    | 'nationality_country_id'
    | 'nationality2_country_id'
    | 'gender'
    | 'umpiring_categories'
  > & {
    is_test_account?: boolean
    // Server-computed age (get_profile_ages) — raw DOB is owner-only.
    server_age?: number | null
  }

// SELECT list moved to `client/src/lib/publicProfileFields.ts` (see note
// in PublicPlayerProfile.tsx for rationale).
import { useHoldTabBar } from '@/lib/navChrome'
import { PUBLIC_UMPIRE_FIELDS } from '@/lib/publicProfileFields'
import { PageSpinner } from '@/components/ui/PageSpinner'

export default function PublicUmpireProfile() {
  const { username, id } = useParams<{ username?: string; id?: string }>()
  const { profile: currentUserProfile } = useAuthStore()
  const isCurrentUserTestAccount = currentUserProfile?.is_test_account ?? false
  // Staging shows test accounts to everyone for QA.
  const isStaging = import.meta.env.VITE_SUPABASE_URL?.includes('ivjkdaylalhsteyyclvl')

  // Cache key for the public umpire row. Computed up front so the FIRST render can
  // SEED from cache synchronously — otherwise a fresh mount (crossing routes) paints
  // one full-screen spinner frame before the effect's peek runs.
  const cacheKey = publicProfileCacheKey('public-umpire', { username, id })

  // Only seed the cached row when it's SAFE to paint for this viewer — test gate +
  // (for a logged-in viewer) a recent block check said not-blocked.
  const seededProfile = safeSeedPublicProfile<PublicUmpireShape>(cacheKey, {
    viewerId: currentUserProfile?.id,
    viewerIsTest: isCurrentUserTestAccount,
    isStaging,
  })
  const [profile, setProfile] = useState<PublicUmpireShape | null>(seededProfile)
  const [isLoading, setIsLoading] = useState(!seededProfile)
  const t = useProfileT()
  // A catalog key, so the message follows the interface language.
  const [error, setError] = useState<'invalidUrl' | 'notFound' | 'unavailable' | 'loadFailed' | null>(null)

  // Pure: returns block status, sets no state (so a late check from a previous
  // profile can't stamp an error onto the one you navigated to).
  const checkBlocked = async (myId: string, otherId: string): Promise<boolean> => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data } = await (supabase as any).rpc('is_blocked_pair', { p_user_a: myId, p_user_b: otherId })
      return !!data
    } catch { /* fail open */ return false }
  }

  useEffect(() => {
    let cancelled = false
    const fetchProfile = async () => {
      if (!cacheKey) {
        setError('invalidUrl')
        setIsLoading(false)
        return
      }

      // Warm-cache fast path — paint from cache ONLY when it's safe for this viewer
      // (test gate + cached-not-blocked); otherwise show the loader and gate below.
      const cached = safeSeedPublicProfile<PublicUmpireShape>(cacheKey, {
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
        // Viewer-independent umpire row, cached per umpire across navigations.
        // Not-found returns null (negative cache); transient errors throw, not cached.
        const typed = await requestCache.dedupe<PublicUmpireShape | null>(
          cacheKey,
          async () => {
            const base = supabase
              .from('profiles')
              .select(PUBLIC_UMPIRE_FIELDS)
              .eq('role', 'umpire')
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
            return { ...(data as object), server_age: serverAge } as unknown as PublicUmpireShape
          },
          PUBLIC_PROFILE_TTL,
        )
        if (cancelled) return

        if (!typed) {
          setProfile(null)
          setError('notFound')
          return
        }
        if (typed.is_test_account && !isCurrentUserTestAccount && !isStaging) {
          setProfile(null)
          setError('notFound')
          return
        }
        // Block check (per viewer pair). Remember the result so the NEXT visit gates
        // the cache seed synchronously and never flashes a blocked profile.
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
        logger.error('Error fetching umpire profile:', err)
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
    trackDbEvent('profile_view', 'profile', profile.id, { viewed_role: 'umpire', source: ref })
    void trackProfileView('umpire', profile.id)
    if (!currentUserProfile) trackPublicProfileViewed('umpire')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.id])

  usePublicProfileMeta({
    displayName: profile?.full_name ?? null,
    roleLabel: 'umpire',
    description: profile?.bio ?? null,
    canonicalUrl: profile
      ? `https://inhockia.com/umpires/${profile.username || `id/${profile.id}`}`
      : undefined,
  })

  useHoldTabBar(isLoading)
  if (isLoading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <PageSpinner className="mb-4 inline-block" />
          <p className="text-gray-600">{t('publicUmpireProfile.loading')}</p>
        </div>
      </div>
    )
  }

  if (error || !profile) {
    return <ProfileUnavailable noun="umpire" message={error ? t(`publicUmpireProfile.errors.${error}`) : null} />
  }

  // Pass the umpire-specific columns through via the cast — UmpireDashboard
  // narrow-casts them again internally. Safe: we fetched them above and the
  // dashboard treats missing fields as "not set" rather than crashing.
  return (
    <>
      <UmpireDashboard
        profileData={profile as UmpireProfileShape}
        readOnly={true}
        isOwnProfile={isOwnProfile}
      />
      <PublicProfileFooterCTA />
    </>
  )
}
