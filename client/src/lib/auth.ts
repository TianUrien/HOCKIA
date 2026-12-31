import { forgetAllOwnTexts } from '@/lib/ownTextStore'
import { create } from 'zustand'
import { clearCachedThreads } from '@/lib/chatThreadCache'
import { forgetSessionMemory } from '@/lib/sessionMemory'
import { clearOfferContacts } from '@/lib/offerContactMarker'
import { clearFeedbackDraft } from '@/lib/feedbackDraft'
import * as Sentry from '@sentry/react'
import type { User, PostgrestError, Session, AuthError } from '@supabase/supabase-js'
import { AuthApiError } from '@supabase/supabase-js'
import type { Profile, ProfileInsert } from './supabase'
import { supabase, AUTH_STORAGE_KEY } from './supabase'
import { getAuthRedirectUrl } from './siteUrl'
import { requestCache, generateCacheKey } from './requestCache'
import { purgeStaleApiCaches } from './purgeStaleApiCaches'
import { invalidatePublicProfileCache } from './publicProfileCache'
import { monitor } from './monitor'
import { logger } from './logger'
import { useUnreadStore } from './unread'
import { useDiscoverChat } from '@/hooks/useDiscover'
import { reportSupabaseError, reportAuthFlowError } from './sentryHelpers'
import { setUserProperties, clearUserProperties, trackLogin } from './analytics'
import { phIdentify, phReset } from './posthog'
import { trackDbEvent } from './trackDbEvent'
import { submitSignupAttribution } from '@/lib/attribution'
import { trackUserDevice } from './trackUserDevice'
import { detectPlatform } from './detectPlatform'
import { removeThisDevicePushSubscription } from './nativePush'
import { queryClient } from './queryClient'
import { useUploadManager } from './uploadManager'
import { clearFriendshipEdgeCache } from '@/hooks/friendshipEdgeCache'
import { clearShortlistsStore } from '@/hooks/useShortlists'
import { clearSavedProfileIds } from '@/hooks/useSavedProfiles'
import { clearRecruitingContext } from '@/hooks/useRecruitingContext'
import { clearSignedThumbnailCache } from '@/hooks/useSignedVideoThumbnail'
import { getCaptchaToken, reportCaptchaCoverage } from '@/lib/captcha'
import { tAuth } from '@/i18n/ns/auth'
import { clearPersonalDraftsOnDevice } from '@/lib/profileDrafts'

/**
 * The member's own profile from the last successful fetch, kept on the device
 * so a returning member's app opens on it instead of holding the launch
 * screen until the profile request returns (simulator, 2026-11-28: ~1.5 s of
 * logo on every cold start). It is refreshed right after, and removed on
 * sign-out with the session itself (clearLocalSession).
 */
const OWN_PROFILE_KEY = 'hockia-own-profile-v1'
const OWN_PROFILE_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000

function saveOwnProfile(profile: Profile): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return
    window.localStorage.setItem(OWN_PROFILE_KEY, JSON.stringify({ id: profile.id, at: Date.now(), profile }))
  } catch { /* private mode or full: the next launch fetches as before */ }
}

export function readOwnProfile(userId: string, now = Date.now()): { profile: Profile; at: number } | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null
    const raw = window.localStorage.getItem(OWN_PROFILE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { id?: string; at?: number; profile?: Profile }
    if (!parsed.profile || parsed.id !== userId || parsed.profile.id !== userId) return null
    if (typeof parsed.at !== 'number' || now - parsed.at > OWN_PROFILE_MAX_AGE_MS) return null
    return { profile: parsed.profile, at: parsed.at }
  } catch {
    return null
  }
}

function forgetOwnProfile(): void {
  try { window.localStorage.removeItem(OWN_PROFILE_KEY) } catch { /* noop */ }
}

interface AuthState {
  user: User | null
  profile: Profile | null
  loading: boolean
  hasCompletedOnboardingRedirect: boolean
  profileStatus: 'idle' | 'fetching' | 'missing' | 'loaded' | 'error'
  profileFetchedAt: number | null
  setUser: (user: User | null) => void
  setProfile: (profile: Profile | null) => void
  setLoading: (loading: boolean) => void
  setHasCompletedOnboardingRedirect: (value: boolean) => void
  signOut: () => Promise<void>
  fetchProfile: (userId: string, options?: { force?: boolean }) => Promise<void>
  refreshProfile: () => Promise<void>
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  profile: null,
  loading: true,
  hasCompletedOnboardingRedirect: false,
  profileStatus: 'idle',
  profileFetchedAt: null,
  
