/**
 * BrandDashboard
 *
 * Dashboard page for brand users to manage their brand profile.
 * Follows the same structural pattern as PlayerDashboard, CoachDashboard, and ClubDashboard.
 */

import { useEffect, useState, useRef, useCallback } from 'react'
import ProfileTopBar from '@/components/dashboard/ProfileTopBar'
import { Globe, Instagram, ExternalLink, Eye, Edit, Store, Package, Users, Plus, FileText, Loader2, Award, X } from 'lucide-react'
import { useNavigate, useSearchParams, Link } from 'react-router-dom'
import Header from '@/components/Header'
import { Avatar, Button, NextStepCard, WelcomeValueCard, FreshnessCard, SearchAppearancesCard, RoleBadge, ScrollableTabs, VerifiedBadge } from '@/components'
import ShareProfileButton from '@/components/profile/ShareProfileButton'
import { PulseSection } from '@/components/home/PulseSection'
import { useProfileFreshness } from '@/hooks/useProfileFreshness'
import type { FreshnessNudge } from '@/lib/profileFreshness'
import { useSearchAppearances } from '@/hooks/useSearchAppearances'
import { BrandForm, type BrandFormData, ProductCard, AddProductModal, BrandPostCard, AddPostModal, AddAmbassadorModal } from '@/components/brands'
import ProfilePostsTab from '@/components/ProfilePostsTab'
import ConfirmActionModal from '@/components/ConfirmActionModal'
import { useBrandProfileStrength, type ProfileStrengthBucket as BrandStrengthBucket } from '@/hooks/useBrandProfileStrength'
import { useBrandProducts } from '@/hooks/useBrandProducts'
import type { BrandProduct, CreateProductInput, UpdateProductInput } from '@/hooks/useBrandProducts'
import { useBrandPosts } from '@/hooks/useBrandPosts'
import type { BrandPost, CreatePostInput, UpdatePostInput } from '@/hooks/useBrandPosts'
import { useMyBrand } from '@/hooks/useMyBrand'
import { useBrandAnalytics } from '@/hooks/useBrandAnalytics'
import { useBrandAmbassadors } from '@/hooks/useBrandAmbassadors'
import { useAuthStore } from '@/lib/auth'
import AvailabilityToggleStrip from '@/components/AvailabilityToggleStrip'
import { useToastStore } from '@/lib/toast'
import { supabase } from '@/lib/supabase'
import { logger } from '@/lib/logger'
import { getTimeAgo, getInitials } from '@/lib/utils'
import Skeleton from '@/components/Skeleton'
import BrandProfileV2 from '@/components/profile/v2/BrandProfileV2'
import PushStack, { type StackScreen } from '@/components/nav/PushStack'
import { LeafBarAction, ProfileLeaf } from '@/components/profile/mobile/ProfileLeaf'
import { LEAF_FROM_PROFILE, useLeafNavigation } from '@/hooks/useLeafNavigation'
import BrandEditScreen from '@/components/brands/BrandEditScreen'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { buttonClassName } from '@/components/ui/buttonClasses'
import { useBrandsT } from '@/i18n/ns/brands'
import { useEnumsT } from '@/i18n/ns/enums'
import { brandCount } from '@/lib/brandOffers'

type TabType = 'overview' | 'products' | 'posts' | 'ambassadors' | 'followers'

const TABS: { id: TabType }[] = [
  { id: 'overview' },
  { id: 'products' },
  { id: 'posts' },
  { id: 'ambassadors' },
  { id: 'followers' },
]

/** The button of an empty list: the app's pill on phones, the old one on desktop. */
function EmptyAction({ phone, onClick, label }: { phone: boolean; onClick: () => void; label: string }) {
  if (phone) return <button type="button" onClick={onClick} className={buttonClassName({ size: 'large', className: 'gap-1.5' })}><Plus className="h-4 w-4" aria-hidden="true" />{label}</button>
  return <Button variant="primary" size="sm" onClick={onClick} className="gap-2"><Plus className="w-4 h-4" />{label}</Button>
}

