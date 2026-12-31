import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import { PASSPORT_ANSWERS, passportAnswerCopy, type PassportAnswer } from '@/lib/postRole'

/**
 * "Passport or visa" on an opportunity: one answer of three, always set
 * (design 2026-12-30, in place of the "EU passport required" switch). Real
 * radio inputs, so arrows, Tab and screen readers work as for any radio group;
 * the whole row is the label.
 */
export function PassportAnswerField({ value, onChange, label, name = 'passport-answer', className }: {
  value: PassportAnswer
  onChange: (answer: PassportAnswer) => void
  /** The section's title: the group's accessible name. */
  label: string
  name?: string
  className?: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn('overflow-hidden rounded-[16px] border border-line bg-white', className)} data-testid="post-role-passport">
      {PASSPORT_ANSWERS.map((answer) => {
        const copy = passportAnswerCopy(answer)
        const on = value === answer
        return (
          <label
            key={answer}
            data-testid={`post-role-passport-${answer}`}
            className={cn(
              // relative: the hidden radio is absolutely placed, and without a positioned parent it
              // sat at the page's end and made the whole document taller than the screen (fault 96).
              'relative flex min-h-[60px] cursor-pointer items-center gap-3 border-b-[0.5px] border-line px-4 py-2.5 last:border-b-0 active:bg-surface-muted',
              'has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-brand-primary',
            )}
          >
            <input type="radio" name={name} value={answer} checked={on} onChange={() => onChange(answer)} className="sr-only" />
            <span className="min-w-0 flex-1">
              <span className={cn('block text-body text-ink-1', on ? 'font-semibold' : 'font-normal')}>{copy.title}</span>
              <span className="mt-0.5 block text-secondary text-ink-2">{copy.help}</span>
            </span>
            <span aria-hidden className={cn('flex h-[22px] w-[22px] flex-none items-center justify-center rounded-full', on ? 'bg-brand-primary text-white' : 'border-2 border-ink-4')}>
              {on && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
            </span>
          </label>
        )
      })}
    </div>
  )
}
