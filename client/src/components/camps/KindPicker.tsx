import { chipTone } from '@/components/ui/chipClasses'
import { fieldLabel } from '@/components/ui/fieldClasses'
import type { KindState, PostKind } from '@/lib/campsAndBrands'
import { cn } from '@/lib/utils'
import { useBrandsT } from '@/i18n/ns/brands'

const KINDS = ['camp', 'scholarship', 'scholarship_advice', 'brand'] as const

/** "What are you promoting?": decides the label, the chip and the safety line members see. */
export function KindPicker({ kind, invalid = false, legend = 'label', onChange }: { kind: KindState; invalid?: boolean; /** 'hidden' where the question is already the title above. */ legend?: 'label' | 'section' | 'hidden'; onChange: (kind: PostKind) => void }) {
  const t = useBrandsT()
  return (
    <fieldset data-testid="campaign-kind" data-state={kind.status} className="scroll-mt-24">
      <legend className={legend === 'hidden' ? 'sr-only' : legend === 'section' ? 'mb-2 text-body font-semibold text-ink-1' : fieldLabel}>{t('camps.kindLegend')}</legend>
      {kind.status === 'failed' ? (
        <div role="alert" className="rounded-[14px] bg-surface-subtle p-3">
          <p className="text-row text-ink-2">{t('camps.kindUnread')}</p>
          <button type="button" onClick={kind.retry} className="flex min-h-11 items-center text-row font-semibold text-brand-text">{t('camps.tryAgain')}</button>
        </div>
      ) : kind.status === 'loading' ? <div className="h-11 animate-pulse rounded-full bg-surface-muted" aria-busy="true" /> : (
        <div className="flex flex-wrap gap-2">
          {KINDS.map((k) => (
            <button key={k} type="button" aria-pressed={kind.value === k} onClick={() => onChange(k)} className={cn('min-h-11 rounded-full px-4 text-row font-semibold', chipTone(kind.value === k))} data-testid={`campaign-kind-${k}`}>
              {t(`camps.kind.${k}`)}
            </button>
          ))}
        </div>
      )}
      {invalid && kind.status === 'ok' ? <p className="mt-1.5 text-caption text-status-danger">{t('camps.kindMissing')}</p> : null}
    </fieldset>
  )
}
