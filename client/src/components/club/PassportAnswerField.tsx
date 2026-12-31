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
    <div role="radiogroup" aria-label={label} className={cn('flex flex-col gap-2', className)} data-testid="post-role-passport">
      {PASSPORT_ANSWERS.map((answer) => {
        const copy = passportAnswerCopy(answer)
        const on = value === answer
        return (
          <label
            key={answer}
            data-testid={`post-role-passport-${answer}`}
            className={cn(
              'flex min-h-[60px] cursor-pointer items-center gap-3 rounded-[12px] bg-surface-grouped px-4 py-2.5',
              'has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-primary',
              on ? 'ring-2 ring-ink-4' : 'ring-1 ring-transparent',
            )}
          >
            <input type="radio" name={name} value={answer} checked={on} onChange={() => onChange(answer)} className="sr-only" />
            <span aria-hidden className={cn('flex h-5 w-5 flex-none items-center justify-center rounded-full border-2', on ? 'border-brand-primary' : 'border-ink-4')}>
              {on && <span className="h-2.5 w-2.5 rounded-full bg-brand-primary" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className={cn('block text-body text-ink-1', on ? 'font-semibold' : 'font-normal')}>{copy.title}</span>
              <span className="block text-[13px] leading-[17px] text-ink-2">{copy.help}</span>
            </span>
          </label>
        )
      })}
    </div>
  )
}
