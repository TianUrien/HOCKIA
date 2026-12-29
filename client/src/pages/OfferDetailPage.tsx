import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { Check, Copy, ExternalLink, EyeOff, Info, MessageCircle, X } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import Header from '@/components/Header'
import { useAuthStore } from '@/lib/auth'
import { useToastStore } from '@/lib/toast'
import { logger } from '@/lib/logger'
import { openOutbound, tagOutboundLink } from '@/lib/outboundLink'
import { cn } from '@/lib/utils'
import { normalizeOfferLink, shortDate } from '@/lib/brandOffers'
import { brandCategoryLabel } from '@/lib/identity'
import { resolveConversationRoute } from '@/lib/startConversation'
import { loadMessageDraft, saveMessageDraft } from '@/lib/messageDrafts'
import {
  fetchOfferObjective,
  hideBrandOffers,
  offerForLine,
  rememberOfferContact,
  storeLabel,
  trackOffer,
  type OfferSurface,
} from '@/lib/memberOffers'
import { useOfferDetail, useVisitId } from '@/hooks/useMemberOffers'
import { useCountryNames } from '@/hooks/useCountryNames'
import { useFollowBrand } from '@/hooks/useFollowBrand'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useCoverBar } from '@/hooks/useCoverBar'
import { CoverStatusBar } from '@/components/ui/CoverStatusBar'
import { MoreMenu } from '@/components/safety/MoreMenu'
import { useReportAction } from '@/components/safety/useReportAction'
import { MENU_ICON_CLASS } from '@/lib/report'
import { Button } from '@/components/ui/Button'
import { WhyShownSheet } from '@/components/camps/WhyShownSheet'
import { fetchCampaignKind, promotedLabel, type CampaignKind } from '@/lib/campsAndBrands'
import { BrandLogo, OfferHero } from '@/components/offers/OfferVisuals'
import { useBrandsT } from '@/i18n/ns/brands'
import { isEnglish } from '@/i18n/format'
import { dayFirst } from '@/lib/dayFirst'

/**
 * Offer detail (Figma "08 · Brands", P2: OD1 phone full screen, OD2 desktop).
 * Go to store opens the brand's link outside the app; Message opens the
 * conversation with "About: <offer>" ready in the composer. "Apply as
 * ambassador" shows only to players when the brand is open to partners; with
 * no player-initiated application flow yet, it opens a message prefilled with
 * the request.
 */
