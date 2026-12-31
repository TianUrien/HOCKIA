import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { BrandsOnHockia } from '@/components/camps/BrandsOnHockia'
import { CampPostCard } from '@/components/camps/CampPostCard'
import { WhyShownSheet } from '@/components/camps/WhyShownSheet'
import { FeedBand } from '@/components/home/v1/primitives'
import { HockiaAiButton } from '@/components/hockiaAi/HockiaAiButton'
import { useHockiaAiSheet } from '@/components/hockiaAi/hockiaAiSheetStore'
import { CompactBar } from '@/components/nav/CompactBar'
import { HeaderBell } from '@/components/nav/HeaderBell'
import { DrawerAvatarButton } from '@/components/nav/NavDrawer'
import Header from '@/components/Header'
import { PullToRefresh } from '@/components/PullToRefresh'
import { Button } from '@/components/ui/Button'
import { Chip } from '@/components/ui/Chip'
import { LargeTitleBar } from '@/components/ui/LargeTitleBar'
import { useMyBrandOffers } from '@/hooks/useBrandOffers'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useHideOnScroll } from '@/hooks/useHideOnScroll'
import { useMyBrand } from '@/hooks/useMyBrand'
import { usePageState } from '@/hooks/usePageState'
import { usePassedTop } from '@/hooks/usePassedTop'
import { useScrollRestore } from '@/hooks/useScrollRestore'
import { useAuthStore } from '@/lib/auth'
import { campsChips, chipOf, fetchCampsAndBrands, fetchMyCampaignKinds, type CampPost, type CampsChip } from '@/lib/campsAndBrands'
import { logger } from '@/lib/logger'
import { dismissOffer, trackOffer, undoDismissOffer } from '@/lib/memberOffers'
import { OWN_PROFILE_EDIT_PATH } from '@/lib/profileNavigation'
import { useToastStore } from '@/lib/toast'
import { trackDbEvent } from '@/lib/trackDbEvent'
import { useBrandsT } from '@/i18n/ns/brands'

/**
 * Camps & brands (founder approved 2026-12-28), phones: what brands and camp
 * organisers chose to show to people who live here and play this role, then
 * the brands on Hockia. A brand sees its own campaigns as members do, never
 * another brand's. Nobody pays to be higher.
 */
export default function CampsPage() {
  const t = useBrandsT()
  useDocumentTitle(t('camps.title'))
  const location = useLocation()
  const { user, profile } = useAuthStore()
  const isBrand = profile?.role === 'brand'
  const showAi = useHockiaAiSheet((s) => s.show)
  const [chip, setChip] = usePageState<CampsChip>('camps-chip', 'all')
  // One read per visit: coming back from a camp finds the same list in the same order.
  const { data, isError, isPending, refetch } = useQuery({
    queryKey: ['camps-and-brands', user?.id ?? 'anon', location.key],
    queryFn: fetchCampsAndBrands,
    enabled: Boolean(user) && !isBrand,
    staleTime: Infinity,
    retry: 1,
  })
  const [refreshes, setRefreshes] = useState(0)
  const loading = !isBrand && isPending
  useScrollRestore(!loading)

  const topRef = useRef<HTMLDivElement>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const passed = usePassedTop(topRef, barRef, true)
  const { hidden } = useHideOnScroll(true)

  const chips = useMemo(() => campsChips(data ?? []), [data])
  const active = chips.includes(chip) ? chip : 'all'
  const posts = (data ?? []).filter((p) => active === 'all' || chipOf(p.kind) === active)

  const viewed = useRef(false)
  useEffect(() => {
    if (viewed.current || loading) return
    viewed.current = true
    trackDbEvent('camps_page_view', undefined, undefined, { posts: data?.length ?? null })
  }, [loading, data])

  const bar = (compact: boolean) => (
    <>
      <HeaderBell compact={compact} />
      <HockiaAiButton onClick={() => showAi('header')} testId={compact ? 'camps-hockia-ai-compact' : 'camps-hockia-ai'} className={compact ? undefined : 'mr-[4px]'} />
    </>
  )
  return (
    <div className="min-h-screen bg-white" data-testid="camps-page">
      <Header mobileHidden />
      <CompactBar ref={barRef} shown={passed} hidden={hidden} testId="camps-compact-header">
        <p className="flex-1 px-24 text-center text-[17px] font-semibold text-ink-1"><span className="block truncate">{t('camps.title')}</span></p>
        <div className="absolute right-2.5 top-1 flex items-center">{bar(true)}</div>
      </CompactBar>
      <PullToRefresh onRefresh={async () => { if (!isBrand) await refetch(); setRefreshes((n) => n + 1) }}>
        <main className="mx-auto max-w-2xl pb-24 pt-[calc(env(safe-area-inset-top)+0.5rem)]">
          <div ref={topRef}>
            <LargeTitleBar title={t('camps.title')} leading={<DrawerAvatarButton />} trailing={bar(false)} className="pb-2" />
          </div>
          {chips.length > 0 ? (
            <div className="flex gap-2 overflow-x-auto px-5 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="group" aria-label={t('camps.show')}>
              {chips.map((c) => (
                <Chip key={c} label={t(`camps.chip.${c}`)} selected={active === c} onClick={() => { setChip(c); trackDbEvent('camps_chip', undefined, undefined, { chip: c }) }} data-testid={`camps-chip-${c}`} />
              ))}
            </div>
          ) : null}
          {isBrand ? <OwnCampaigns /> : (
            <>
              {profile && profile.base_country_id == null ? <Row to={OWN_PROFILE_EDIT_PATH} label={t('camps.addCountry')} testId="camps-add-country" /> : null}
              <FeedBand />
              {loading ? <LoadingPosts /> : isError && !data ? (
                <LoadFailed onRetry={() => void refetch()} />
              ) : (data ?? []).length === 0 ? (
                <p className="px-8 py-8 text-center text-body text-ink-2" data-testid="camps-empty">{t('camps.empty')}</p>
              ) : <Posts posts={posts} visitId={`camps:${location.key}`} />}
            </>
          )}
          {active === 'all' || active === 'brands' ? <><FeedBand /><BrandsOnHockia key={refreshes} /></> : null}
          {(data ?? []).length > 0 ? <><FeedBand /><p className="px-8 py-7 text-center text-secondary text-ink-2">{t('camps.end')}</p></> : null}
        </main>
      </PullToRefresh>
    </div>
  )
}

