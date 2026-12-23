import { useEffect } from 'react'
import { useOffersForMe } from '@/hooks/useMemberOffers'
import { hockiaAiOfferNeed } from '@/lib/memberOffers'
import { useBrandsT } from '@/i18n/ns/brands'
import { MemberOfferCard } from './MemberOfferCard'

/**
 * One offer under a finished Hockia AI answer (Figma 08 · Brands P2 H3):
 * below a thin "From brands" divider, never inside the answer, and the answer
 * is never changed. Only a campaign whose need is the question's topic; nothing
 * when there is none, or when the topic has no need. `onNone` tells the chat
 * that no card was drawn, so its one card per chat is still free for a later
 * answer. `onOpen` runs when the member opens the campaign: the chat closes,
 * or the campaign would open behind it.
 */
export function HockiaAiOffer({ answerId, topic, role, onNone, onOpen }: { answerId: string; topic: string; role: string | null; onNone?: () => void; onOpen?: () => void }) {
  const t = useBrandsT()
  const need = hockiaAiOfferNeed(topic)
  const { data, isSuccess } = useOffersForMe(1, { visitId: `ai-${answerId}`, need: need ?? undefined, enabled: need !== null })
  const offer = data?.[0]
  const none = need === null || (isSuccess && !offer)
  useEffect(() => { if (none) onNone?.() }, [none, onNone])
  if (!offer) return null
  return (
    <div className="mt-4" data-testid="hockia-ai-offer">
      <div className="mb-3 flex items-center gap-3" aria-hidden="true">
        <span className="h-px flex-1 bg-line" />
        <span className="text-secondary font-semibold text-ink-2">{t('aiOffer.fromBrands')}</span>
        <span className="h-px flex-1 bg-line" />
      </div>
      <MemberOfferCard offer={offer} surface="hockia_ai" visitId={`ai-${answerId}`} role={role} aiTopic={topic} onOpen={onOpen} />
    </div>
  )
}
