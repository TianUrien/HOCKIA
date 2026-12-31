import { useId } from 'react'
import { chipTone } from '@/components/ui/chipClasses'
import { cn } from '@/lib/utils'
import {
  MAX_OTHER_SPECIALIZATIONS, OTHER_SPECIALIZATION_VALUES, otherSpecializationShortLabel, tidyOtherSpecializations,
  type CoachSpecialization, type OtherSpecialization,
} from '@/lib/coachSpecializations'
import { useProfileEditT } from '@/i18n/ns/profileEdit'

/**
 * "Other specializations" in Edit profile (design 2026-12-30): up to two
 * more, next to the main one. Shared by the phone form and the computer
 * dialog, which pass their own label and help styles.
 *
 * - Hidden while there is no main one (the list is then saved empty).
 * - The main one is not offered; picking it as the main one elsewhere takes
 *   it out of the list (the caller tidies on change and on save).
 * - At two, the rest cannot be picked: they stay readable (ink-3), and the
 *   help line says how to change instead. It is a live region.
 * - Chips keep one width whether picked or not: no check inside.
 */
export function OtherSpecializationsField({ main, value, onChange, labelClassName, helpClassName }: {
  main: CoachSpecialization | ''
  value: readonly string[]
  onChange: (next: OtherSpecialization[]) => void
  labelClassName: string
  helpClassName: string
}) {
  const t = useProfileEditT()
  const labelId = useId()
  const helpId = useId()
  if (!main) return null
  const picked = tidyOtherSpecializations(main, value)
  const full = picked.length >= MAX_OTHER_SPECIALIZATIONS
  const toggle = (v: OtherSpecialization) =>
    onChange(tidyOtherSpecializations(main, picked.includes(v) ? picked.filter((x) => x !== v) : [...picked, v]))

  return (
    <div data-testid="other-specializations">
      <p id={labelId} className={labelClassName}>{t('modalCoach.otherSpecializations')}</p>
      {/* One line, in one place: the help, or how to change once two are picked.
          A live region, so the change is announced and nothing below jumps. */}
      <p id={helpId} role="status" className={helpClassName}>{full ? t('modalCoach.otherSpecializationsFull') : t('modalCoach.otherSpecializationsHelp')}</p>
      <div role="group" aria-labelledby={labelId} aria-describedby={helpId} className="flex flex-wrap gap-2">
        {OTHER_SPECIALIZATION_VALUES.filter((v) => v !== main).map((v) => {
          const on = picked.includes(v)
          const blocked = full && !on
          return (
            <button
              key={v}
              type="button"
              aria-pressed={on}
              disabled={blocked}
              onClick={() => toggle(v)}
              data-testid={`other-specialization-${v}`}
              className={cn(
                'flex min-h-11 items-center rounded-full px-4 text-[14px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary focus-visible:ring-offset-2',
                blocked ? 'cursor-not-allowed border border-line bg-white text-ink-3' : chipTone(on),
              )}
            >
              {otherSpecializationShortLabel(v)}
            </button>
          )
        })}
      </div>
    </div>
  )
}