function Posts({ posts, visitId }: { posts: CampPost[]; visitId: string }) {
  const t = useBrandsT()
  const addToast = useToastStore((s) => s.addToast)
  // Taken away on this visit: the post tapped leaves "Undo" in its place; hiding a brand takes its others too.
  const [gone, setGone] = usePageState<Record<string, string | null>>('camps-gone', {})
  const [why, setWhy] = useState<CampPost | null>(null)
  const hiddenBrands = Object.values(gone)

  const putBack = (id: string) => setGone((g) => Object.fromEntries(Object.entries(g).filter(([k]) => k !== id)))
  const hide = async (p: CampPost, wholeBrand: boolean) => {
    setGone((g) => ({ ...g, [p.id]: wholeBrand ? p.brand_id : null }))
    trackOffer('brand_offer_dismiss', p.id, 'camps_page', wholeBrand ? { reason: 'hide_brand' } : undefined)
    try {
      await dismissOffer(p.id, wholeBrand ? 'hide_brand' : null)
    } catch (err) {
      logger.error('[CampsPage] hide failed', err)
      putBack(p.id)
      addToast(t('memberOfferCard.hideFailed'), 'error')
    }
  }
  const undo = async (p: CampPost) => {
    const was = gone[p.id] ?? null
    putBack(p.id)
    try {
      await undoDismissOffer(p.id)
    } catch (err) {
      logger.error('[CampsPage] undo failed', err)
      setGone((g) => ({ ...g, [p.id]: was }))
      addToast(t('camps.undoFailed'), 'error')
    }
  }
  const shown = posts.filter((p) => p.id in gone || !hiddenBrands.includes(p.brand_id))
  return (
    <>
      {shown.map((p, i) => (
        <div key={p.id}>
          {i > 0 ? <FeedBand /> : null}
          {p.id in gone ? (
            <div className="flex items-center justify-between gap-3 px-5 py-3" role="status" data-testid="camp-post-gone">
              <p className="text-row text-ink-2">{gone[p.id] ? t('offerDetail.brandHidden', { brand: p.brand_name }) : t('memberOfferCard.dismissed')}</p>
              <button type="button" onClick={() => void undo(p)} className="flex h-11 shrink-0 items-center text-row font-semibold text-brand-text" data-testid="camp-post-undo">{t('memberOfferCard.undo')}</button>
            </div>
          ) : <CampPostCard post={p} visitId={visitId} onHide={(brand) => void hide(p, brand)} onWhy={() => setWhy(p)} />}
        </div>
      ))}
      <WhyShownSheet offer={why} onClose={() => setWhy(null)} onHideBrand={() => { if (why) void hide(why, true) }} />
    </>
  )
}