  setUser: (user) => set({ user }),
  setProfile: (profile) => {
    set((state) => ({
      profile,
      profileStatus: profile ? 'loaded' : state.profileStatus,
      profileFetchedAt: profile ? Date.now() : state.profileFetchedAt
    }))
    // Any local profile mutation routed through the store must also bust the cached
    // PUBLIC profile rows for this person — the force-refresh path (fetchProfile)
    // does it too, but several one-tap surfaces (AvailabilityToggleStrip's
    // Open-to-Play/Coach, ClubLinkPrompt's club link) write a PUBLIC column then call
    // setProfile() WITHOUT a force-refresh. Doing it here makes "edit ⇒ owner sees it
    // immediately" structural, so a new quick-edit surface can't silently bypass it.
    // (Cheap ≤6 Map deletes; a no-op when the keys aren't cached.)
    if (profile) {
      invalidatePublicProfileCache({ id: profile.id, username: profile.username })
      saveOwnProfile(profile)
    }
  },
  setLoading: (loading) => set({ loading }),
  setHasCompletedOnboardingRedirect: (value) => set({ hasCompletedOnboardingRedirect: value }),
  
  signOut: async () => {
    Sentry.addBreadcrumb({
      category: 'supabase',
      message: 'auth.signOut.global',
      level: 'info'
    })
    // Native: drop this device's push row while the session can still write
    // it, so the next account on this phone never gets this account's pushes.
    // Bounded so a slow network never holds up signing out.
    // Same window for the files of an unfinished post, when there is one.
    const userId = get().user?.id
    const hasDraft = localStorageAvailable() && window.localStorage.getItem(`hockia-composer-draft:${userId}:post`)
    await Promise.race([
      Promise.allSettled([
        removeThisDevicePushSubscription(userId),
        hasDraft && userId ? import('@/lib/composerDraft').then((m) => m.discardDraftOnSignOut(userId)) : null,
      ]),
      new Promise<void>((resolve) => setTimeout(resolve, 3000)),
    ])
    const { error } = await supabase.auth.signOut({ scope: 'global' })

    if (error) {
      logger.error('[AUTH_STORE] Failed to sign out via Supabase', { error })
      reportSupabaseError('auth_flow.global_sign_out', error, undefined, {
        feature: 'auth_flow',
        operation: 'sign_out'
      })
      await clearLocalSession('manual-sign-out-fallback', { skipSupabaseSignOut: true })
      throw error
    }

    await clearLocalSession('manual-sign-out', { skipSupabaseSignOut: true })
  },

  refreshProfile: async () => {
    const userId = get().user?.id
    if (!userId) return
    await get().fetchProfile(userId, { force: true })
  },
  
