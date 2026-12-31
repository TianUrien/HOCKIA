import { useAuthStore } from '@/lib/auth'
import { useOffersForMe, useVisitId } from '@/hooks/useMemberOffers'
import { MemberOfferCard } from '@/components/offers/MemberOfferCard'
import { useQuery } from '@tanstack/react-query'
import { campsPageOn } from '@/lib/campsSwitch'
import { campAction, fetchCampaignKind, promotedLabel } from '@/lib/campsAndBrands'
import { fetchOfferObjective } from '@/lib/memberOffers'
import { useBrandsT } from '@/i18n/ns/brands'
import { FeedBand, SectionHeader } from './primitives'

/**
 * One brand offer in the Home feed (founder 2026-11-24: the gear rail left
 * Home; an offer shows as a brand's card between posts instead). At most one
 * per visit, fixed for the visit, only an offer this member is eligible for,
 * labelled "From brands" with "Not interested" (MemberOfferCard). Brands never
 * get offers from other brands. Renders nothing when there is no offer.
 * With Camps & brands on (2026-12-28) it has a heading, "See all" and what it
 * is, "Camp, promoted", in place of "From brands", and the words of that page:
 * "See the camp" and "Not interested".
 */
export function FeedOffer() {
  const t = useBrandsT()
  const role = useAuthStore((s) => s.profile?.role ?? null)
  const visitId = useVisitId()
  const { data } = useOffersForMe(1, { visitId })
  const offer = data?.[0]
  const camps = campsPageOn()
  const kind = useQuery({ queryKey: ['campaign-kind', offer?.id], queryFn: async () => ({ kind: await fetchCampaignKind(offer!.id) }), enabled: camps && Boolean(offer), staleTime: 300_000, retry: false })
  // A brand's own campaign is named by its goal; a camp or a scholarship, by what it is.
  const byGoal = camps && kind.data?.kind === null
  const objective = useQuery({ queryKey: ['brand-offer-objective', offer?.id], queryFn: () => fetchOfferObjective(offer!.id), enabled: byGoal && Boolean(offer), staleTime: 300_000, retry: false })
  if (!offer || (camps && kind.isPending) || (byGoal && objective.isPending)) return null
  const what = kind.data?.kind
  const seeLabel = !camps || what === undefined || (what === null && !objective.data) ? undefined : campAction({ kind: what, objective: objective.data ?? 'offer' })
  return (
    <>
      <FeedBand />
      {camps && <SectionHeader title={t('camps.forYou')} action={t('camps.seeAll')} to="/marketplace" className="pt-1.5" />}
      <div className={camps ? 'px-4 pb-4 pt-0.5' : 'px-4 py-4'} data-testid="home-feed-offer">
        <MemberOfferCard offer={offer} surface="home" visitId={visitId} role={role} promoted={camps ? promotedLabel(kind.data?.kind) : undefined} seeLabel={seeLabel} kind={what} />
      </div>
    </>
  )
}
