import { Link } from 'react-router-dom'
import { BottomSheet } from '@/components/ui/BottomSheet'
import { useCountryNames } from '@/hooks/useCountryNames'
import { whyShown } from '@/lib/campsAndBrands'
import type { MemberOffer } from '@/lib/memberOffers'
import { useBrandsT } from '@/i18n/ns/brands'

/** "Why am I seeing this?": who the brand chose, what we used, what the brand gets (Legal 2026-12-28). */
export function WhyShownSheet({ offer, direct = false, onHideBrand, onClose }: { offer: MemberOffer | null; direct?: boolean; onHideBrand?: () => void; onClose: () => void }) {
  const t = useBrandsT()
  const names = useCountryNames()
  return (
    <BottomSheet open={offer !== null} onClose={onClose} ariaLabel={t('camps.whyTitle')} initialFocus="panel">
      {offer ? (
        <div className="px-5 pb-[max(env(safe-area-inset-bottom),12px)] pt-1" data-testid="why-shown">
          <h2 className="text-title text-ink-1">{t('camps.whyTitle')}</h2>
          <p className="mt-2 text-body text-ink-2">{whyShown(offer, names(offer.country_ids), direct)}</p>
          <ul className="mt-4 divide-y divide-line border-t border-line">
            {onHideBrand ? (
              <li><button type="button" onClick={() => { onClose(); onHideBrand() }} className="block min-h-[48px] w-full text-left text-body text-ink-1" data-testid="why-hide-brand">{t('camps.hideBrand')}</button></li>
            ) : null}
            <li><Link to="/privacy-policy" className="flex min-h-[48px] items-center text-body text-ink-1">{t('camps.privacyPolicy')}</Link></li>
          </ul>
        </div>
      ) : null}
    </BottomSheet>
  )
}