  fetchProfile: async (userId, options) => {
    const cacheKey = generateCacheKey('profile', { id: userId })
    const forceRefresh = options?.force ?? false
    const startedAt = Date.now()
    // A refresh of the profile already on screen (the one kept from the last
    // launch, or a re-fetch) stays 'loaded': flipping to 'fetching' blanked
    // routes that wait on it (RecruiterOnlyRoute) for no reason.
    set((state) => (state.profile?.id === userId ? {} : { profileStatus: 'fetching' }))

    try {
      if (forceRefresh) {
        requestCache.invalidate(cacheKey)
      }
      const fetchOnce = async () => {
        Sentry.addBreadcrumb({
          category: 'supabase',
          message: 'profiles.fetch',
          data: { userId },
          level: 'info'
        })

        // profiles_self (self-only view) instead of the base table: it is the
        // one surface that still carries the owner's raw date_of_birth after
        // the age-gate column revoke (PostgREST select=* fails on any
        // ungranted column, so the base table would 42501 here).
        const runQuery = () =>
          withTimeLimit(
            supabase
              .from('profiles_self')
              .select('*')
              .eq('id', userId)
              .single(),
          )

        let { data, error } = await runQuery()

        // 42501 (insufficient_privilege) during /auth/callback is the
        // JWT-attachment race: supabase-js fires fetchProfile before the
        // freshly-issued session lands on the client, so the request
        // falls through to the `anon` role which lacks table-level
        // SELECT on profiles. Wait briefly and retry once — the session
        // typically attaches within a frame. If it still fails, fall
        // through to the existing report-and-throw path.
        if (error && (error as PostgrestError).code === '42501') {
          Sentry.addBreadcrumb({
            category: 'supabase',
            message: 'profiles.fetch.retry_after_42501',
            data: { userId },
            level: 'warning',
          })
          await new Promise((resolve) => setTimeout(resolve, 150))
          const retry = await runQuery()
          data = retry.data
          error = retry.error
        }

        if (error) {
          const pgError = error as PostgrestError
          if (pgError.code === 'PGRST116' || pgError.details?.includes('0 rows')) {
            return null
          }
          reportSupabaseError('auth_flow.fetch_profile', error, { userId }, {
            feature: 'auth_flow',
            operation: 'fetch_profile'
          })
          throw error
        }
        // The self view returns exactly one profiles row for auth.uid(), but
        // generated view types are all-nullable — restore the table Row type.
        return data as unknown as Profile
      }

      let data = await monitor.measure('fetch_profile', async () => {
        return await requestCache.dedupe(cacheKey, fetchOnce)
      }, { userId })

      const duration = Date.now() - startedAt
      if (!data) {
        const currentUser = get().user
        const roleMetadata = (currentUser?.user_metadata?.role as string | undefined) ?? null
        const email = currentUser?.email ?? null

        if (currentUser && roleMetadata && email) {
          logger.info('[AUTH_STORE] Creating placeholder profile', { userId, role: roleMetadata })
          const insertPayload: ProfileInsert = {
            id: currentUser.id,
            email,
            role: roleMetadata,
            full_name: '',
            base_location: '',
            nationality: ''
          }

          Sentry.addBreadcrumb({
            category: 'supabase',
            message: 'profiles.placeholder_insert',
            data: { userId },
            level: 'info'
          })
          // No `.select('*')` returning: RETURNING respects column SELECT
          // grants, which exclude date_of_birth after the age-gate revoke.
          // Insert, then refetch through the self view.
          const { error: insertError } = await supabase
            .from('profiles')
            .insert(insertPayload)

          if (insertError) {
            const pgInsertError = insertError as PostgrestError
            if (pgInsertError.code === '23505') {
              logger.warn('[AUTH_STORE] Profile already existed during placeholder insert, retrying fetch', { userId })
              requestCache.invalidate(cacheKey)
              data = await requestCache.dedupe(cacheKey, fetchOnce)
            } else {
              logger.error('[AUTH_STORE] Error creating placeholder profile', { userId, insertError })
              reportSupabaseError('auth_flow.placeholder_profile_insert', insertError, { userId }, {
                feature: 'auth_flow',
                operation: 'create_profile'
              })
            }
          } else {
            requestCache.invalidate(cacheKey)
            data = await requestCache.dedupe(cacheKey, fetchOnce)
          }
        } else {
          // Expected for every new account since the account-first flow
          // (2026-10-03): no role is known until "Choose your role" creates
          // the row through create_profile_for_new_user.
          logger.info('[AUTH_STORE] No placeholder profile yet - role not chosen', { userId, hasUser: !!currentUser, roleMetadata, emailPresent: !!email })
        }
      }

      const resolvedAt = Date.now()
      if (data) {
        logger.debug('[AUTH_STORE] Profile fetched', { userId, duration })
        set({ profile: data, profileStatus: 'loaded', profileFetchedAt: resolvedAt })
        saveOwnProfile(data)
        // A force-refresh means the owner just changed their profile — bust the
        // cached PUBLIC profile rows (both id + username keys) for this person so
        // their own session reflects the edit immediately instead of waiting out the
        // 2-min TTL. (Other devices stay TTL-bounded; client caches can't cross.)
        if (forceRefresh) {
          invalidatePublicProfileCache({ id: data.id, username: data.username })
        }
        // Set GA4 user properties for analytics tracking. Fire-and-
        // forget — setUserProperties is async now (sha256 hashing the
        // userId via Web Crypto before passing to gtag), and login
        // doesn't depend on the GA write completing.
        void setUserProperties(userId, data.role)
        // PostHog: bind the anonymous history to this user so pre-signup
        // exploration and post-signup behaviour are one funnel. Role only —
        // never name/email (no PII into third-party analytics).
        phIdentify(userId, { role: data.role })
        // Fire-and-forget: stamp last_active_at on the server so the
        // "Active recently" Snapshot signal turns ✓. The RPC is throttled
        // to once per hour per user, so frequent profile re-fetches don't
        // generate write traffic. Failure is non-fatal — the signal stays
        // unchecked at worst.
        void (async () => {
          try {
            await supabase.rpc('touch_profile_activity')
          } catch (err) {
            logger.debug('[AUTH_STORE] touch_profile_activity failed', { userId, err })
          }
        })()
      } else {
        logger.warn('[AUTH_STORE] Profile missing after fetch', { userId, duration })
        set({ profile: null, profileStatus: 'missing', profileFetchedAt: resolvedAt })
      }
    } catch (error) {
      logger.error('[AUTH_STORE] Error fetching profile', { userId, error })
      set({ profileStatus: 'error', profileFetchedAt: Date.now() })
    }
  }
}))

