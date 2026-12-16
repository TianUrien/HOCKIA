import type { InputHTMLAttributes } from 'react'
import { cn } from '@/lib/utils'
import { useCommonT } from '@/i18n/ns/common'

interface DateInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value'> {
  type?: 'date' | 'month'
  value: string
  /** Side padding of the hint: the same as the field's own. */
  hintClassName?: string
}

/**
 * A date or month field that says what it is while empty. Phones draw an empty
 * one as a blank box (desktop browsers write dd/mm/yyyy in it themselves), so
 * on touch screens "Choose date" or "Choose month" sits where the value goes.
 * The field keeps its own label; the hint is for the eye only.
 */
export function DateInput({ type = 'date', value, className, hintClassName = 'px-4', ...props }: DateInputProps) {
  const t = useCommonT()
  return (
    <div className="relative min-w-0 flex-1">
      <input {...props} type={type} value={value} className={cn(className, !value && '[@media(pointer:coarse)]:text-transparent')} />
      {!value && (
        <span aria-hidden="true" data-testid="date-hint" className={cn('pointer-events-none absolute inset-y-0 left-0 right-0 hidden items-center truncate text-[16px] text-ink-3 [@media(pointer:coarse)]:flex', hintClassName)}>
          {type === 'month' ? t('dateField.chooseMonth') : t('dateField.chooseDate')}
        </span>
      )}
    </div>
  )
}
