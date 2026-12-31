/**
 * useMyBrand Hook
 *
 * React hook for fetching the current authenticated user's brand.
 * Used on the Brand dashboard and onboarding pages.
 */

import type { TablesUpdate } from '@/lib/database.types'
import { useState, useCallback, useEffect, useRef } from 'react'
import { supabase } from '@/lib/supabase'
import { logger } from '@/lib/logger'
import { useAuthStore } from '@/lib/auth'
import type { BrandDetail } from './useBrand'
import { tBrands } from '@/i18n/ns/brands'

interface UseMyBrandResult {
  brand: BrandDetail | null
  isLoading: boolean
  error: string | null
  hasBrand: boolean
  refetch: () => Promise<void>
  createBrand: (data: CreateBrandInput) => Promise<{ success: boolean; slug?: string; error?: string }>
  updateBrand: (data: UpdateBrandInput) => Promise<{ success: boolean; error?: string }>
}

export interface CreateBrandInput {
  name: string
  slug: string
  category: string
  /** Country the brand operates from. Required as of migration
   *  20260525120000 — the RPC rejects null. Used for country-filtered
   *  brand discovery (search, marketplace). */
  country_id: number
  bio?: string
  logo_url?: string
  website_url?: string
  instagram_url?: string
}

export interface UpdateBrandInput {
  name?: string
  bio?: string
  logo_url?: string
  website_url?: string
  instagram_url?: string
  category?: string
  /** '' clears the cover. */
  cover_url?: string
  open_to_partners?: boolean
  /** Brand edit screen: the country the brand operates from. */
  country_id?: number
}

/**
 * The last brand loaded, per signed-in user, kept for the app session. Coming
 * back to the Profile tab used to show the skeleton again while the same brand
 * reloaded (simulator, 2026-11-28); now it shows what it had at once and
 * refreshes behind it.
 */
let lastBrand: { userId: string; brand: BrandDetail } | null = null

export function useMyBrand(): UseMyBrandResult {
  const { user, profile, refreshProfile } = useAuthStore()
  const cached = user && lastBrand?.userId === user.id ? lastBrand.brand : null
  const [brand, setBrand] = useState<BrandDetail | null>(cached)
  const [isLoading, setIsLoading] = useState(!cached)
  const [error, setError] = useState<string | null>(null)
  // Once the brand has loaded, a refetch (after a save) keeps it on screen:
  // no loading flag (the dashboard swaps to a skeleton on it, tearing down
  // the phone edit screen mid-save) and no reset to null on a failed
  // refetch (the dashboard sends a brand-less owner to onboarding).
  const loadedRef = useRef(cached != null)

  const fetchMyBrand = useCallback(async () => {
    if (!user || profile?.role !== 'brand') {
      setBrand(null)
      setIsLoading(false)
      return
    }

    try {
      if (!loadedRef.current) setIsLoading(true)
      setError(null)

      const { data, error: rpcError } = await supabase.rpc('get_my_brand')

      if (rpcError) {
        throw rpcError
      }

      setBrand(data as BrandDetail | null)
      loadedRef.current = data != null
      lastBrand = data ? { userId: user.id, brand: data as unknown as BrandDetail } : null
    } catch (err) {
      logger.error('[useMyBrand] Error fetching brand:', err)
      setError(err instanceof Error ? err.message : tBrands('hookErrors.myBrandLoad'))
      if (!loadedRef.current) setBrand(null)
    } finally {
      setIsLoading(false)
    }
  }, [user, profile?.role])

  const createBrand = useCallback(async (data: CreateBrandInput) => {
    try {
      const { data: result, error: rpcError } = await supabase.rpc('create_brand', {
        p_name: data.name,
        p_slug: data.slug,
        p_category: data.category,
        // p_country_id added in migration 20260525120000 — required.
        // Generated database.types.ts may still type the previous 9-arg
        // signature until regenerated post-deploy, so cast through `as never`
        // (mirrors the existing check_brand_slug_available pattern earlier
        // in this file).
        p_country_id: data.country_id as never,
        p_bio: (data.bio ?? null) as string | undefined,
        p_logo_url: (data.logo_url ?? null) as string | undefined,
        p_website_url: (data.website_url ?? null) as string | undefined,
        p_instagram_url: (data.instagram_url ?? null) as string | undefined,
        // Atomic profile-identity sync — folded into the RPC by migration
        // 20260501120000. Replaces the previous post-RPC profiles.update
        // which could leave the user in a half-state if the network dropped
        // between the brand insert and the profile sync.
        p_profile_full_name: (data.name ?? null) as string | undefined,
        p_profile_avatar_url: (data.logo_url ?? null) as string | undefined,
      })

      if (rpcError) {
        throw rpcError
      }

      const response = result as { success: boolean; brand_id: string; slug: string }

      // Refetch to get the full brand data
      await fetchMyBrand()

      return { success: true, slug: response.slug }
    } catch (err) {
      logger.error('[useMyBrand] Error creating brand:', err)
      return {
        success: false,
        error: err instanceof Error ? err.message : tBrands('hookErrors.myBrandCreate'),
      }
    }
  }, [fetchMyBrand])

  const updateBrand = useCallback(async (data: UpdateBrandInput) => {
    try {
      const { error: rpcError } = await supabase.rpc('update_brand', {
        p_name: (data.name ?? null) as string | undefined,
        p_bio: (data.bio ?? null) as string | undefined,
        p_logo_url: (data.logo_url ?? null) as string | undefined,
        p_website_url: (data.website_url ?? null) as string | undefined,
        p_instagram_url: (data.instagram_url ?? null) as string | undefined,
        p_category: (data.category ?? null) as string | undefined,
        ...(data.cover_url !== undefined ? { p_cover_url: data.cover_url } : {}),
        ...(data.open_to_partners !== undefined ? { p_open_to_partners: data.open_to_partners } : {}),
        ...(data.country_id !== undefined ? { p_country_id: data.country_id } : {}),
      })

      if (rpcError) {
        throw rpcError
      }

      // Sync brand identity to profile so it stays consistent everywhere
      if (user) {
        const profileUpdate: TablesUpdate<'profiles'> = {}
        if (data.name) profileUpdate.full_name = data.name
        if (data.logo_url) profileUpdate.avatar_url = data.logo_url
        if (Object.keys(profileUpdate).length > 0) {
          await supabase.from('profiles').update(profileUpdate).eq('id', user.id)
          // The menu and the top bar read the name and picture from the signed-in profile.
          void refreshProfile()
        }
      }

      // Refetch to get the updated data
      await fetchMyBrand()

      return { success: true }
    } catch (err) {
      logger.error('[useMyBrand] Error updating brand:', err)
      return {
        success: false,
        error: err instanceof Error ? err.message : tBrands('hookErrors.myBrandUpdate'),
      }
    }
  }, [fetchMyBrand, refreshProfile, user])

  useEffect(() => {
    fetchMyBrand()
  }, [fetchMyBrand])

  return {
    brand,
    isLoading,
    error,
    hasBrand: brand !== null,
    refetch: fetchMyBrand,
    createBrand,
    updateBrand,
  }
}