/** Routes wait on this row with a loader and nothing else, so a request that
 *  never answers must end in the retry screen, like one that fails. */
export const PROFILE_FETCH_LIMIT_MS = 20_000

function withTimeLimit<T>(query: PromiseLike<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Profile request timed out')), PROFILE_FETCH_LIMIT_MS)
  })
  return Promise.race([query, limit]).finally(() => clearTimeout(timer))
}

const localStorageAvailable = () => typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'

interface ClearSessionOptions {
  skipSupabaseSignOut?: boolean
}

/** Which user we've already fired login analytics for — see the SIGNED_IN
 *  handler. Cleared on sign-out so a genuine re-login tracks again. */
let lastLoginTrackedUserId: string | null = null

const clearLocalSession = async (reason: string, options?: ClearSessionOptions) => {
  logger.warn('[AUTH_STORE] Clearing local session', { reason })

  if (!options?.skipSupabaseSignOut) {
    try {
      Sentry.addBreadcrumb({
        category: 'supabase',
        message: 'auth.signOut.local',
        data: { reason },
        level: 'info'
      })
      await supabase.auth.signOut({ scope: 'local' })
    } catch (signOutError) {
      logger.error('[AUTH_STORE] Failed to clear local session', { reason, signOutError })
      reportSupabaseError('auth_flow.local_sign_out', signOutError, { reason }, {
        feature: 'auth_flow',
        operation: 'sign_out'
      })
    }
  }

  requestCache.clear()
  // A campaign visit belongs to the member who made it, not to the next account on this device.
  clearOfferContacts()
  clearFeedbackDraft()
  // Private messages never outlive the session on a shared phone.
  clearCachedThreads()
  forgetSessionMemory()

  // Service-worker Cache Storage keys on URL alone — the Authorization header
  // is not part of the key — so any cached /rest/v1/ response would otherwise
  // outlive this session and could be served to the next person on a shared
  // device. The caching rule was removed on 2026-08-08; this clears whatever
  // already-installed devices still carry. Fire-and-forget: cache hygiene must
  // never delay or break sign-out.
  void purgeStaleApiCaches(reason)

  // React Query holds user-scoped data (Home feed + its has_liked flags,
  // search results, profile posts) under keys that carry NO user id, with a
  // 5-minute gcTime. Without this, user B signing in on the same device
  // within that window paints user A's feed and like-state as their own
  // (2026-07-14 audit; same class as the friendship-edge cache below).
  try {
    queryClient.clear()
  } catch (queryResetError) {
    logger.error('[AUTH_STORE] Failed to clear query cache during sign-out', { queryResetError })
  }

  // Module-level per-viewer caches.
  try {
    clearFriendshipEdgeCache()
  } catch (edgeResetError) {
    logger.error('[AUTH_STORE] Failed to clear friendship edges during sign-out', { edgeResetError })
  }

  // Recruiter/discovery module singletons that hold the PREVIOUS user's private
  // data — saved-profile ids, shortlists, active recruiting scope — plus the
  // signed video-thumbnail URL cache. Each self-heals via an owner-guard on the
  // next consumer mount, but that leaves a one-render FLASH of A's data for B on
  // an account switch. Clear them imperatively here, same as the caches above,
  // so no previous-user data can paint even for a frame.
  try {
    clearSavedProfileIds()
    clearShortlistsStore()
    clearRecruitingContext()
    clearSignedThumbnailCache()
  } catch (storeResetError) {
    logger.error('[AUTH_STORE] Failed to reset recruiter/media stores during sign-out', { storeResetError })
  }

  // In-flight uploads belong to the signed-out account (file names + TUS
  // handles); they must not render in the next account's upload UI. Abort the
  // TUS handles first — clearing the map alone leaves the fire-and-forget
  // pipeline streaming to Cloudflare (and DB-polling as anon) until timeout.
  try {
    const uploads = useUploadManager.getState().uploads
    for (const entry of Object.values(uploads)) {
      try {
        entry.transfer?.stop()
      } catch {
        /* best-effort */
      }
    }
    useUploadManager.setState({ uploads: {} })
  } catch (uploadResetError) {
    logger.error('[AUTH_STORE] Failed to reset upload manager during sign-out', { uploadResetError })
  }

  try {
    useUnreadStore.getState().reset()
  } catch (unreadResetError) {
    logger.error('[AUTH_STORE] Failed to reset unread store during sign-out', { unreadResetError })
  }

  // Clear HOCKIA AI chat history on sign-out. The Zustand store lives in
  // memory and would otherwise persist user A's conversation into user B's
  // session if account-switching happens without a hard refresh — and the
  // history is sent to nl-search as conversation context, so this is a
  // real cross-account leak path (LLM-visible + UI-visible).
  try {
    useDiscoverChat.getState().clearChat()
  } catch (discoverResetError) {
    logger.error('[AUTH_STORE] Failed to reset discover chat during sign-out', { discoverResetError })
  }

  // Remove ALL realtime channels to prevent leaked subscriptions across sessions.
  // Individual stores (unread, notifications) clean their own channels, but this
  // catches any orphaned channels from unmounted components (e.g. chat, messages page).
  try {
    const channels = supabase.getChannels()
    if (channels.length > 0) {
      logger.debug('[AUTH_STORE] Removing all realtime channels on sign-out', { count: channels.length })
      await supabase.removeAllChannels()
    }
  } catch (channelError) {
    logger.error('[AUTH_STORE] Failed to remove realtime channels during sign-out', { channelError })
  }

  if (localStorageAvailable()) {
    try {
      window.localStorage.removeItem(AUTH_STORAGE_KEY)
      // Also clear onboarding + pending state so the NEXT user who logs in
      // on this browser doesn't inherit the previous user's role / email.
      window.localStorage.removeItem('pending_role')
      window.localStorage.removeItem('pending_email')
      // Recent searches are the signed-out user's scouting interests, stored
      // under a key with no uid in it — they must not surface for the next
      // account on a shared device.
      window.localStorage.removeItem('hockia_recent_searches')
      window.localStorage.removeItem('playr_recent_searches')
      // Unfinished profile / onboarding / role drafts can hold a date of
      // birth or nationality: they must not stay on a shared device either.
      clearPersonalDraftsOnDevice()
      // The other text of an opportunity draft (the person's own words) goes with them.
      forgetAllOwnTexts()
    } catch (storageError) {
      logger.error('[AUTH_STORE] Failed to remove cached session from storage', { storageError })
    }
  }
  // Its own guard, so a failure above can never leave the profile behind.
  forgetOwnProfile()

  // Clear cross-tab auth intents too — redirect-after-login is stashed by
  // AuthScreen (for ?next= preservation) and ProtectedRoute (for unauth'd
  // deep links). Leaving it around lets the next login tab bounce to the
  // previous user's intended destination.
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem('hockia-redirect-after-login')
    } catch {
      /* noop */
    }
  }

  useAuthStore.setState({
    user: null,
    profile: null,
    loading: false,
    hasCompletedOnboardingRedirect: false,
    profileStatus: 'idle',
    profileFetchedAt: null
  })

  // Clear GA4 user properties
  clearUserProperties()
  // Drop the PostHog identity too — the next visitor on this browser must
  // start anonymous, not inherit the previous user's person profile.
  phReset()
  // Allow the next sign-in to be tracked (see the SIGNED_IN dedupe).
  lastLoginTrackedUserId = null

  Sentry.setUser(null)
}

