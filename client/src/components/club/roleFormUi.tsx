import type { ReactNode } from 'react'
import { chipTone } from '@/components/ui/chipClasses'
import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useClubT } from '@/i18n/ns/club'
import { CATEGORY_DOT_CLASSES, categoryFamily, genderPill } from '@/lib/opportunityCopy'

/**
 * Form pieces shared by Post a role step 1 (Figma D1.6 330:318) and the
 * "New context" form of the Recruiting for sheet (D1.23, DEV NOTE 355:931:
 * "a short form with the Post a role step-1 criteria").
 */
export function HardnessPill({ on, onToggle, label }: { on: boolean; onToggle: () => void; label: string }) {
  const t = useClubT()
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={on ? t('roleForm.mustHaveAria', { label }) : t('roleForm.niceToHaveAria', { label })}
      onClick={onToggle}
      className={cn("relative flex h-6 items-center gap-1 rounded-full px-2.5 text-[13px] font-medium before:absolute before:inset-x-0 before:-inset-y-2.5 before:content-['']", on ? 'bg-hockia-soft text-hockia-primary' : 'bg-surface-grouped text-ink-2')}
    >
      {on && <Check className="h-3.5 w-3.5" strokeWidth={2.4} />}
      {on ? t('roleForm.mustHave') : t('roleForm.niceToHave')}
    </button>
  )
}

export function Section({ label, trailing, hint, mark, children }: { label: string; trailing?: ReactNode; hint?: ReactNode; /** e.g. "Filled by Hockia AI" beside the label. */ mark?: ReactNode; children: ReactNode }) {
  return (
    <section className="px-5 pt-5">
      <div className="mb-2 flex min-h-6 items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2"><h2 className="text-body font-semibold text-ink-1">{label}</h2>{mark}</div>
        {trailing}
      </div>
      {children}
      {hint && <p className="mt-2 text-[13px] leading-[17px] text-ink-3">{hint}</p>}
    </section>
  )
}

export const Muted = ({ children }: { children: ReactNode }) => <span className="text-[13px] text-ink-3">{children}</span>

export function Segments<T extends string>({ value, options, onChange, label }: { value: T | null; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-0.5 rounded-[10px] bg-surface-grouped p-[3px]">
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={cn('flex h-[30px] min-w-0 flex-1 items-center justify-center rounded-[8px] px-1 text-[14px]', on ? 'bg-white font-semibold text-ink-1 shadow-[0_1px_3px_rgba(0,0,0,0.10)]' : 'text-ink-2')}
          >
            <span className="truncate">{o.label}</span>
          </button>
        )
      })}
    </div>
  )
}

/** `large`: 44 pt chips (the phone create flow, where every chip is a tap target). */
export function Chips({ values, options, onToggle, label, large = false }: { values: string[]; options: { value: string; label: string }[]; onToggle: (v: string) => void; label: string; large?: boolean }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => {
        const on = values.includes(o.value)
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            onClick={() => onToggle(o.value)}
            className={cn('flex items-center gap-1.5 rounded-full px-3.5 text-[15px]', large ? 'h-11' : 'h-9', chipTone(on), on && 'font-medium')}
          >
            {on && <Check className="h-4 w-4" strokeWidth={2.2} />}
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

/**
 * Team picker (Figma O4 158:426): one chip per category with its colour dot;
 * the selected one takes the category's soft fill and outline. Girls/Boys
 * (coach roles) follow the women's / men's colours.
 */
export function TeamChips<T extends string>({ value, options, onChange, label }: { value: T | null; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => {
        const on = o.value === value
        const family = categoryFamily(o.value)
        const pill = genderPill(o.value)
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={cn('inline-flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-[15px] font-semibold transition-colors', on && pill ? `${pill.className} border-current` : 'border-line bg-white text-ink-1 active:bg-surface-muted')}
            data-testid="team-chip"
          >
            {family && <span aria-hidden="true" className={`h-2 w-2 rounded-full ${CATEGORY_DOT_CLASSES[family]}`} />}
            {pill?.label ?? o.label}
          </button>
        )
      })}
    </div>
  )
}
