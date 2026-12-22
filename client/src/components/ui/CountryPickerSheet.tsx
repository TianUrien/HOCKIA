import { useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useCountries, type Country } from '@/hooks/useCountries'
import { searchCountries } from '@/lib/countrySearch'
import { BottomSheet } from '@/components/ui/BottomSheet'
import Flag from '@/components/Flag'
import { fieldInput } from '@/components/ui/fieldClasses'
import { countryLabel } from '@/i18n/countryNames'

interface CountryPickerSheetProps {
  open: boolean
  onClose: () => void
  title: string
  /** One line under the title saying why the country is asked. */
  body?: string
  searchLabel: string
  /** A pick is being saved: the rows wait. */
  busy?: boolean
  /** Shown as an alert when the last pick did not save. */
  problem?: string | null
  /** A country that cannot be picked again (the passport already on file). */
  excludeId?: number | null
  /** Each country with its flag: for a passport. A place someone is based in stays without. */
  withFlags?: boolean
  onPick: (country: Country) => void
}

/**
 * Search and pick one country: the sheet of the Home country card, shared
 * with the nationality card and the passport question on Apply (fault 57).
 * It never preselects or suggests a country.
 */
export function CountryPickerSheet({ open, onClose, title, body, searchLabel, busy = false, problem, excludeId, withFlags = false, onPick }: CountryPickerSheetProps) {
  const { countries } = useCountries()
  const [q, setQ] = useState('')
  const results = useMemo(() => searchCountries(countries, q).filter((c) => c.id !== excludeId).slice(0, 80), [countries, q, excludeId])
  const close = () => { setQ(''); onClose() }
  return (
    <BottomSheet open={open} onClose={close} ariaLabel={title}>
      <div className="px-5 pb-3 pt-1" data-testid="country-picker">
        <h2 className="text-title text-ink-1">{title}</h2>
        {body ? <p className="mt-1 text-row text-ink-2">{body}</p> : null}
        {problem ? <p className="mt-2 text-row text-ink-2" role="alert">{problem}</p> : null}
        <div className="relative mt-3">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" aria-hidden="true" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={searchLabel} aria-label={searchLabel} className={cn(fieldInput, 'pl-10')} />
        </div>
      </div>
      <ul className="max-h-[calc(var(--sheet-vh,1dvh)*50)] overflow-y-auto px-2 pb-3">
        {results.map((c) => (
          <li key={c.id}>
            <button type="button" disabled={busy} onClick={() => onPick(c)} className="flex h-12 w-full items-center gap-3 rounded-[12px] px-3 text-left text-body text-ink-1 active:bg-surface-muted">
              {withFlags ? <span className="flex w-6 shrink-0 justify-center" aria-hidden="true" data-testid="country-picker-flag"><Flag code={c.code} fallbackEmoji={c.flag_emoji} /></span> : null}
              {countryLabel(c.common_name || c.name)}
            </button>
          </li>
        ))}
      </ul>
    </BottomSheet>
  )
}
