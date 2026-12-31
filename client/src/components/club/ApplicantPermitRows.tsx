import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { useCountries } from '@/hooks/useCountries'
import { permitUntil } from '@/lib/visaAsk'
import { workPermitStatus, workPermitTypeLabel, type WorkPermitRow } from '@/lib/workPermits'
import { countryLabel } from '@/i18n/countryNames'

/**
 * The applicant's visas and permits that are valid today, as rows under
 * Passport on the club's review screen (design 2026-12-30). Players only:
 * the table holds players' permits, and row security lets a club or a
 * recruiting coach read them for a visible player. Nothing is shown for
 * somebody without one, while loading, or if they cannot be read: a missing
 * row never reads as "no visa".
 */
export function ApplicantPermitRows({ playerId }: { playerId: string }) {
  const { countries } = useCountries()
  const [permits, setPermits] = useState<WorkPermitRow[]>([])
  useEffect(() => {
    let cancelled = false
    setPermits([])
    void (async () => {
      try {
        const { data, error } = await supabase
          .from('player_work_permits')
          .select('id, player_id, country_id, type, valid_from, expires_on, created_at, updated_at')
          .eq('player_id', playerId)
          .order('expires_on', { ascending: true, nullsFirst: false })
        if (cancelled || error || !Array.isArray(data)) return
        const today = new Date()
        setPermits((data as WorkPermitRow[]).filter((p) => ['valid', 'expiring_soon'].includes(workPermitStatus(p.valid_from, p.expires_on, today))))
      } catch {
        // Not readable here: show nothing.
      }
    })()
    return () => { cancelled = true }
  }, [playerId])

  return (
    <>
      {permits.map((permit) => {
        const country = countries.find((c) => c.id === permit.country_id)
        // "Visa" is the label; the value is the country and until when, as on the profile.
        const value = [
          country ? [country.flag_emoji, countryLabel(country.common_name || country.name)].filter(Boolean).join(' ') : null,
          permitUntil(permit),
        ].filter(Boolean).join(', ')
        return <FactRow key={permit.id} label={workPermitTypeLabel(permit.type)} value={value} wrap testId="applicant-permit-row" />
      })}
    </>
  )
}

/**
 * One row of the facts card on the club's review screen. Rows are siblings
 * inside the card; each draws the hairline above itself unless it is the
 * first child, so any of them can be missing without a stray line.
 * `wrap`: two lines when the value does not fit (a visa's country and end
 * date at 360 with large text); the short facts stay on one line.
 */
export function FactRow({ label, value, wrap = false, testId }: { label: string; value: string; wrap?: boolean; testId?: string }) {
  return (
    <div className="[&:not(:first-child)>[data-hairline]]:block" data-testid={testId}>
      <div data-hairline className="ml-3.5 hidden h-[0.5px] bg-line" />
      <div className={wrap ? 'flex min-h-[46px] items-center justify-between gap-3 px-3.5 py-2' : 'flex h-[46px] items-center justify-between gap-3 px-3.5'}>
        <span className={wrap ? 'shrink-0 text-row text-ink-2' : 'text-row text-ink-2'}>{label}</span>
        <span className={wrap ? 'min-w-0 break-words text-right text-row font-medium text-ink-1' : 'min-w-0 truncate text-row font-medium text-ink-1'}>{value}</span>
      </div>
    </div>
  )
}