export default function BrandDashboard() {
  const navigate = useNavigate()
  const t = useBrandsT()
  const tEnums = useEnumsT()
  const { user, profile } = useAuthStore()
  const { brand, isLoading: brandLoading, updateBrand, refetch: refetchBrand } = useMyBrand()
  const { addToast } = useToastStore()
  const isPhone = useMediaQuery('(max-width: 1023px)')
  const [searchParams, setSearchParams] = useSearchParams()

  const tabParam = searchParams.get('tab') as TabType | null
  const activeTab: TabType = tabParam && TABS.some(tab => tab.id === tabParam) ? tabParam : 'overview'
  const [showEditModal, setShowEditModal] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)

  // ?action=edit deep-link from Home cards opens the editor. BrandDashboard is
  // owner-only (no read-only public render), so no readOnly guard. Ref-guarded
  // so it fires once and a later searchParams change can't reopen it.
  const editDeepLinkRef = useRef(false)
  useEffect(() => {
    if (editDeepLinkRef.current) return
    if (searchParams.get('action') === 'edit') {
      editDeepLinkRef.current = true
      setShowEditModal(true)
    }
  }, [searchParams])

  // Products
  const { products, isLoading: productsLoading, createProduct, updateProduct, deleteProduct } = useBrandProducts(brand?.id)
  const [showAddProductModal, setShowAddProductModal] = useState(false)
  const [editingProduct, setEditingProduct] = useState<BrandProduct | null>(null)
  const [productToDelete, setProductToDelete] = useState<BrandProduct | null>(null)
  const [isDeletingProduct, setIsDeletingProduct] = useState(false)

  // Posts
  const { posts, isLoading: postsLoading, createPost, updatePost, deletePost: deletePostFn } = useBrandPosts(brand?.id)
  const [showAddPostModal, setShowAddPostModal] = useState(false)
  const [editingPost, setEditingPost] = useState<BrandPost | null>(null)
  const [postToDelete, setPostToDelete] = useState<BrandPost | null>(null)
  const [isDeletingPost, setIsDeletingPost] = useState(false)

  // Analytics
  const { analytics } = useBrandAnalytics(30)

  // Ambassadors
  const {
    ambassadors,
    total: ambassadorsTotal,
    isLoading: ambassadorsLoading,
    addAmbassador,
    removeAmbassador,
    loadMore: loadMoreAmbassadors,
    hasMore: hasMoreAmbassadors,
  } = useBrandAmbassadors(brand?.id)
  const [showAddAmbassadorModal, setShowAddAmbassadorModal] = useState(false)
  const [ambassadorToRemove, setAmbassadorToRemove] = useState<{ player_id: string; full_name: string | null; status: string } | null>(null)
  const [isRemovingAmbassador, setIsRemovingAmbassador] = useState(false)

  // Derived: split ambassadors by status
  const pendingAmbassadors = ambassadors.filter(a => a.status === 'pending')
  const acceptedAmbassadors = ambassadors.filter(a => a.status === 'accepted')

  // Followers
  interface FollowerItem {
    profile_id: string
    full_name: string | null
    avatar_url: string | null
    role: string
    followed_at: string
  }
  const [followers, setFollowers] = useState<FollowerItem[]>([])
  const [followersTotal, setFollowersTotal] = useState(0)
  const [followersLoading, setFollowersLoading] = useState(false)
  const [followersOffset, setFollowersOffset] = useState(0)
  const FOLLOWERS_PAGE = 20

  const fetchFollowers = useCallback(async (offset: number, append: boolean) => {
    if (!brand?.id) return
    setFollowersLoading(true)
    try {
       
      const { data, error } = await supabase.rpc('get_brand_followers', {
        p_brand_id: brand.id,
        p_limit: FOLLOWERS_PAGE,
        p_offset: offset,
      })
      if (error) throw error
      const result = data as unknown as { followers: FollowerItem[]; total: number }
      setFollowers(prev => append ? [...prev, ...result.followers] : result.followers)
      setFollowersTotal(result.total)
    } catch (err) {
      logger.error('[BrandDashboard] fetchFollowers error:', err)
    } finally {
      setFollowersLoading(false)
    }
  }, [brand?.id])

  // Fetch followers when tab is active
  useEffect(() => {
    if (activeTab === 'followers' && brand?.id) {
      setFollowersOffset(0)
      fetchFollowers(0, false)
    }
  }, [activeTab, brand?.id, fetchFollowers])

  const loadMoreFollowers = useCallback(() => {
    const nextOffset = followersOffset + FOLLOWERS_PAGE
    setFollowersOffset(nextOffset)
    fetchFollowers(nextOffset, true)
  }, [followersOffset, fetchFollowers])

  // Profile strength for brand
  const { percentage, buckets, loading: strengthLoading, refresh: refreshStrength } = useBrandProfileStrength({
    brand,
    productCount: products.length,
    ambassadorCount: acceptedAmbassadors.length,
  })

  // Freshness nudges — brand posts / products staleness
  const { nudge: freshnessNudge } = useProfileFreshness({
    role: 'brand',
    profileId: profile?.id ?? null,
    brandId: brand?.id ?? null,
  })
  // Search appearances (owner only) — last 7 days aggregate.
  const { summary: searchAppearances } = useSearchAppearances({
    profileId: profile?.id ?? null,
  })

  // Shared handler for NextStepCard — routes a bucket to the right deep-link.
  const handleStrengthBucketAction = (bucket: BrandStrengthBucket) => {
    if (bucket.actionId === 'edit-profile') {
      setShowEditModal(true)
    } else if (bucket.actionId === 'add-product') {
      handleTabChange('products')
      setEditingProduct(null)
      setShowAddProductModal(true)
    } else if (bucket.actionId === 'add-ambassador') {
      handleTabChange('ambassadors')
      setShowAddAmbassadorModal(true)
    }
  }


  // Handler for freshness nudges.
  const handleFreshnessAction = (nudge: FreshnessNudge) => {
    if (nudge.action.type === 'tab') {
      handleTabChange(nudge.action.tab as TabType)
    }
  }

  // Snapshot ref for action-triggered strength toasts: set to current percentage
  // BEFORE a user action that may change strength, then compared after refresh.
  const strengthSnapshotRef = useRef<number | null>(null)

  // Redirect if not a brand user
  useEffect(() => {
    if (!user) {
      navigate('/signup', { replace: true })
      return
    }
    if (profile && profile.role !== 'brand') {
      navigate('/dashboard/profile', { replace: true })
    }
  }, [user, profile, navigate])

  // Redirect to onboarding if no brand exists
  useEffect(() => {
    if (!brandLoading && !brand && profile?.role === 'brand') {
      navigate('/brands/onboarding', { replace: true })
    }
  }, [brand, brandLoading, profile?.role, navigate])

  // Refresh profile strength when switching to overview tab
  useEffect(() => {
    if (activeTab === 'overview') {
      void refreshStrength()
    }
  }, [activeTab, refreshStrength])

  // Show toast when profile strength improves after a user action.
  // Only fires when strengthSnapshotRef was set before a refresh (i.e. after
  // editing the brand, adding/removing a product). Passive navigation and
  // multi-phase initial loading never trigger the toast.
  useEffect(() => {
    if (strengthLoading) return
    if (strengthSnapshotRef.current === null) return

    const before = strengthSnapshotRef.current
    strengthSnapshotRef.current = null

    if (percentage > before) {
      const increase = percentage - before
      if (percentage >= 100) {
        addToast(t('dashboard.toasts.complete'), 'success')
      } else {
        addToast(t('dashboard.toasts.strength', { increase }), 'success')
      }
    }
  }, [percentage, strengthLoading, addToast, t])

  const handleTabChange = (tab: TabType) => {
    const next = new URLSearchParams(searchParams)
    if (isPhone) {
      for (const key of ['section', 'action', 'tab']) next.delete(key)
      if (tab === 'overview') { setSearchParams(next, { replace: true }); return }
      next.set('tab', tab)
      // A push, so Back (the bar, the swipe and Android's) returns to the profile.
      setSearchParams(next, { state: LEAF_FROM_PROFILE })
      return
    }
    next.set('tab', tab)
    setSearchParams(next, { replace: true })
  }

  const phoneTab = isPhone && activeTab !== 'overview' ? activeTab : null
  const leafNav = useLeafNavigation({ open: phoneTab !== null, toProfile: () => handleTabChange('overview') })

  const handleProductSubmit = async (data: CreateProductInput | UpdateProductInput, isEdit: boolean) => {
    if (isEdit && editingProduct) {
      const result = await updateProduct(editingProduct.id, data)
      if (result.success) {
        addToast(t('dashboard.toasts.productUpdated'), 'success')
        setEditingProduct(null)
        strengthSnapshotRef.current = percentage
        await refreshStrength()
      }
      return result
    }
    const result = await createProduct(data as CreateProductInput)
    if (result.success) {
      addToast(t('dashboard.toasts.productAdded'), 'success')
      strengthSnapshotRef.current = percentage
      await refreshStrength()
    }
    return result
  }

  const handleDeleteProduct = async () => {
    if (!productToDelete) return
    setIsDeletingProduct(true)
    try {
      const result = await deleteProduct(productToDelete.id)
      if (!result.success) throw new Error(result.error)
      addToast(t('dashboard.toasts.productDeleted'), 'success')
      setProductToDelete(null)
      strengthSnapshotRef.current = percentage
      await refreshStrength()
    } catch {
      addToast(t('dashboard.toasts.productDeleteFailed'), 'error')
    } finally {
      setIsDeletingProduct(false)
    }
  }

  const handlePostSubmit = async (data: CreatePostInput | UpdatePostInput, isEdit: boolean) => {
    if (isEdit && editingPost) {
      const result = await updatePost(editingPost.id, data)
      if (result.success) {
        addToast(t('dashboard.toasts.postUpdated'), 'success')
        setEditingPost(null)
      }
      return result
    }
    const result = await createPost(data as CreatePostInput)
    if (result.success) {
      addToast(t('dashboard.toasts.postPublished'), 'success')
    }
    return result
  }

  const handleDeletePost = async () => {
    if (!postToDelete) return
    setIsDeletingPost(true)
    try {
      const result = await deletePostFn(postToDelete.id)
      if (!result.success) throw new Error(result.error)
      addToast(t('dashboard.toasts.postDeleted'), 'success')
      setPostToDelete(null)
    } catch {
      addToast(t('dashboard.toasts.postDeleteFailed'), 'error')
    } finally {
      setIsDeletingPost(false)
    }
  }

  const handleAddAmbassador = async (playerId: string) => {
    const result = await addAmbassador(playerId)
    if (result.success) {
      addToast(t('dashboard.toasts.ambassadorSent'), 'success')
      strengthSnapshotRef.current = percentage
      await refreshStrength()
    }
    return result
  }

  const handleRemoveAmbassador = async () => {
    if (!ambassadorToRemove) return
    setIsRemovingAmbassador(true)
    try {
      const result = await removeAmbassador(ambassadorToRemove.player_id)
      if (!result.success) throw new Error(result.error)
      addToast(
        ambassadorToRemove.status === 'pending' ? t('dashboard.toasts.requestCancelled') : t('dashboard.toasts.ambassadorRemoved'),
        'success'
      )
      setAmbassadorToRemove(null)
      strengthSnapshotRef.current = percentage
      await refreshStrength()
    } catch {
      addToast(
        ambassadorToRemove.status === 'pending' ? t('dashboard.toasts.cancelFailed') : t('dashboard.toasts.removeFailed'),
        'error'
      )
    } finally {
      setIsRemovingAmbassador(false)
    }
  }

  const handleUpdateBrand = async (data: BrandFormData) => {
    setIsSubmitting(true)
    try {
      const result = await updateBrand({
        name: data.name,
        bio: data.bio || undefined,
        logo_url: data.logo_url || undefined,
        website_url: data.website_url || undefined,
        instagram_url: data.instagram_url || undefined,
        category: data.category,
        cover_url: data.cover_url,
        open_to_partners: data.open_to_partners,
        country_id: data.country_id ?? undefined,
      })

      if (!result.success) {
        throw new Error(result.error || t('dashboard.toasts.updateFailed'))
      }

      addToast(t('dashboard.toasts.updated'), 'success')
      setShowEditModal(false)
      strengthSnapshotRef.current = percentage
      await refetchBrand()
      await refreshStrength()
    } catch (err) {
      logger.error('[BrandDashboard] Error updating brand:', err)
      addToast(err instanceof Error ? err.message : t('dashboard.toasts.updateFailed'), 'error')
    } finally {
      setIsSubmitting(false)
    }
  }

  const getCategoryLabel = (category: string | null) => {
    if (!category) return null
    const known = ['equipment', 'apparel', 'accessories', 'nutrition', 'services', 'technology', 'other'] as const
    type Known = (typeof known)[number]
    return (known as readonly string[]).includes(category) ? tEnums(`brandCategory.${category as Known}`) : category
  }

  // Loading state
  if (brandLoading || !brand) {
    return (
      <div className="min-h-screen bg-gray-50">
        <Header mobileHidden />
        <main className="mx-auto max-w-7xl px-4 pt-under-header-lg pb-12 md:px-6">
          <div className="mb-6 rounded-2xl bg-white p-6 shadow-sm md:p-8">
            <div className="flex flex-col gap-6 md:flex-row md:items-center">
              <Skeleton variant="circular" width={96} height={96} className="flex-shrink-0" />
              <div className="flex-1 space-y-4">
                <Skeleton width="60%" height={40} />
                <div className="flex flex-wrap gap-4">
                  <Skeleton width={160} height={24} />
                  <Skeleton width={140} height={24} />
                </div>
                <Skeleton width={90} height={28} className="rounded-full" />
              </div>
            </div>
          </div>
          <div className="rounded-2xl bg-white shadow-sm">
            <div className="space-y-6 p-6 md:p-8">
              <Skeleton width="40%" height={28} />
              <Skeleton width="100%" height={120} />
            </div>
          </div>
        </main>
      </div>
    )
  }

  // One content for both widths: under the tabs on desktop, a screen of its own on the phone.
  const tabContent = (
          <>
            {/* Overview is Profile v2 (BrandProfileV2) on every screen size. */}

            {/* Products Tab */}
            {activeTab === 'products' && (
              <div className="space-y-6 animate-fade-in">
                {!isPhone && (
                <div className="flex items-center justify-between">
                  <h2 className="text-2xl font-bold text-gray-900">{t('dashboard.products.title')}</h2>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => { setEditingProduct(null); setShowAddProductModal(true) }}
                    className="gap-2"
                  >
                    <Plus className="w-4 h-4" />
                    {t('dashboard.products.add')}
                  </Button>
                </div>
                )}

                {productsLoading ? (
                  <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                    {[1, 2, 3].map(i => (
                      <div key={i} className="rounded-xl border border-gray-200 overflow-hidden">
                        <Skeleton width="100%" height={200} />
                        <div className="p-4 space-y-2">
                          <Skeleton width="60%" height={20} />
                          <Skeleton width="100%" height={16} />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : products.length === 0 ? (
                  <div className="bg-gray-50 border border-gray-200 rounded-lg p-8 text-center">
                    <Package className="w-12 h-12 text-gray-500 mx-auto mb-4" />
                    <h3 className="text-lg font-semibold text-gray-900 mb-2">{t('dashboard.products.emptyTitle')}</h3>
                    <p className="text-gray-600 max-w-md mx-auto mb-4">
                      {t('dashboard.products.emptyBody')}
                    </p>
                    <EmptyAction phone={isPhone} onClick={() => { setEditingProduct(null); setShowAddProductModal(true) }} label={t('dashboard.products.addFirst')} />
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                    {products.map(product => (
                      <ProductCard
                        key={product.id}
                        product={product}
                        brandWebsiteUrl={brand.website_url}
                        isOwner
                        onEdit={(p) => { setEditingProduct(p); setShowAddProductModal(true) }}
                        onDelete={(p) => setProductToDelete(p)}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Posts Tab */}
            {activeTab === 'posts' && (
              <div className="space-y-6 animate-fade-in">
                {isPhone && <h3 className="text-lg font-semibold text-gray-900">{t('dashboard.posts.updates')}</h3>}
                {!isPhone && (
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-2xl font-bold text-gray-900">{t('dashboard.posts.title')}</h2>
                    <p className="text-sm text-gray-500 mt-0.5">{t('dashboard.posts.subtitle')}</p>
                  </div>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => { setEditingPost(null); setShowAddPostModal(true) }}
                    className="gap-2"
                  >
                    <Plus className="w-4 h-4" />
                    {t('dashboard.posts.new')}
                  </Button>
                </div>
                )}

                {postsLoading ? (
                  <div className="space-y-4">
                    {[1, 2].map(i => (
                      <div key={i} className="rounded-xl border border-gray-200 p-4 space-y-3">
                        <Skeleton width="60%" height={18} />
                        <Skeleton width="100%" height={14} />
                        <Skeleton width="80%" height={14} />
                      </div>
                    ))}
                  </div>
                ) : posts.length === 0 ? (
                  <div className="bg-gray-50 border border-gray-200 rounded-lg p-8 text-center">
                    <FileText className="w-12 h-12 text-gray-500 mx-auto mb-4" />
                    <h3 className="text-lg font-semibold text-gray-900 mb-2">{t('dashboard.posts.emptyTitle')}</h3>
                    <p className="text-gray-600 max-w-md mx-auto mb-4">
                      {t('dashboard.posts.emptyBody')}
                    </p>
                    <EmptyAction phone={isPhone} onClick={() => { setEditingPost(null); setShowAddPostModal(true) }} label={t('dashboard.posts.createFirst')} />
                  </div>
                ) : (
                  <div className="space-y-4">
                    {posts.map(post => (
                      <BrandPostCard
                        key={post.id}
                        post={post}
                        brandName={brand.name}
                        brandSlug={brand.slug}
                        brandLogoUrl={brand.logo_url}
                        brandIsVerified={brand.is_verified}
                        isOwner
                        onEdit={(p) => { setEditingPost(p); setShowAddPostModal(true) }}
                        onDelete={(p) => setPostToDelete(p)}
                      />
                    ))}
                  </div>
                )}

                {/* Home Feed Posts */}
                {profile?.id && (
                  <div className="mt-8 pt-8 border-t border-gray-200">
                    <h3 className="text-lg font-semibold text-gray-900 mb-4">{t('dashboard.posts.homeFeed')}</h3>
                    <ProfilePostsTab profileId={profile.id} emptyVariant="secondary" />
                  </div>
                )}
              </div>
            )}

            {/* Ambassadors Tab */}
            {activeTab === 'ambassadors' && (
              <div className="space-y-6 animate-fade-in">
                {!isPhone && (
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-2xl font-bold text-gray-900">{t('dashboard.ambassadors.title')}</h2>
                    {ambassadorsTotal > 0 && (
                      <span className="text-sm text-gray-500 sm:hidden">{t('dashboard.total', { n: brandCount(ambassadorsTotal) })}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    {ambassadorsTotal > 0 && (
                      <span className="text-sm text-gray-500 hidden sm:inline">{t('dashboard.total', { n: brandCount(ambassadorsTotal) })}</span>
                    )}
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => setShowAddAmbassadorModal(true)}
                      className="gap-2 w-full sm:w-auto"
                    >
                      <Plus className="w-4 h-4" />
                      {t('dashboard.ambassadors.invite')}
                    </Button>
                  </div>
                </div>
                )}

                {ambassadorsLoading && ambassadors.length === 0 ? (
                  <div className="space-y-3">
                    {[1, 2, 3].map(i => (
                      <div key={i} className="bg-white rounded-xl border border-gray-200 p-4 flex items-center gap-3">
                        <Skeleton width={40} height={40} className="rounded-full" />
                        <div className="flex-1 space-y-2">
                          <Skeleton width="40%" height={16} />
                          <Skeleton width="25%" height={12} />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : ambassadors.length === 0 ? (
                  <div className="bg-gray-50 border border-gray-200 rounded-lg p-8 text-center">
                    <Award className="w-12 h-12 text-gray-500 mx-auto mb-4" />
                    <h3 className="text-lg font-semibold text-gray-900 mb-2">{t('dashboard.ambassadors.emptyTitle')}</h3>
                    <p className="text-gray-600 max-w-md mx-auto mb-4">
                      {t('dashboard.ambassadors.emptyBody')}
                    </p>
                    <EmptyAction phone={isPhone} onClick={() => setShowAddAmbassadorModal(true)} label={t('dashboard.ambassadors.inviteFirst')} />
                  </div>
                ) : (
                  <>
                    {/* Pending Requests */}
                    {pendingAmbassadors.length > 0 && (
                      <div>
                        <h3 className="text-sm font-semibold text-gray-500 uppercase tracking-wide mb-3">
                          {t('dashboard.ambassadors.pendingHeading', { n: brandCount(pendingAmbassadors.length) })}
                        </h3>
                        <div className="space-y-3">
                          {pendingAmbassadors.map(ambassador => (
                            <div
                              key={ambassador.player_id}
                              className="flex items-center gap-3 bg-surface-grouped rounded-xl border border-line p-4"
                            >
                              <Link
                                to={`/players/id/${ambassador.player_id}`}
                                className="flex items-center gap-3 flex-1 min-w-0"
                              >
                                <Avatar
                                  src={ambassador.avatar_url}
                                  initials={ambassador.full_name?.slice(0, 2) || '?'}
                                  size="sm"
                                  role="player"
                                />
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-2">
                                    <p className="text-sm font-semibold text-gray-900 truncate">
                                      {ambassador.full_name || t('dashboard.unknown')}
                                    </p>
                                    <span className="inline-flex shrink-0 items-center px-2 py-0.5 rounded-full text-xs font-medium bg-white text-ink-2">
                                      {t('dashboard.ambassadors.pending')}
                                    </span>
                                  </div>
                                  <p className="text-xs text-gray-500 truncate">
                                    {[ambassador.position, ambassador.current_club]
                                      .filter(Boolean)
                                      .join(', ') || tEnums('role.player')}
                                  </p>
                                </div>
                              </Link>
                              <button
                                type="button"
                                onClick={() => setAmbassadorToRemove({
                                  player_id: ambassador.player_id,
                                  full_name: ambassador.full_name,
                                  status: ambassador.status,
                                })}
                                className="shrink-0 p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                                aria-label={t('dashboard.ambassadors.cancelAria')}
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Active Ambassadors */}
                    {acceptedAmbassadors.length > 0 && (
                      <div>
                        {pendingAmbassadors.length > 0 && (
                          <h3 className="text-sm font-semibold text-gray-500 uppercase tracking-wide mb-3">
                            {t('dashboard.ambassadors.activeHeading', { n: brandCount(acceptedAmbassadors.length) })}
                          </h3>
                        )}
                        <div className="space-y-3">
                          {acceptedAmbassadors.map(ambassador => (
                            <div
                              key={ambassador.player_id}
                              className="flex items-center gap-3 bg-white rounded-xl border border-gray-200 p-4 hover:border-gray-300 transition-colors"
                            >
                              <Link
                                to={`/players/id/${ambassador.player_id}`}
                                className="flex items-center gap-3 flex-1 min-w-0"
                              >
                                <Avatar
                                  src={ambassador.avatar_url}
                                  initials={ambassador.full_name?.slice(0, 2) || '?'}
                                  size="sm"
                                  role="player"
                                />
                                <div className="flex-1 min-w-0">
                                  <p className="text-sm font-semibold text-gray-900 truncate">
                                    {ambassador.full_name || t('dashboard.unknown')}
                                  </p>
                                  <p className="text-xs text-gray-500 truncate">
                                    {[ambassador.position, ambassador.current_club]
                                      .filter(Boolean)
                                      .join(', ') || tEnums('role.player')}
                                  </p>
                                </div>
                                <span className="hidden sm:inline-flex"><RoleBadge role="player" /></span>
                              </Link>
                              <button
                                type="button"
                                onClick={() => setAmbassadorToRemove({
                                  player_id: ambassador.player_id,
                                  full_name: ambassador.full_name,
                                  status: ambassador.status,
                                })}
                                className="shrink-0 p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                                aria-label={t('dashboard.ambassadors.removeAria')}
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Load more */}
                    {hasMoreAmbassadors && (
                      <div className="flex justify-center pt-2">
                        <button
                          type="button"
                          onClick={loadMoreAmbassadors}
                          disabled={ambassadorsLoading}
                          className="max-lg:min-h-[44px] px-6 py-2 text-sm font-medium text-hockia-primary bg-white border border-gray-200 rounded-full hover:bg-gray-50 transition-colors disabled:opacity-50"
                        >
                          {ambassadorsLoading ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            t('dashboard.loadMore')
                          )}
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* Followers Tab */}
            {activeTab === 'followers' && (
              <div className="space-y-6 animate-fade-in">
                {!isPhone && (
                <div className="flex items-center justify-between">
                  <h2 className="text-2xl font-bold text-gray-900">{t('dashboard.followers.title')}</h2>
                  {followersTotal > 0 && (
                    <span className="text-sm text-gray-500">{t('dashboard.total', { n: brandCount(followersTotal) })}</span>
                  )}
                </div>
                )}
                {isPhone && followersTotal > 0 && <p className="text-secondary text-ink-2">{t('dashboard.total', { n: brandCount(followersTotal) })}</p>}

                {followersLoading && followers.length === 0 ? (
                  <div className="space-y-3">
                    {[1, 2, 3].map(i => (
                      <div key={i} className="bg-white rounded-xl border border-gray-200 p-4 flex items-center gap-3">
                        <Skeleton width={40} height={40} className="rounded-full" />
                        <div className="flex-1 space-y-2">
                          <Skeleton width="40%" height={16} />
                          <Skeleton width="25%" height={12} />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : followers.length === 0 ? (
                  <div className="bg-gray-50 border border-gray-200 rounded-lg p-8 text-center">
                    <Users className="w-12 h-12 text-gray-500 mx-auto mb-4" />
                    <h3 className="text-lg font-semibold text-gray-900 mb-2">{t('dashboard.followers.emptyTitle')}</h3>
                    <p className="text-gray-600 max-w-md mx-auto">
                      {t('dashboard.followers.emptyBody')}
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="space-y-3">
                      {followers.map(follower => (
                        <Link
                          key={follower.profile_id}
                          to={
                            follower.role === 'club'
                              ? `/clubs/id/${follower.profile_id}`
                              : follower.role === 'coach'
                                ? `/coaches/id/${follower.profile_id}`
                                : follower.role === 'umpire'
                                  ? `/umpires/id/${follower.profile_id}`
                                  : `/players/id/${follower.profile_id}`
                          }
                          className="flex items-center gap-3 bg-white rounded-xl border border-gray-200 p-4 hover:border-gray-300 transition-colors"
                        >
                          <Avatar
                            src={follower.avatar_url}
                            initials={getInitials(follower.full_name)}
                            role={follower.role}
                            size="sm"
                          />
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-semibold text-gray-900 truncate">
                              {follower.full_name || t('dashboard.unknown')}
                            </p>
                            <p className="text-xs text-gray-500">
                              {t('dashboard.followers.followed', { ago: getTimeAgo(follower.followed_at, true) })}
                            </p>
                          </div>
                          <RoleBadge role={follower.role} />
                        </Link>
                      ))}
                    </div>

                    {/* Load more */}
                    {followers.length < followersTotal && (
                      <div className="flex justify-center pt-2">
                        <button
                          type="button"
                          onClick={loadMoreFollowers}
                          disabled={followersLoading}
                          className="max-lg:min-h-[44px] px-6 py-2 text-sm font-medium text-hockia-primary bg-white border border-gray-200 rounded-full hover:bg-gray-50 transition-colors disabled:opacity-50"
                        >
                          {followersLoading ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            t('dashboard.loadMore')
                          )}
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </>
  )
  // An empty list carries its own button; the bar's would be a second way in.
  const leafAction = phoneTab === 'products' && products.length > 0
    ? { label: t('dashboard.leaf.add'), run: () => { setEditingProduct(null); setShowAddProductModal(true) } }
    : phoneTab === 'posts' && posts.length > 0
      ? { label: t('dashboard.leaf.add'), run: () => { setEditingPost(null); setShowAddPostModal(true) } }
      : phoneTab === 'ambassadors' && pendingAmbassadors.length + acceptedAmbassadors.length > 0
        ? { label: t('dashboard.leaf.invite'), run: () => setShowAddAmbassadorModal(true) }
        : null
  const stackTop: StackScreen | null = phoneTab ? {
    key: phoneTab,
    depth: 1,
    ...leafNav,
    node: (
      <ProfileLeaf
        title={t(`dashboard.tabs.${phoneTab}`)}
        onBack={leafNav.back}
        testId={`brand-${phoneTab}-leaf`}
        trailing={leafAction ? <LeafBarAction label={leafAction.label} onClick={leafAction.run} testId={`brand-${phoneTab}-add`} /> : undefined}
      >
        {tabContent}
      </ProfileLeaf>
    ),
  } : null

  return (
    <div className={`min-h-screen ${isPhone || activeTab === 'overview' ? 'bg-white lg:bg-surface-subtle' : 'bg-gray-50'}`}>
      <Header mobileHidden />

      <PushStack
        enabled={isPhone}
        top={stackTop}
        base={(
      <main data-testid="brand-dashboard" className="max-w-7xl mx-auto px-4 md:px-6 pt-[calc(env(safe-area-inset-top)+0.75rem)] lg:pt-under-header-lg pb-12">
        {isPhone || activeTab === 'overview' ? (
          // Profile v2 — brand own, phone (Figma PR13).
          <div className="-mx-4 -mt-[calc(env(safe-area-inset-top)+0.75rem)] md:-mx-6 lg:mt-0">
            <BrandProfileV2
              brand={brand}
              owner
              products={products}
              posts={posts}
              ambassadors={acceptedAmbassadors.map((a) => ({ player_id: a.player_id, full_name: a.full_name, avatar_url: a.avatar_url, position: a.position, role: a.role }))}
              ambassadorTotal={acceptedAmbassadors.length}
              followerCount={analytics?.follower_count ?? 0}
              pendingInvites={pendingAmbassadors.map((a) => ({ full_name: a.full_name, avatar_url: a.avatar_url }))}
              onEdit={() => setShowEditModal(true)}
              onViewPublic={() => navigate(`/brands/${brand.slug}`)}
              onInvite={() => setShowAddAmbassadorModal(true)}
              onViewInvites={() => handleTabChange('ambassadors')}
              onAddProduct={() => setShowAddProductModal(true)}
              onEditProduct={(p) => { setEditingProduct(p); setShowAddProductModal(true) }}
              onPostUpdate={() => setShowAddPostModal(true)}
              onTogglePartners={async (next) => {
                const res = await updateBrand({ open_to_partners: next })
                if (!res.success) addToast(res.error ?? t('dashboard.toasts.couldNotSave'), 'error')
              }}
              onOpenTab={(tab) => handleTabChange(tab)}
            />
          </div>
        ) : (
        <>
        <ProfileTopBar />
        {/* Profile Card */}
        <div className="bg-white rounded-2xl p-6 md:p-8 shadow-sm mb-6 animate-fade-in overflow-visible">
          <div className="flex flex-col md:flex-row items-start md:items-center gap-6">
            <Avatar
              src={brand.logo_url}
              initials={getInitials(brand.name)}
              size="xl"
              className="flex-shrink-0"
              alt={brand.name ?? undefined}
              enablePreview
              previewTitle={brand.name ?? undefined}
              role="brand"
            />

            <div className="flex-1">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-3">
                <h1 className="text-3xl md:text-4xl font-bold text-gray-900 flex items-center gap-2">
                  <span>{brand.name}</span>
                  <VerifiedBadge verified={brand.is_verified} />
                </h1>
                <div className="flex items-center gap-2">
                  {brand.slug && (
                    <ShareProfileButton
                      profile={{ role: 'brand', username: brand.slug, id: brand.profile_id }}
                    />
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => navigate(`/brands/${brand.slug}`)}
                    className="gap-1.5 whitespace-nowrap text-xs sm:text-sm px-2.5 sm:px-4"
                  >
                    <Eye className="w-4 h-4 flex-shrink-0" />
                    <span className="hidden xs:inline">{t('dashboard.header.publicView')}</span>
                    <span className="xs:hidden">{t('dashboard.header.view')}</span>
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => setShowEditModal(true)}
                    className="gap-1.5 whitespace-nowrap text-xs sm:text-sm px-2.5 sm:px-4"
                  >
                    <Edit className="w-4 h-4 flex-shrink-0" />
                    <span className="hidden xs:inline">{t('dashboard.header.editBrand')}</span>
                    <span className="xs:hidden">{t('dashboard.header.edit')}</span>
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-gray-600 mb-4">
                {brand.category && (
                  <div className="flex items-center gap-2">
                    <Store className="w-5 h-5" />
                    <span>{getCategoryLabel(brand.category)}</span>
                  </div>
                )}
                {brand.website_url && (
                  <a
                    href={brand.website_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-2 hover:text-indigo-600 transition-colors"
                  >
                    <Globe className="w-5 h-5" />
                    <span className="truncate max-w-[200px]">
                      {brand.website_url.replace(/^https?:\/\//, '').replace(/\/$/, '')}
                    </span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                {brand.instagram_url && (
                  <a
                    href={brand.instagram_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-2 hover:text-indigo-600 transition-colors"
                  >
                    <Instagram className="w-5 h-5" />
                    <span>Instagram</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-3">
                <RoleBadge role="brand" />
              </div>

              {/* Availability — one-tap "Open to partners" toggle (drives the
                  Community card chip + partner-facing search). Owner-only page. */}
              <div className="mt-4">
                <AvailabilityToggleStrip role="brand" />
              </div>
            </div>
          </div>
        </div>

        {/* Owner-side hierarchy on BrandDashboard:
              1. Pulse — "Since you last visited"
              2. NextStepCard — single gamified primary action
              3. ProfileSnapshot — chips of present signals (brand fields
                                    threaded from the brands table)
              4. FreshnessCard
              5. SearchAppearancesCard
            Public-side brand snapshot lives in BrandProfilePage. */}
        <WelcomeValueCard />
        <div className="mt-3" />
        <PulseSection />
        <NextStepCard
          percentage={percentage}
          buckets={buckets}
          loading={strengthLoading}
          onBucketAction={handleStrengthBucketAction}
        />
        {/* Owner-mode ProfileSnapshot removed 2026-05-08 — duplicate of
            NextStepCard's progress story. */}
        <div className="mt-3">
          <FreshnessCard nudge={freshnessNudge} onAction={handleFreshnessAction} />
        </div>
        {searchAppearances && searchAppearances.total > 0 && (
          <div className="mt-3">
            <SearchAppearancesCard
              days={searchAppearances.days}
              total={searchAppearances.total}
              windowDays={7}
            />
          </div>
        )}

        <div className="bg-white rounded-2xl shadow-sm animate-slide-in-up">
          <div className="sticky top-[68px] z-40 border-b border-gray-200 bg-white/90 backdrop-blur">
            <ScrollableTabs
              tabs={TABS.map((tab) => ({ id: tab.id, label: t(`dashboard.tabs.${tab.id}`) }))}
              activeTab={activeTab}
              onTabChange={handleTabChange}
              className="gap-8 px-6"
              activeClassName="border-hockia-secondary text-hockia-secondary"
              inactiveClassName="border-transparent text-gray-600 hover:text-gray-900 hover:border-gray-300"
            />
          </div>

          <div className="p-6 md:p-8">{tabContent}
          </div>
        </div>
        </>
        )}
      </main>
        )}
      />

      {/* Edit Brand Modal */}
      {/* Phone: the Edit profile screen (Figma PR22); desktop keeps the form dialog. */}
      {showEditModal && isPhone && brand && (
        <BrandEditScreen
          brand={brand}
          onClose={() => setShowEditModal(false)}
          onPreview={() => { setShowEditModal(false); navigate(`/brands/${brand.slug}`) }}
          // updateBrand already refetches the brand.
          onSave={(patch) => updateBrand(patch)}
        />
      )}
      {showEditModal && !isPhone && (
        <div className="fixed inset-0 z-50 overflow-y-auto">
          <div className="flex min-h-full items-center justify-center p-4">
            <div className="fixed inset-0 bg-black/50" onClick={() => setShowEditModal(false)} />
            <div className="relative bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
              <div className="sticky top-0 bg-white border-b border-gray-200 px-6 py-4 flex items-center justify-between">
                <h2 className="text-xl font-semibold text-gray-900">{t('dashboard.editModal.title')}</h2>
                <button
                  type="button"
                  onClick={() => setShowEditModal(false)}
                  className="text-gray-400 hover:text-gray-600"
                  aria-label={t('dashboard.editModal.close')}
                >
                  <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
              <div className="p-6">
                <BrandForm
                  brand={brand}
                  onSubmit={handleUpdateBrand}
                  isSubmitting={isSubmitting}
                  submitLabel={t('dashboard.editModal.save')}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add/Edit Product Modal */}
      {brand && (
        <AddProductModal
          isOpen={showAddProductModal}
          onClose={() => { setShowAddProductModal(false); setEditingProduct(null) }}
          onSubmit={handleProductSubmit}
          brandId={brand.id}
          editingProduct={editingProduct}
        />
      )}

      {/* Delete Product Confirmation */}
      {productToDelete && (
        <ConfirmActionModal
          isOpen={Boolean(productToDelete)}
          title={t('dashboard.confirm.deleteProductTitle')}
          description={t('dashboard.confirm.deleteProductBody', { name: productToDelete.name })}
          confirmLabel={t('dashboard.confirm.delete')}
          confirmTone="danger"
          onConfirm={handleDeleteProduct}
          onClose={() => setProductToDelete(null)}
          confirmLoading={isDeletingProduct}
        />
      )}

      {/* Add/Edit Post Modal */}
      {brand && (
        <AddPostModal
          isOpen={showAddPostModal}
          onClose={() => { setShowAddPostModal(false); setEditingPost(null) }}
          onSubmit={handlePostSubmit}
          brandId={brand.id}
          editingPost={editingPost}
        />
      )}

      {/* Delete Post Confirmation */}
      {postToDelete && (
        <ConfirmActionModal
          isOpen={Boolean(postToDelete)}
          title={t('dashboard.confirm.deletePostTitle')}
          description={t('dashboard.confirm.deletePostBody')}
          confirmLabel={t('dashboard.confirm.delete')}
          confirmTone="danger"
          onConfirm={handleDeletePost}
          onClose={() => setPostToDelete(null)}
          confirmLoading={isDeletingPost}
        />
      )}

      {/* Add Ambassador Modal */}
      {brand && (
        <AddAmbassadorModal
          isOpen={showAddAmbassadorModal}
          onClose={() => setShowAddAmbassadorModal(false)}
          onAdd={handleAddAmbassador}
          existingPlayerIds={ambassadors.map(a => a.player_id)}
        />
      )}

      {/* Remove Ambassador / Cancel Request Confirmation */}
      {ambassadorToRemove && (
        <ConfirmActionModal
          isOpen={Boolean(ambassadorToRemove)}
          title={ambassadorToRemove.status === 'pending' ? t('dashboard.confirm.cancelRequestTitle') : t('dashboard.confirm.removeTitle')}
          description={
            ambassadorToRemove.status === 'pending'
              ? (ambassadorToRemove.full_name ? t('dashboard.confirm.cancelRequestBody', { name: ambassadorToRemove.full_name }) : t('dashboard.confirm.cancelRequestBodyNoName'))
              : (ambassadorToRemove.full_name ? t('dashboard.confirm.removeBody', { name: ambassadorToRemove.full_name }) : t('dashboard.confirm.removeBodyNoName'))
          }
          confirmLabel={ambassadorToRemove.status === 'pending' ? t('dashboard.confirm.cancelRequestTitle') : t('dashboard.confirm.remove')}
          confirmTone="danger"
          onConfirm={handleRemoveAmbassador}
          onClose={() => setAmbassadorToRemove(null)}
          confirmLoading={isRemovingAmbassador}
        />
      )}
    </div>
  )
}