export const isSessionExpiredError = (error: AuthError | null): error is AuthApiError => {
  if (!error) return false
  if (!(error instanceof AuthApiError)) return false
  const msg = error.message.toLowerCase()
  return (
    msg.includes('invalid refresh token') ||
    msg.includes('refresh token expired') ||
    msg.includes('refresh token not found') ||
    msg.includes('session expired') ||
    msg.includes('session not found') ||
    msg.includes('invalid claim') ||
    msg.includes('token is expired') ||
    error.status === 401 ||
    error.status === 403
  )
}

const handleSessionError = async (error: AuthError | null, context: string): Promise<boolean> => {
  if (!error) return false

  if (isSessionExpiredError(error)) {
    await clearLocalSession(context)
    return true
  }

  logger.error('[AUTH_STORE] Session error encountered', { context, error })
  return false
}

const clearPendingRole = () => {
  if (!localStorageAvailable()) return
  window.localStorage.removeItem('pending_role')
  window.localStorage.removeItem('pending_email')
}

const resolvePendingRole = (user: User | null): string | null => {
  if (!localStorageAvailable() || !user?.email) return null
  const pendingRole = window.localStorage.getItem('pending_role')
  const pendingEmail = window.localStorage.getItem('pending_email')
  if (pendingRole && pendingEmail && pendingEmail === user.email) {
    return pendingRole
  }
  return null
}

