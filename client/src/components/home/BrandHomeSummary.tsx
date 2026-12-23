import { useLocation, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight } from 'lucide-react'
import { useAuthStore } from '@/lib/auth'
import { useCountryNames } from '@/hooks/useCountryNames'
import { agoLine, fetchBrandResults, nextStep } from '@/lib/brandResults'
import { waitingCard } from '@/lib/brandWaiting'
import { useHomeT } from '@/i18n/ns/home'
import { goOrStartCreate } from '@/components/create/createStartStore'

/**
 * A brand opens Home on its own business first (founder ruling 2026-11-07):
 * who is waiting for a reply, the last 30 days, the one next step and the
 * size of its market, with See results. The community feed stays below.
 */
export function BrandHomeSummary() {
  const t = useHomeT()
  const navigate = useNavigate()
  const location = useLocation()
  const role = useAuthStore((s) => s.profile?.role)
  const names = useCountryNames()
  const q = useQuery({ queryKey: ['brand-results', 30], queryFn: () => fetchBrandResults(30), enabled: role === 'brand', staleTime: 60_000, refetchOnMount: 'always' })
  if (role !== 'brand' || !q.data) return null
  const r = q.data
  const step = nextStep(r, (id) => names([id])[0] ?? null)
  // Fault 69: the card says who is waiting; with one person its tap opens that chat.
  const who = waitingCard(r.waiting)
  const ago = agoLine(r.waiting.oldest_at)

  return (
    <section className="mx-4 space-y-2" aria-label={t('brandSummary.ariaLabel')} data-testid="brand-home-summary">
      {r.waiting.count > 0 ? (
        <button type="button" onClick={() => navigate(who.to, { state: { returnTo: location.pathname + location.search } })} className="flex w-full items-center gap-3 rounded-[20px] bg-status-warning-soft p-4 text-left" data-testid="brand-waiting-card">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-status-warning" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block break-words text-body font-semibold text-status-warning">{who.name ? (who.more > 0 ? t('brandSummary.waitingNamedMore', { name: who.name, more: who.more }) : t('brandSummary.waitingNamed', { name: who.name })) : t('brandSummary.waiting', { count: r.waiting.count })}</span>
            <span className="block text-row text-status-warning/90">{who.name && who.more === 0 ? t('brandSummary.wrote', { ago }) : t('brandSummary.oldestWrote', { ago })}</span>
          </span>
          <span className="text-row font-semibold text-status-warning">{t('brandSummary.reply')}</span>
        </button>
      ) : null}
      <div className="rounded-[20px] border border-line bg-white p-4">
        {/* 44 pt hit areas, same look (UX 2026-12-12): the header row is 42 tall, the next-step link 20. */}
        <button type="button" onClick={() => navigate('/dashboard/results')} className="relative flex w-full items-center justify-between text-left after:absolute after:inset-x-0 after:-inset-y-1 after:content-['']" data-testid="brand-home-results">
          <span>
            <span className="block text-body font-semibold text-ink-1">{t('brandSummary.offersTitle')}</span>
            <span className="block text-row text-ink-2">
              {r.market_total != null ? t('brandSummary.market', { count: r.market_total }) : t('brandSummary.marketUnknown')}
            </span>
          </span>
          <ChevronRight className="h-5 w-5 shrink-0 text-ink-4" aria-hidden="true" />
        </button>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {[
            { v: r.totals.shown, l: t('brandSummary.shownTo') },
            { v: r.totals.store_visits, l: t('brandSummary.storeVisits') },
            { v: r.totals.contacted, l: t('brandSummary.contacted') },
          ].map((tile) => (
            <span key={tile.l} className="rounded-[14px] bg-surface-subtle px-3 py-2.5">
              <span className="block text-title tabular-nums text-ink-1">{tile.v}</span>
              <span className="block text-secondary text-ink-2">{tile.l}</span>
            </span>
          ))}
        </div>
        {step ? (
          <div className="mt-3 rounded-[14px] bg-brand-soft p-3">
            <p className="text-row text-brand-primary">{step.text}</p>
            <button type="button" onClick={() => goOrStartCreate(step.to, navigate)} className="relative mt-2 text-row font-semibold text-brand-primary after:absolute after:-inset-x-2 after:-inset-y-3 after:content-['']" data-testid="brand-home-next-step">{step.action} ›</button>
          </div>
        ) : null}
      </div>
    </section>
  )
}