export default function OfferDetailPage() {
  const t = useBrandsT()
  const { offerId } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const surface: OfferSurface = (location.state as { surface?: OfferSurface } | null)?.surface ?? 'offer_detail'
  const { user, profile } = useAuthStore()
  const addToast = useToastStore((s) => s.addToast)
  const isPhone = useMediaQuery('(max-width: 1023px)')
  const visitId = useVisitId()
  const { data: offer, isLoading, isError } = useOfferDetail(offerId)
  // What it promotes, for its label and the lines under it. Undefined = could not be read.
  const passed = (location.state as { kind?: CampaignKind } | null)?.kind
  const { data: kindRead, isLoading: kindLoading } = useQuery({ initialData: passed === undefined ? undefined : { kind: passed as CampaignKind | undefined }, initialDataUpdatedAt: 0, queryKey: ['campaign-kind', offerId], queryFn: async () => ({ kind: await fetchCampaignKind(offerId as string) }), enabled: Boolean(offerId), staleTime: 300_000, retry: false })
  const [why, setWhy] = useState(false)
  const names = useCountryNames()
  const follow = useFollowBrand(offer?.brand_id)
  const report = useReportAction({ targetId: offer?.brand_profile_id, subject: 'offer', contentId: offer?.id })
  const opened = useRef(false)
  // What the brand asks for: "ask" puts the conversation first, not the store.
  const { data: objective = 'offer', isLoading: objectiveLoading } = useQuery({ queryKey: ['brand-offer-objective', offerId], queryFn: () => fetchOfferObjective(offerId as string), enabled: Boolean(offerId), staleTime: 300_000, retry: false })

  // A direct visit (shared link, notification) counts as an open from the detail itself.
  useEffect(() => {
    if (!offer || opened.current) return
    opened.current = true
    if (surface === 'offer_detail') trackOffer('brand_offer_open', offer.id, 'offer_detail', { visit: visitId })
  }, [offer, surface, visitId])

  const close = () => (window.history.length > 1 ? navigate(-1) : navigate('/home'))

  // The buttons depend on what it is and what it asks for: drawn once, so nothing changes under the finger (design 2026-12-29).
  if (isLoading || ((kindLoading || objectiveLoading) && offer)) return <div className="min-h-screen bg-surface-subtle" aria-busy="true" />
  if (isError || !offer) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-surface-subtle px-6 text-center" data-testid="offer-detail-missing">
        <p className="text-title text-ink-1">{t('offerDetail.missingTitle')}</p>
        <p className="text-row text-ink-2">{t('offerDetail.missingBody')}</p>
        <Button variant="tonal" className="rounded-full" onClick={() => navigate('/home')}>{t('offerDetail.backHome')}</Button>
      </div>
    )
  }

  const link = normalizeOfferLink(offer.link_url)
  const countries = names(offer.country_ids)
  const brandCountry = names(offer.brand_country_id != null ? [offer.brand_country_id] : [])[0] ?? null
  // Hockia organises none of it: said on every camp and scholarship, and when the kind could not be read (Legal 2026-12-28).
  const kind = kindRead?.kind
  const needsSafety = kindRead !== undefined && kind !== null
  const showAmbassador = offer.brand_open_to_partners && profile?.role === 'player'
  // The conversation is the main action when the brand asked for questions,
  // whenever the campaign has no link to open, and always on a camp or a
  // scholarship: nobody buys those from a store (design 2026-12-29).
  const askFirst = needsSafety || objective === 'ask' || !link

  const goToStore = async () => {
    if (!link) return
    trackOffer('brand_offer_store_tap', offer.id, surface)
    await openOutbound(tagOutboundLink(link, 'offer', offer.title, surface))
  }

  const message = async (draft: string) => {
    if (!user) { navigate('/signup'); return }
    try {
      const route = await resolveConversationRoute(user.id, offer.brand_profile_id)
      const params = new URLSearchParams(route.split('?')[1] ?? '')
      const key = params.get('conversation') ?? `pending-${offer.brand_profile_id}`
      // Never overwrite something the member already started typing.
      if (!loadMessageDraft(user.id, key).trim()) saveMessageDraft(user.id, key, draft)
      rememberOfferContact(user.id, offer.brand_profile_id, offer.id, surface)
      navigate(route, { state: { returnTo: location.pathname, messageOrigin: 'Profile' } })
    } catch (err) {
      logger.error('[OfferDetail] open conversation failed', err)
      addToast(t('offerDetail.openFailed'), 'error')
    }
  }

  const hideBrand = async () => {
    try {
      await hideBrandOffers(offer.brand_id)
      trackOffer('brand_offer_dismiss', offer.id, 'offer_detail', { reason: 'hide_brand' })
      addToast(t('offerDetail.brandHidden', { brand: offer.brand_name }), 'success')
      close()
    } catch (err) {
      logger.error('[OfferDetail] hide brand failed', err)
      addToast(t('offerDetail.hideFailed'), 'error')
    }
  }

  // No photo: the brand's logo on the gradient, so the hero never reads as a
  // missing image (design review 2026-10-25).
  const noPhotoLogo = offer.image_url ? null : (
    <span className="absolute inset-0 flex items-center justify-center" data-testid="offer-detail-hero-logo">
      <BrandLogo name={offer.brand_name} url={offer.brand_logo_url} className="h-[72px] w-[72px] rounded-[16px] shadow-[0_4px_16px_rgba(15,15,20,0.18)]" initialsClassName="text-[24px]" />
    </span>
  )

  const menu = (onBar = false) => (
    <MoreMenu
      label={t('offerDetail.actionsLabel')}
      testId={onBar ? 'offer-detail-bar-more' : 'offer-detail-more'}
      triggerClassName={onBar ? 'flex h-11 w-11 shrink-0 items-center justify-center text-ink-1' : 'flex h-11 w-11 items-center justify-center rounded-full bg-black/30 text-white backdrop-blur-sm'}
      items={[
        { key: 'hide', label: t('offerDetail.hideBrand'), icon: <EyeOff className={MENU_ICON_CLASS} strokeWidth={1.8} />, onSelect: () => void hideBrand() },
        { ...report.item, label: t('offerDetail.report') },
      ]}
    />
  )

  const body = (
    <>
      <div className="flex items-start gap-3">
        <BrandLogo name={offer.brand_name} url={offer.brand_logo_url} className="h-14 w-14 shrink-0 rounded-[16px]" initialsClassName="text-[18px]" />
        <button type="button" onClick={() => navigate(`/brands/${offer.brand_slug}`)} className="min-w-0 flex-1 text-left">
          <span className="block truncate text-body font-semibold text-ink-1">{offer.brand_name}</span>
          {/* Readable without opening anything, from a shared link too (Legal 2026-12-28); its own line, so it never cuts. */}
          <span className="block text-row text-ink-2" data-testid="offer-detail-label">{kindRead ? promotedLabel(kind) : '\u00a0'}</span>
          {kindRead && kind !== null ? null : <span className="block text-row text-ink-2">{[brandCategoryLabel(offer.brand_category), brandCountry].filter(Boolean).join(', ')}</span>}
        </button>
        {user ? (
          <button
            type="button"
            onClick={() => void follow.toggleFollow()}
            disabled={follow.isToggling}
            aria-pressed={follow.isFollowing}
            className="h-9 shrink-0 rounded-full bg-brand-soft px-4 text-row font-semibold text-brand-primary disabled:opacity-60"
            data-testid="offer-detail-follow"
          >
            {follow.isFollowing ? t('offerDetail.following') : t('offerDetail.follow')}
          </button>
        ) : null}
      </div>
      {offer.perk ? <span className="mt-4 inline-block rounded-full bg-brand-soft px-3 py-1 text-row font-semibold text-brand-primary" data-testid="offer-detail-perk">{offer.perk}</span> : null}
      <h1 className={cn(offer.perk ? 'mt-2' : 'mt-4', 'text-title-xl text-ink-1')}>{offer.title}</h1>
      <p className="mt-3 whitespace-pre-line text-body text-ink-2">{offer.body}</p>

      {offer.promo_code ? <PromoCode code={offer.promo_code} onCopied={() => trackOffer('brand_offer_code_copy', offer.id, surface)} /> : null}

      <dl className="mt-5 grid grid-cols-[72px_minmax(0,1fr)] gap-x-4 gap-y-3 rounded-[20px] bg-white p-4 text-row shadow-[0_1px_2px_rgba(15,15,20,0.06)]">
        <dt className="text-ink-2">{t('offerDetail.forLabel')}</dt>
        <dd className="text-ink-1">{offerForLine(offer.roles, countries, { everywhere: offer.everywhere, regions: offer.regions })}{offer.area ? ` (${offer.area})` : ''}</dd>
        {/* A camp's own dates are in its text: next to a camp in July, "Until 7 Jan" read as its date (design 2026-12-29). */}
        {offer.ends_at ? (<><dt className="text-ink-2">{kind ? t('offerDetail.visibleUntilLabel') : t('offerDetail.untilLabel')}</dt><dd className="text-ink-1">{isEnglish() ? `${shortDate(offer.ends_at)} ${new Date(offer.ends_at).getUTCFullYear()}` : dayFirst(offer.ends_at, { year: 'always' })}</dd></>) : null}
        {link ? (<><dt className="text-ink-2">{needsSafety ? t('offerDetail.websiteLabel') : t('offerDetail.storeLabel')}</dt><dd className="min-w-0 break-all text-ink-1">{storeLabel(link)}</dd></>) : null}
      </dl>

      {profile?.role === 'brand' ? null : (
        <button type="button" onClick={() => setWhy(true)} className="mt-2 flex min-h-11 items-center gap-2 px-1 text-row text-ink-2" data-testid="offer-detail-why">
          <Info className="h-4 w-4 shrink-0 text-brand-primary" aria-hidden="true" />
          {t('camps.whyTitle')}
        </button>
      )}
      {kind === 'scholarship_advice' ? (
        <p className="mt-2 px-1 text-row text-ink-2" data-testid="offer-detail-advice"><span className="font-semibold text-ink-1">{t('camps.adviceLead')}</span> {t('camps.adviceBody')}</p>
      ) : null}
      {needsSafety ? (
        <p className="mt-2 px-1 text-row text-ink-2" data-testid="offer-detail-safety">
          {t('camps.safety')}{' '}
          <button type="button" onClick={report.open} className="-my-3 inline py-3 font-semibold text-brand-text">{t('camps.reportIt')}</button>.
        </p>
      ) : null}

      {showAmbassador ? (
        <div className="mt-5 rounded-[24px] bg-brand-soft p-4" data-testid="offer-detail-ambassador">
          <p className="text-body font-semibold text-brand-primary">{t('offerDetail.ambassadorTitle', { brand: offer.brand_name })}</p>
          <p className="mt-1 text-row text-brand-primary/90">{t('offerDetail.ambassadorBody')}</p>
          <button
            type="button"
            onClick={() => void message(t('offerDetail.ambassadorDraft', { brand: offer.brand_name }))}
            className="mt-3 inline-flex h-11 items-center rounded-full bg-white px-5 text-body font-semibold text-brand-primary"
          >
            {t('offerDetail.ambassadorApply')}
          </button>
        </div>
      ) : null}
    </>
  )

  const whySheet = <WhyShownSheet offer={why ? offer : null} direct={!user || !offer.eligible} onHideBrand={user ? () => void hideBrand() : undefined} onClose={() => setWhy(false)} />

  if (!isPhone) {
    return (
      <div className="min-h-screen bg-surface-subtle" data-testid="offer-detail">
        <Header />
        <main className="mx-auto max-w-[920px] px-6 pb-16 pt-under-header-lg">
          <div className="overflow-hidden rounded-[28px] bg-surface-subtle shadow-[0_8px_30px_rgba(15,15,20,0.08)]">
            <div className={cn('relative', offer.image_url ? 'h-[280px]' : 'h-[180px]')}>
              <OfferHero url={offer.image_url} className="absolute inset-0 h-full w-full" />
              {noPhotoLogo}
              <button type="button" onClick={close} aria-label={t('offerDetail.close')} className="absolute left-4 top-4 flex h-11 w-11 items-center justify-center rounded-full bg-black/30 text-white backdrop-blur-sm"><X className="h-5 w-5" /></button>
              <div className="absolute right-4 top-4">{menu()}</div>
            </div>
            <div className="p-8">
              {body}
              <div className="mt-6 flex gap-3">
                {askFirst ? (
                  <>
                    <Button className="rounded-full" onClick={() => void message(`${t('offerDetail.aboutDraft', { title: offer.title })}\n`)} data-testid="offer-detail-message">{t('offerDetail.askBrand', { brand: offer.brand_name })}</Button>
                    {link ? <Button variant="tonal" className="rounded-full" onClick={() => void goToStore()} data-testid="offer-detail-store">{t('offerDetail.openLink')}</Button> : null}
                  </>
                ) : (
                  <>
                    {link ? <Button className="rounded-full" onClick={() => void goToStore()} data-testid="offer-detail-store">{t('offerDetail.goToStore')}</Button> : null}
                    <Button variant="tonal" className="rounded-full" onClick={() => void message(`${t('offerDetail.aboutDraft', { title: offer.title })}\n`)} data-testid="offer-detail-message">{t('offerDetail.messageBrand', { brand: offer.brand_name })}</Button>
                  </>
                )}
              </div>
            </div>
          </div>
        </main>
        {report.sheet}
      {whySheet}
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-surface-subtle pb-[calc(env(safe-area-inset-bottom)+96px)]" data-testid="offer-detail">
      <PhoneCover title={offer.title} tall={Boolean(offer.image_url)} onClose={close} menu={menu()} barMenu={menu(true)}>
        <OfferHero url={offer.image_url} className="absolute inset-0 h-full w-full" />
        {noPhotoLogo}
      </PhoneCover>
      <div className="px-4 pt-5">{body}</div>
      <div className="fixed inset-x-0 bottom-0 z-20 flex gap-3 border-t border-line bg-white/95 px-4 pb-[max(env(safe-area-inset-bottom),12px)] pt-3 backdrop-blur">
        {askFirst ? (
          <>
            {link ? (
              <button type="button" onClick={() => void goToStore()} aria-label={t('offerDetail.openLink')} className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-primary" data-testid="offer-detail-store">
                <ExternalLink className="h-6 w-6" strokeWidth={1.8} />
              </button>
            ) : null}
            <button type="button" onClick={() => void message(`${t('offerDetail.aboutDraft', { title: offer.title })}\n`)} className="flex h-[52px] min-w-0 flex-1 items-center justify-center rounded-full bg-brand-primary px-4 text-body font-semibold text-white" data-testid="offer-detail-message">
              <span className="truncate">{t('offerDetail.askBrand', { brand: offer.brand_name })}</span>
            </button>
          </>
        ) : (
          <>
        <button
          type="button"
          onClick={() => void message(`${t('offerDetail.aboutDraft', { title: offer.title })}\n`)}
          aria-label={t('offerDetail.messageBrand', { brand: offer.brand_name })}
          className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-primary"
          data-testid="offer-detail-message"
        >
          <MessageCircle className="h-6 w-6" strokeWidth={1.8} />
        </button>
        {link ? (
          <button type="button" onClick={() => void goToStore()} className={cn('flex h-[52px] flex-1 items-center justify-center rounded-full bg-brand-primary text-body font-semibold text-white')} data-testid="offer-detail-store">
            {t('offerDetail.goToStore')}
          </button>
        ) : null}
          </>
        )}
      </div>
      {report.sheet}
      {whySheet}
    </div>
  )
}

