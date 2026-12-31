import { useLayoutEffect, useRef, type TextareaHTMLAttributes } from 'react'

/**
 * A text box as tall as its text, measured from the box itself, so nothing is
 * hidden with large text or long lines (counting characters per line hid the
 * end of a description at 360 with large text).
 */
export function AutoGrowTextarea({ minRows = 2, value, ...rest }: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'rows' | 'value'> & { minRows?: number; value: string }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const fit = () => { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px` }
    fit()
    // The width changes the wrapping (rotation, a wider window), and so the height.
    if (typeof ResizeObserver === 'undefined') return
    let width = el.clientWidth
    const observer = new ResizeObserver(() => { if (el.clientWidth !== width) { width = el.clientWidth; fit() } })
    observer.observe(el)
    return () => observer.disconnect()
  }, [value])
  return <textarea ref={ref} rows={minRows} value={value} {...rest} style={{ overflow: 'hidden', ...rest.style }} />
}