/**
 * Resolves the user's role and, when it's missing from the auth
 * `user_metadata`, backfills it. Resolution order:
 *   1. `user_metadata.role` (already set — nothing to do)
 *   2. `pendingRole` from localStorage (fresh-signup fallback)
 *   3. the loaded profile record's `role` (existing-user self-heal)
 *
 * Branch 3 needs the profile to be in the store, which only happens
 * after `fetchProfile`. The caller therefore runs this twice: once
 * before `fetchProfile` (so a signup has metadata for placeholder
 * creation) and once after. `profileLoaded` marks the post-fetch pass
 * — only then is an unresolved role a genuine error worth logging;
 * before that, a null result is expected and silently retried.
 */
const ensureUserRoleMetadata = async (
  user: User | null,
  options?: { profileLoaded?: boolean },
): Promise<string | null> => {
  if (!user) return null

  const currentRole = typeof user.user_metadata?.role === 'string' && user.user_metadata.role
    ? (user.user_metadata.role as string)
    : null

  if (currentRole) {
    clearPendingRole()
    return currentRole
  }

  const pendingRole = resolvePendingRole(user)
  if (pendingRole) {
    logger.warn('[AUTH_STORE] Hydrating missing role metadata from localStorage fallback', { userId: user.id, pendingRole })
    Sentry.addBreadcrumb({
      category: 'supabase',
      message: 'auth.updateUser.pendingRole',
      data: { userId: user.id },
      level: 'info'
    })
    const { data, error } = await supabase.auth.updateUser({ data: { role: pendingRole } })
    if (error) {
      logger.error('[AUTH_STORE] Failed to backfill role metadata from localStorage', { userId: user.id, error })
      reportSupabaseError('auth_flow.update_role_from_local_storage', error, { userId: user.id, pendingRole }, {
        feature: 'auth_flow',
        operation: 'update_role_metadata'
      })
    } else if (data.user) {
      useAuthStore.getState().setUser(data.user)
      clearPendingRole()
      return pendingRole
    }
  }

  const profileRole = useAuthStore.getState().profile?.role
  if (profileRole) {
    logger.warn('[AUTH_STORE] Backfilling missing role metadata from profile record', { userId: user.id, profileRole })
    Sentry.addBreadcrumb({
      category: 'supabase',
      message: 'auth.updateUser.profileRole',
      data: { userId: user.id },
      level: 'info'
    })
    const { data, error } = await supabase.auth.updateUser({ data: { role: profileRole } })
    if (error) {
      logger.error('[AUTH_STORE] Failed to sync role metadata from profile', { userId: user.id, error })
      reportSupabaseError('auth_flow.update_role_from_profile', error, { userId: user.id, profileRole }, {
        feature: 'auth_flow',
        operation: 'update_role_metadata'
      })
    } else if (data.user) {
      useAuthStore.getState().setUser(data.user)
      clearPendingRole()
      return profileRole
    }
  }

  if (options?.profileLoaded) {
    // A fresh account before "Choose your role" — expected, not an error.
    logger.info('[AUTH_STORE] Role not chosen yet', { userId: user.id })
  }
  return null
}

