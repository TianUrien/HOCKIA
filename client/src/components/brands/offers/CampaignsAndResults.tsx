import { useMemo, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, MoreHorizontal } from 'lucide-react'
import { DetailNavBar } from '@/components/ui/DetailNavBar'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { cn } from '@/lib/utils'
import { formatNumber } from '@/i18n/format'
import { useBrandsT } from '@/i18n/ns/brands'
import { RESULT_PERIODS, fetchBrandResults, type ResultPeriod } from '@/lib/brandResults'
import { waitingCard } from '@/lib/brandWaiting'
import { OFFER_LIVE_LIMIT, brandCount, hubOrder, liveCount, offerShortLine, offerShownFields, type BrandOffer } from '@/lib/brandOffers'
import { OfferPill } from './OfferParts'

interface Props {
  offers: BrandOffer[]
  loading: boolean
  /** Shown instead of the campaign list when the brand has none yet (has its own primary). */
  empty: ReactNode
  onOpen: (o: BrandOffer) => void
  onMenu: (o: BrandOffer) => void
  onNew: () => void
}

/**
 * Campaigns and results on one phone screen (Create with Hockia AI slice 4,
 * exports 4 and 97): a period switch, three tiles, "See all results" to the
 * full report, the amber waiting row (the brand owes a reply), then every
 * campaign with its "…" actions and New campaign in a bar of its own.
 * Desktop keeps the list beside the editor.
 */
export function CampaignsAndResults({ offers, loading, empty, onOpen, onMenu, onNew }: Props) {
  const t = useBrandsT()
  const navigate = useNavigate()
  const location = useLocation()
  const [days, setDays] = useState<ResultPeriod>(30)
  // The same query (and cache) as the full Results page.
  const q = useQuery({ queryKey: ['brand-results', days], queryFn: () => fetchBrandResults(days), staleTime: 60_000 })
  const r = q.data
  // Fault 69: who is waiting, and where Reply goes.
  const who = r ? waitingCard(r.waiting) : null
  const sorted = useMemo(() => [...offers].sort((a, b) => hubOrder(a) - hubOrder(b)), [offers])
  const hasOffers = offers.length > 0

  return (
    <div className="min-h-screen bg-white" data-testid="campaigns-hub">
      <DetailNavBar pinned="white" parent={t('results.navParent')} title={t('campaignsHub.title')} fallbackPath="/dashboard/profile" alwaysVisible />
      <main className={cn('px-4 pt-3', hasOffers ? 'pb-32' : 'pb-10')}>
        <SegmentedControl<string>
          ariaLabel={t('campaignsHub.periodAria')}
          className="w-full"
          value={String(days)}
          onChange={(v) => setDays(Number(v) as ResultPeriod)}
          options={RESULT_PERIODS.map((d) => ({ value: String(d), label: t('campaignsHub.period', { count: d }) }))}
        />

        <div className="mt-3 grid grid-cols-3 gap-2" data-testid="campaigns-hub-tiles" aria-busy={q.isLoading}>
          <Tile value={r?.totals.shown} label={t('results.funnel.shown')} />
          <Tile value={r?.totals.store_visits} label={t('results.offers.store')} />
          <Tile value={r?.totals.contacted} label={t('campaignsHub.contacted')} />
        </div>
        {q.isError ? <p className="mt-2 text-secondary text-ink-2">{t('campaignsHub.resultsError')}</p> : null}

        <div className="mt-1 flex justify-end">
          <button type="button" onClick={() => navigate('/dashboard/results')} className="-mr-1 flex min-h-11 items-center gap-0.5 px-1 text-row font-semibold text-brand-primary" data-testid="campaigns-hub-see-all">
            {t('campaignsHub.seeAll')}
            <ChevronRight className="h-4 w-4" strokeWidth={2.2} aria-hidden="true" />
          </button>
        </div>

        {r && r.waiting.count > 0 ? (
          // Amber: the brand owes these members a reply.
          <div className="mt-1 flex min-h-[52px] items-center gap-3 rounded-[16px] bg-status-warning-soft pl-4 pr-2" data-testid="campaigns-hub-waiting">
            <p className="min-w-0 flex-1 break-words py-2 text-row text-ink-1">{who?.name ? (who.more > 0 ? t('campaignsHub.waitingNamedMore', { name: who.name, more: brandCount(who.more) }) : t('campaignsHub.waitingNamed', { name: who.name })) : t('campaignsHub.waiting', { count: r.waiting.count, n: brandCount(r.waiting.count) })}</p>
            <button type="button" onClick={() => navigate(who?.to ?? '/messages', { state: { returnTo: location.pathname + location.search } })} className="flex min-h-11 shrink-0 items-center px-2 text-row font-semibold text-brand-primary">{t('campaignsHub.reply')}</button>
          </div>
        ) : null}

        {loading ? (
          <div className="mt-6 space-y-3" aria-busy="true">
            {[0, 1, 2].map((i) => <div key={i} className="h-[88px] animate-pulse rounded-[16px] bg-surface-subtle" />)}
          </div>
        ) : hasOffers ? (
          <section className="mt-5" aria-label={t('campaignsHub.section', { live: brandCount(liveCount(offers)), limit: OFFER_LIVE_LIMIT })}>
            <h2 className="mb-2 px-1 text-caption font-semibold uppercase tracking-[0.06em] text-ink-2">
              {t('campaignsHub.section', { live: brandCount(liveCount(offers)), limit: OFFER_LIVE_LIMIT })}
            </h2>
            <ul className="space-y-2.5">
              {sorted.map((o) => <HubRow key={o.id} offer={o} onOpen={() => onOpen(o)} onMenu={() => onMenu(o)} />)}
            </ul>
          </section>
        ) : (
          <div className="mt-5">{empty}</div>
        )}
      </main>

      {hasOffers ? (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t-[0.5px] border-line bg-white/95 px-4 pb-[max(env(safe-area-inset-bottom),0.75rem)] pt-3 backdrop-blur-[12px]">
          <button type="button" onClick={onNew} className="flex h-[52px] w-full items-center justify-center rounded-full bg-brand-primary text-body font-semibold text-white active:bg-brand-primary-pressed" data-testid="campaigns-hub-new">
            {t('campaignsHub.newCampaign')}
          </button>
        </div>
      ) : null}
    </div>
  )
}

