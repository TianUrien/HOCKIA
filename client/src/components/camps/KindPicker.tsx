import { chipTone } from '@/components/ui/chipClasses'
import { fieldLabel } from '@/components/ui/fieldClasses'
import type { CampaignKind } from '@/lib/campsAndBrands'
import { cn } from '@/lib/utils'
import { useBrandsT } from '@/i18n/ns/brands'

const KINDS = ['camp', 'scholarship', 'scholarship_advice', 'brand'] as const

/** "What are you promoting?": decides the label, the chip and the safety line members see. */
export function KindPicker({ value, onChange }: { value: CampaignKind; onChange: (kind: CampaignKind) => void }) {
  const t = useBrandsT()
  return (
    <fieldset data-testid="campaign-kind">
      <legend className={fieldLabel}>{t('camps.kindLegend')}</legend>
      <div className="flex flex-wrap gap-2">
        {KINDS.map((k) => {
          const on = (value ?? 'brand') === k
          return (
            <button key={k} type="button" aria-pressed={on} onClick={() => onChange(k === 'brand' ? null : k)} className={cn('min-h-11 rounded-full px-4 text-row font-semibold', chipTone(on))} data-testid={`campaign-kind-${k}`}>
              {t(`camps.kind.${k}`)}
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}