const runSessionEffects = async (session: Session | null) => {
  const { setUser, fetchProfile } = useAuthStore.getState()
  const user = session?.user ?? null
  setUser(user)

  if (user) {
    // First pass — resolves from auth metadata or the localStorage
    // pendingRole fallback. Runs before fetchProfile so a fresh signup
    // has role metadata in place for placeholder-profile creation.
    let resolvedRole = await ensureUserRoleMetadata(user)
    await fetchProfile(user.id)
    // Second pass — for an existing user whose auth metadata lacks a
    // role, the first pass can't reach the profile-role backfill branch
    // because the profile wasn't loaded yet. Retry now that it is.
    if (!resolvedRole) {
      resolvedRole = await ensureUserRoleMetadata(user, { profileLoaded: true })
    }
    const role = resolvedRole ?? (typeof user.user_metadata?.role === 'string' ? (user.user_metadata.role as string) : null)
    Sentry.setUser({ id: user.id, role: role ?? undefined })
    // Only once the profile row exists: user_devices references it, and a
    // call made earlier fails (a brand-new account has no row until
    // fetchProfile has created its placeholder).
    if (useAuthStore.getState().profile) {
      trackUserDevice(user.id)
    }
  } else {
    useAuthStore.setState({ profile: null, profileStatus: 'idle', profileFetchedAt: null })
    Sentry.setUser(null)
  }
}