function Tile({ value, label }: { value: number | undefined; label: string }) {
  return (
    <div className="min-w-0 rounded-[16px] bg-surface-grouped px-3 py-2.5">
      <p className="text-title tabular-nums text-ink-1">{value === undefined ? ' ' : formatNumber(value)}</p>
      <p className="break-words text-secondary text-ink-2">{label}</p>
    </div>
  )
}

function HubRow({ offer, onOpen, onMenu }: { offer: BrandOffer; onOpen: () => void; onMenu: () => void }) {
  const t = useBrandsT()
  const title = offerShownFields(offer).title || t('offerParts.untitled')
  return (
    <li className="flex items-center gap-1 rounded-[16px] border border-line bg-white pr-1" data-testid="campaigns-hub-row">
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 py-3 pl-4 text-left">
        <OfferPill offer={offer} />
        <span className="mt-1.5 line-clamp-2 block text-body font-semibold text-ink-1">{title}</span>
        <span className="mt-0.5 block text-secondary text-ink-2">{offerShortLine(offer)}</span>
      </button>
      <button
        type="button"
        onClick={onMenu}
        aria-label={offerShownFields(offer).title ? t('offerParts.actionsFor', { title }) : t('offerParts.actionsForUntitled')}
        aria-haspopup="dialog"
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-2 active:bg-surface-muted"
        data-testid="campaigns-hub-row-menu"
      >
        <MoreHorizontal className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
      </button>
    </li>
  )
}
