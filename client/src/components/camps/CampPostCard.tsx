import { useNavigate } from 'react-router-dom'
import { EyeOff, Info, Share2, Store } from 'lucide-react'
import { FeedCard } from '@/components/home/FeedCard'
import { BrandLogo, OfferHero, PerkPill } from '@/components/offers/OfferVisuals'
import { MoreMenu } from '@/components/safety/MoreMenu'
import { useReportAction } from '@/components/safety/useReportAction'
import { useOfferImpression } from '@/hooks/useMemberOffers'
import { campAction, promotedLabel, type CampPost } from '@/lib/campsAndBrands'
import { formatActivityAge } from '@/lib/inboxTime'
import { trackOffer } from '@/lib/memberOffers'
import { getShareOrigin } from '@/lib/profileShare'
import { MENU_ICON_CLASS } from '@/lib/report'
import { useToastStore } from '@/lib/toast'
import { useBrandsT } from '@/i18n/ns/brands'

interface CampPostCardProps {
  post: CampPost
  visitId: string
  /** The brand looking at its own campaign: no menu, nothing counted. */
  own?: boolean
  onHide: (wholeBrand: boolean) => void
  onWhy: () => void
}

/** One campaign on Camps & brands. The whole post opens the detail. */
export function CampPostCard({ post, visitId, own = false, onHide, onWhy }: CampPostCardProps) {
  const t = useBrandsT()
  const navigate = useNavigate()
  const addToast = useToastStore((s) => s.addToast)
  const ref = useOfferImpression<HTMLDivElement>(own ? null : post.id, 'camps_page', visitId)
  const report = useReportAction({ targetId: post.brand_profile_id, subject: 'offer', contentId: post.id })

  const open = () => {
    if (!own) trackOffer('brand_offer_open', post.id, 'camps_page')
    navigate(`/offers/${post.id}`, { state: { surface: 'camps_page', kind: post.kind } })
  }
  const share = async () => {
    const url = `${getShareOrigin()}/offers/${post.id}`
    if (navigator.share) {
      try { await navigator.share({ title: post.title, url }) } catch { /* closed */ }
      return
    }
    try {
      await navigator.clipboard.writeText(url)
      addToast(t('camps.linkCopied'), 'success')
    } catch { addToast(t('camps.copyFailed'), 'error') }
  }

  return (
    <div ref={ref}>
      <FeedCard testId="camp-post">
        {/* A tap anywhere opens it; the button below is the one a screen reader and a keyboard reach. */}
        <div onClick={open} className="cursor-pointer">
          <div className="flex items-start gap-2.5 px-5 pb-2.5 pt-3.5">
            <BrandLogo name={post.brand_name} url={post.brand_logo_url} className="h-10 w-10 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-row font-semibold text-ink-1">{post.brand_name}</p>
              <p className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-secondary text-ink-2">
                <span data-testid="camp-post-label">{promotedLabel(post.kind)}</span>{' '}
                {post.live_at ? <time dateTime={post.live_at} className="shrink-0">{formatActivityAge(post.live_at)}</time> : null}
              </p>
            </div>
            {own ? null : (
              // The sheets render elsewhere but their taps bubble through React to the post.
              <span onClick={(e) => e.stopPropagation()}>
                <MoreMenu
                  label={t('camps.moreFor', { title: post.title })}
                  title={post.brand_name}
                  testId="camp-post-more"
                  triggerClassName="-mr-2.5 flex h-11 w-11 items-center justify-center rounded-full text-ink-2"
                  items={[
                    { key: 'not', label: t('camps.notInterested'), icon: <EyeOff className={MENU_ICON_CLASS} strokeWidth={1.8} />, onSelect: () => onHide(false) },
                    { key: 'hide', label: t('camps.hideBrand'), icon: <Store className={MENU_ICON_CLASS} strokeWidth={1.8} />, onSelect: () => onHide(true) },
                    { key: 'why', label: t('camps.whyTitle'), icon: <Info className={MENU_ICON_CLASS} strokeWidth={1.8} />, onSelect: onWhy },
                    { ...report.item, label: t('offerDetail.report') },
                  ]}
                />
                {report.sheet}
              </span>
            )}
          </div>
          <div className="px-5 pb-2.5">
            <div className="relative aspect-[5/4] overflow-hidden rounded-card">
              <OfferHero url={post.image_url} className="absolute inset-0 h-full w-full" />
              {post.image_url ? null : (
                <span className="absolute inset-0 flex items-center justify-center"><BrandLogo name={post.brand_name} url={post.brand_logo_url} className="h-[72px] w-[72px] shadow-[0_4px_16px_rgba(15,15,20,0.18)]" /></span>
              )}
            </div>
          </div>
          <div className="px-5">
            <h2 className="text-[17px] font-bold leading-[22px] text-ink-1">{post.title}</h2>
            {post.perk ? <PerkPill perk={post.perk} className="mt-1.5 inline-block rounded-full bg-brand-soft px-2.5 py-0.5 text-caption font-semibold text-brand-primary" /> : null}
            <p className="mt-0.5 line-clamp-2 text-row text-ink-2">{post.body}</p>
          </div>
          <div className="flex items-center justify-between gap-3 px-5 pb-3.5 pt-3">
            <button type="button" onClick={(e) => { e.stopPropagation(); open() }} aria-label={`${campAction(post)}: ${post.title}`} className="inline-flex min-h-11 items-center rounded-full bg-brand-soft px-5 text-row font-semibold text-brand-text" data-testid="camp-post-open">{campAction(post)}</button>
            <button type="button" onClick={(e) => { e.stopPropagation(); void share() }} aria-label={t('camps.share', { title: post.title })} className="-mr-2.5 flex h-11 w-11 shrink-0 items-center justify-center text-ink-2"><Share2 className="h-[22px] w-[22px]" strokeWidth={1.7} /></button>
          </div>
        </div>
      </FeedCard>
    </div>
  )
}