// Initialize auth listener
export const initializeAuth = () => {
  const { setLoading } = useAuthStore.getState()

  // Check current session
  supabase.auth.getSession().then(async ({ data: { session }, error }) => {
    const handled = await handleSessionError(error, 'getSession')
    if (handled) {
      setLoading(false)
      return
    }

    // Returning member with the profile kept from the last launch: open on it
    // now and refresh behind it (runSessionEffects re-fetches it).
    const kept = session?.user ? readOwnProfile(session.user.id) : null
    if (session?.user && kept) {
      useAuthStore.setState({ user: session.user, profile: kept.profile, profileStatus: 'loaded', profileFetchedAt: kept.at })
      setLoading(false)
    }

    await runSessionEffects(session)
    setLoading(false)
  }).catch((error) => {
    // Initial-load path had no rejection handler: if getSession or
    // runSessionEffects threw, it surfaced as an unhandled promise rejection
    // and left `loading` stuck true (blank app). Fail safe.
    logger.error('[AUTH_STORE] Error during initial session load', { error })
    setLoading(false)
  })

  // Listen for auth changes
  const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
    // A brand-new account: write signup attribution NOW, at registration.
    // The old system wrote it at onboarding completion, so members who
    // stalled in onboarding had no attribution row at all (audit 2026-08-28).
    // Runs BEFORE the same-user skip below: on a reload during onboarding the
    // session is restored by getSession() first and INITIAL_SESSION then
    // arrives for the same user — the skip would swallow it. Cheap and
    // idempotent (browser flag + server first-write-wins), so it is safe here.
    if ((event === 'SIGNED_IN' || event === 'INITIAL_SESSION') && session?.user) {
      const createdAt = Date.parse(session.user.created_at ?? '')
      // 48h, not 15 min (audit 2026-08-28): an email signup's account is
      // created when the magic link is SENT; the first session arrives when
      // it is opened, which can be hours later. The server is first-write-
      // wins, so a wide window costs at most one no-op call per session.
      if (Number.isFinite(createdAt) && Date.now() - createdAt < 48 * 60 * 60 * 1000) {
        submitSignupAttribution(session.user.id)
      }
    }

    // If we already have an authenticated user and the incoming event carries
    // the same user, skip heavy re-processing. This prevents cascading state
    // resets (loading flash → ProtectedRoute unmounts children → form state
    // lost) caused by:
    //   - TOKEN_REFRESHED: JWT renewed on tab focus
    //   - SIGNED_IN via broadcast channel: another HOCKIA tab refreshed its token
    // We still process SIGNED_OUT (clear session) and USER_UPDATED (metadata
    // changed) which represent real user-state changes.
    const currentUser = useAuthStore.getState().user
    if (
      currentUser &&
      session?.user?.id === currentUser.id &&
      event !== 'SIGNED_OUT' &&
      event !== 'USER_UPDATED'
    ) {
      logger.debug('[AUTH_STORE] Auth event with same user, skipping', { event })
      return
    }

    // Changing the account (language, email) keeps the screen: loading here
    // replaced the whole page, and closed the sheet the change was made in.
    const ownUpdate = event === 'USER_UPDATED' && currentUser && session?.user?.id === currentUser.id && useAuthStore.getState().profile
    if (!ownUpdate) setLoading(true)

    if (!session && event === 'SIGNED_OUT') {
      clearLocalSession('onAuthStateChange-signed-out', { skipSupabaseSignOut: true })
        .finally(() => setLoading(false))
      return
    }

    if (event === 'SIGNED_IN' && session?.user) {
      const provider = session.user.app_metadata?.provider
      const method: 'google' | 'apple' | 'facebook' | 'email' =
        provider === 'google' || provider === 'apple' || provider === 'facebook' ? provider : 'email'
      Sentry.setTag('auth_method', method)
      Sentry.addBreadcrumb({
        category: 'auth',
        level: 'info',
        message: 'auth.signed_in',
        data: { method, platform: detectPlatform() },
      })
      // Supabase emits SIGNED_IN more than once for a single human sign-in —
      // initial session, token refresh, and the multi-tab broadcast noted
      // above all deliver it. Analytics ran on every emission, so `login`
      // landed twice ~1-15ms apart with distinct insert ids (observed in
      // PostHog 2026-07-27). Person counts were unaffected, which is why it
      // hid for so long, but every event-count metric read ~2x.
      // Fire the analytics ONCE per signed-in user; reset on sign-out so a
      // genuine re-login is tracked again.
      if (lastLoginTrackedUserId !== session.user.id) {
        lastLoginTrackedUserId = session.user.id
        trackLogin(method)
        trackDbEvent('login', undefined, undefined, { method, platform: detectPlatform() })
        // The device is recorded in runSessionEffects, after the profile has
        // loaded: here the profile row may not exist yet.
      }
    }


    runSessionEffects(session)
      .catch((error) => {
        logger.error('[AUTH_STORE] Error handling auth state change', { error, event })
        reportAuthFlowError('auth_state_change.run_session_effects', error, {
          event,
          userId: session?.user?.id ?? null,
          provider: session?.user?.app_metadata?.provider ?? null,
        })
      })
      .finally(() => setLoading(false))
  })

  return subscription
}

/**
 * Resend email verification
 * Used when user didn't receive the initial verification email
 */
export const resendVerificationEmail = async (email: string): Promise<{ success: boolean; error?: string }> => {
  try {
    Sentry.addBreadcrumb({
      category: 'supabase',
      message: 'auth.resendVerificationEmail',
      data: { email },
      level: 'info'
    })
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: email,
      options: {
        emailRedirectTo: getAuthRedirectUrl(),
        captchaToken: await getCaptchaToken('resend'),
      }
    })

    if (error) {
      logger.error('Error resending verification email:', error)
      reportSupabaseError('auth_flow.resend_verification', error, { email }, {
        feature: 'auth_flow',
        operation: 'resend_verification'
      })
      
      // Handle specific error cases
      if (error.message.includes('rate limit')) {
        return { success: false, error: tAuth('errors.resendRateLimited') }
      }
      
      if (error.message.includes('already confirmed')) {
        return { success: false, error: tAuth('errors.alreadyVerified') }
      }
      
      return { success: false, error: error.message }
    }

    reportCaptchaCoverage('resend')
    return { success: true }
  } catch (err) {
    logger.error('Unexpected error resending verification:', err)
    reportSupabaseError('auth_flow.resend_verification_unexpected', err, { email }, {
      feature: 'auth_flow',
      operation: 'resend_verification'
    })
    return { success: false, error: tAuth('errors.unexpected') }
  }
}