/**
 * The photo with its close and actions, which stay on screen all the way down:
 * glass over the photo, then the white bar of the opportunity page once the
 * photo has passed them (design 2026-12-29: both left with the photo).
 * The close is last on the right in both, so it never changes side.
 */
function PhoneCover({ title, tall, onClose, menu, barMenu, children }: { title: string; tall: boolean; onClose: () => void; menu: ReactNode; barMenu: ReactNode; children: ReactNode }) {
  const t = useBrandsT()
  const coverRef = useRef<HTMLDivElement>(null)
  const controlsRef = useRef<HTMLDivElement>(null)
  const { barOn, barFade, controlsFade } = useCoverBar(coverRef, controlsRef, () => coverRef.current?.getBoundingClientRect().bottom ?? null)
  return (
    <>
      <CoverStatusBar cover={coverRef} covered={barOn} />
      <div
        className={cn('fixed inset-x-0 top-0 z-40 border-b border-line bg-white/95 pt-[env(safe-area-inset-top)] backdrop-blur-[20px]', barFade, barOn ? 'translate-y-0 opacity-100' : 'pointer-events-none -translate-y-2 opacity-0')}
        aria-hidden={!barOn}
        inert={!barOn}
        data-testid="offer-top-bar"
      >
        <div className="flex h-12 items-center pl-4 pr-1">
          <p className="min-w-0 flex-1 truncate text-body font-semibold text-ink-1">{title}</p>
          {barMenu}
          <button type="button" onClick={onClose} aria-label={t('offerDetail.close')} className="flex h-11 w-11 shrink-0 items-center justify-center text-ink-1" data-testid="offer-top-bar-close">
            <X className="h-[22px] w-[22px]" strokeWidth={1.8} />
          </button>
        </div>
      </div>
      <div ref={coverRef} className={cn('relative', tall ? 'h-[250px]' : 'h-[160px]')}>
        {children}
      </div>
      <div
        ref={controlsRef}
        className={cn('fixed right-4 top-[calc(env(safe-area-inset-top)+12px)] z-30 flex items-center gap-2.5', controlsFade, barOn && 'pointer-events-none opacity-0')}
        aria-hidden={barOn}
        inert={barOn}
        data-testid="offer-cover-controls"
      >
        {menu}
        <button type="button" onClick={onClose} aria-label={t('offerDetail.close')} className="flex h-11 w-11 items-center justify-center rounded-full bg-black/30 text-white backdrop-blur-sm"><X className="h-5 w-5" /></button>
      </div>
    </>
  )
}

/** The offer's code: one tap copies it; "Use it at checkout on <store>" (2026-11-07). */
function PromoCode({ code, onCopied }: { code: string; onCopied: () => void }) {
  const t = useBrandsT()
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      onCopied()
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }
  return (
    <div className="mt-5 flex items-center gap-3 rounded-[20px] border border-dashed border-brand-primary/40 bg-brand-soft/60 p-4" data-testid="offer-detail-code">
      <div className="min-w-0 flex-1">
        <p className="text-secondary text-ink-2">{t('offerDetail.yourCode')}</p>
        <p className="truncate font-mono text-title tracking-wide text-ink-1 select-all">{code}</p>
      </div>
      <button type="button" onClick={() => void copy()} className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-white px-4 text-row font-semibold text-brand-primary" data-testid="offer-detail-copy-code">
        {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
        {copied ? t('offerDetail.copied') : t('offerDetail.copy')}
      </button>
    </div>
  )
}
