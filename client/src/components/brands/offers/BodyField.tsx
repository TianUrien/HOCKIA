import { useLayoutEffect, useRef, type ReactNode, type TextareaHTMLAttributes } from 'react'
import { useBrandsT } from '@/i18n/ns/brands'
import { cn } from '@/lib/utils'
import { fieldInput } from '@/components/ui/fieldClasses'

const MOST_ROWS = 6

/**
 * The campaign's text: it grows with the words up to six rows, then scrolls.
 * It never cuts what the brand wrote. Over the limit (a camp's long text after
 * choosing "My brand or products") the counter and the message say so.
 */
export function BodyField({ value, max, note, className, ...rest }: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'maxLength'> & { value: string; max: number; /** The line under the box while it fits. */ note?: ReactNode }) {
  const t = useBrandsT()
  const ref = useRef<HTMLTextAreaElement>(null)
  const length = value.trim().length
  const over = length > max
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const fit = () => {
      const css = getComputedStyle(el)
      const edges = parseFloat(css.paddingTop) + parseFloat(css.paddingBottom)
      const most = parseFloat(css.lineHeight) * MOST_ROWS + edges
      // The page must not jump while the box is measured.
      const at = el.scrollTop
      el.style.height = 'auto'
      const height = el.scrollHeight
      if (height > 0 && most > 0) el.style.height = `${Math.min(height, most)}px`
      // Writing or pasting at the end: Safari kept showing the start.
      const atEnd = document.activeElement === el && el.selectionEnd === el.value.length
      el.scrollTop = atEnd ? el.scrollHeight : at
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [value])
  return (
    <>
      <textarea ref={ref} rows={3} value={value} aria-invalid={over || undefined} className={cn(fieldInput, 'h-auto resize-none py-3', className)} {...rest} />
      {over ? <p className="mt-1.5 text-caption text-status-danger" role="status" data-testid="body-too-long">{t('offers.missing.bodyTooLong', { max })}</p> : note}
      <p className={cn('mt-1 text-right text-caption', over ? 'text-status-danger' : 'text-ink-3')} data-testid="body-counter">{length}/{max}</p>
    </>
  )
}