/** A brand's own view: its live campaigns as members see them, or the way to publish the first. */
function OwnCampaigns() {
  const t = useBrandsT()
  const navigate = useNavigate()
  const { brand, error: brandError, refetch: readBrand } = useMyBrand()
  const { offers, isPending, isError, refetch } = useMyBrandOffers(Boolean(brand))
  const { data: kinds } = useQuery({ queryKey: ['my-campaign-kinds'], queryFn: fetchMyCampaignKinds, enabled: Boolean(brand), staleTime: 60_000, retry: 1 })
  const live: CampPost[] = brand ? offers.filter((o) => o.status === 'live').map((o) => ({
    id: o.id, brand_id: brand.id, title: o.title ?? '', body: o.body ?? '', image_url: o.image_url, link_url: o.link_url ?? '',
    country_ids: o.country_ids, area: o.area, roles: o.roles, ends_at: o.ends_at, everywhere: o.everywhere, regions: o.regions, perk: o.perk,
    brand_name: brand.name, brand_slug: brand.slug, brand_logo_url: brand.logo_url, brand_category: brand.category, brand_country_id: brand.country_id ?? null,
    brand_profile_id: brand.profile_id, brand_open_to_partners: Boolean(brand.open_to_partners), member_country_id: null,
    kind: kinds ? kinds.get(o.id) ?? null : undefined, objective: o.objective ?? 'offer', live_at: o.live_at,
  })) : []
  return (
    <>
      <Row to="/dashboard/offers" label={t('camps.yourCampaigns')} testId="camps-your-campaigns" />
      <FeedBand />
      {(brandError && !brand) || (isError && offers.length === 0) ? <LoadFailed onRetry={() => { if (brand) void refetch(); else void readBrand() }} />
        : isPending || !brand ? <LoadingPosts /> : live.length === 0 ? (
        <div className="px-5 py-5" data-testid="camps-publish-first">
          <div className="rounded-card bg-brand-soft p-4">
            <h2 className="text-body font-semibold text-ink-1">{offers.some((o) => o.live_at) ? t('camps.nextTitle') : t('camps.firstTitle')}</h2>
            <p className="mt-1 text-row text-ink-2">{t('camps.firstBody')}</p>
            <Button className="mt-4 rounded-full" onClick={() => navigate('/dashboard/offers/new')}>{t('camps.create')}</Button>
          </div>
        </div>
      ) : live.map((p, i) => (
        <div key={p.id}>
          {i > 0 ? <FeedBand /> : null}
          <CampPostCard post={p} visitId="own" own onHide={() => {}} onWhy={() => {}} />
        </div>
      ))}
    </>
  )
}

function LoadFailed({ onRetry }: { onRetry: () => void }) {
  const t = useBrandsT()
  return (
    <div className="px-8 py-10 text-center" role="alert" data-testid="camps-error">
      <p className="text-body text-ink-2">{t('camps.loadFailed')}</p>
      <Button variant="tonal" className="mt-4 rounded-full" onClick={onRetry}>{t('camps.tryAgain')}</Button>
    </div>
  )
}

function Row({ to, label, testId }: { to: string; label: string; testId: string }) {
  const navigate = useNavigate()
  return (
    <button type="button" onClick={() => navigate(to)} className="flex min-h-14 w-full items-center gap-3 border-t border-line px-5 text-left text-row font-semibold text-ink-1" data-testid={testId}>
      <span className="flex-1">{label}</span>
      <ChevronRight className="h-5 w-5 shrink-0 text-ink-3" strokeWidth={1.8} aria-hidden="true" />
    </button>
  )
}

/** Two posts in grey, at their real size. */
function LoadingPosts() {
  return (
    <div aria-busy="true" data-testid="camps-loading">
      {[0, 1].map((i) => (
        <div key={i}>
          {i > 0 ? <FeedBand /> : null}
          <div className="animate-pulse px-5 pb-3.5 pt-3.5">
            <div className="flex items-center gap-2.5"><div className="h-10 w-10 rounded-[12px] bg-gray-200" /><div className="space-y-2"><div className="h-3.5 w-32 rounded bg-gray-200" /><div className="h-3 w-24 rounded bg-gray-200" /></div></div>
            <div className="mt-2.5 aspect-[5/4] rounded-card bg-gray-200" />
            <div className="mt-3 h-4 w-3/4 rounded bg-gray-200" />
            <div className="mt-2 h-3.5 w-full rounded bg-gray-200" />
            <div className="mt-3 h-11 w-36 rounded-full bg-gray-200" />
          </div>
        </div>
      ))}
    </div>
  )
}
