import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useCommonT } from '@/i18n/ns/common'

/**
 * The one clear button of a search field, grey, on both platforms. The
 * WebView's own cancel button is hidden everywhere (globals.css), so a search
 * field without this one has no way to clear on Android or iOS. Absolute at
 * the right of a `relative` wrapper by default (give the input `pr-11 placeholder-shown:pr-3`, so an empty field keeps its whole width for the placeholder);
 * `inline` for a field laid out as a flex row. Shown only with text.
 */
export function SearchClearButton({ value, onClear, inline = false, className }: { value: string; onClear: () => void; inline?: boolean; className?: string }) {
  const t = useCommonT()
  if (!value) return null
  return (
    <button
      type="button"
      // Keep the field focused and the keyboard up: without this the tap
      // moves focus to the button and the keyboard closes.
      onMouseDown={(e) => e.preventDefault()}
      onPointerDown={(e) => e.preventDefault()}
      onClick={onClear}
      aria-label={t('searchField.clear')}
      className={cn(
        'flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-3',
        inline ? '-my-2.5 -mr-3' : 'absolute right-0 top-1/2 -translate-y-1/2',
        className,
      )}
    >
      <X className="h-4 w-4" aria-hidden="true" />
    </button>
  )
}
