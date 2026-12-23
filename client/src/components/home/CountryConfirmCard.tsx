import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { MapPin } from 'lucide-react'
import { useAuthStore } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import { logger } from '@/lib/logger'
import { useCountries } from '@/hooks/useCountries'
import { guessCountry } from '@/lib/countryGuess'
import { countryForCode, fetchConnectionCountryCode } from '@/lib/connectionCountry'
import { Button } from '@/components/ui/Button'
import { CountryPickerSheet } from '@/components/ui/CountryPickerSheet'
import { useHomeT } from '@/i18n/ns/home'
import { countryLabel, placeText } from '@/i18n/countryNames'

const SNOOZE_DAYS = 14
const snoozeKey = (id: string) => `hockia-country-confirm-snooze-${id}`

function snoozed(id: string): boolean {
  try {
    const until = Number(localStorage.getItem(snoozeKey(id)) ?? 0)
    return until > Date.now()
  } catch {
    return false
  }
}

/**
 * Home card for members with no country on their profile (59% of members on
 * 2026-11-07): without one they never see opportunities, clubs or brand offers
 * picked by place. Proposes the country read from their location text, or,
 * when there is none, the country of their connection (2026-11-09); the
 * member confirms or picks another. Nothing is saved without the member
 * (founder ruling 2026-11-07).
 */
export function CountryConfirmCard() {
  const t = useHomeT()
  const profile = useAuthStore((s) => s.profile)
  const refreshProfile = useAuthStore((s) => s.refreshProfile)
  const { countries } = useCountries()
  const [hidden, setHidden] = useState(false)
  const [picking, setPicking] = useState(false)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)

  const eligible = Boolean(profile?.id) && profile?.base_country_id == null
    && ['player', 'coach', 'club', 'umpire'].includes(profile?.role ?? '')
  const textGuess = useMemo(() => (eligible ? guessCountry(profile?.base_location, countries) : null), [eligible, profile?.base_location, countries])
  // What the member wrote wins; the connection's country is the fallback hint.
  const connection = useQuery({
    queryKey: ['connection-country'],
    queryFn: () => fetchConnectionCountryCode(),
    enabled: eligible && !textGuess,
    staleTime: Infinity,
    retry: false,
  })
  const connectionGuess = useMemo(() => (textGuess ? null : countryForCode(connection.data ?? null, countries)), [textGuess, connection.data, countries])
  const guess = textGuess ?? connectionGuess

  if (!eligible || hidden || !profile || snoozed(profile.id)) return null

  const save = async (countryId: number) => {
    setSaving(true)
    setFailed(false)
    const { error } = await supabase.from('profiles').update({ base_country_id: countryId }).eq('id', profile.id)
    if (error) {
      logger.error('[CountryConfirmCard] save failed', error)
      setFailed(true)
      setSaving(false)
      return
    }
    setPicking(false)
    await refreshProfile()
    setHidden(true)
  }
  const later = () => {
    try { localStorage.setItem(snoozeKey(profile.id), String(Date.now() + SNOOZE_DAYS * 86_400_000)) } catch { /* private mode: hide for this visit only */ }
    setHidden(true)
  }
  const place = placeText(profile.base_location?.trim())

  return (
    <section className="mx-4 mt-3 rounded-[20px] border border-line bg-white p-4" aria-labelledby="country-confirm-title" data-testid="country-confirm">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-primary">
          <MapPin className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="country-confirm-title" className="text-body font-semibold text-ink-1">{t('countryConfirm.title')}</h2>
          <p className="mt-0.5 text-row text-ink-2">
            {place ? t('countryConfirm.bodyWithPlace', { place }) : connectionGuess ? t('countryConfirm.bodyWithGuess', { country: countryLabel(connectionGuess.common_name || connectionGuess.name) }) : t('countryConfirm.body')}
          </p>
        </div>
      </div>
      {failed ? <p className="mt-3 text-row text-ink-2" role="alert">{t('countryConfirm.saveFailed')}</p> : null}
      <div className="mt-3 flex flex-wrap gap-2">
        {guess ? (
          <Button size="small" loading={saving && !picking} onClick={() => void save(guess.id)} data-testid="country-confirm-yes">
            {t('countryConfirm.yes', { country: countryLabel(guess.common_name || guess.name) })}
          </Button>
        ) : null}
        <Button size="small" variant={guess ? 'secondary' : 'primary'} onClick={() => setPicking(true)} data-testid="country-confirm-choose">
          {guess ? t('countryConfirm.chooseAnother') : t('countryConfirm.choose')}
        </Button>
        <Button size="small" variant="tertiary" onClick={later} data-testid="country-confirm-later">{t('countryConfirm.notNow')}</Button>
      </div>

      <CountryPickerSheet
        open={picking}
        onClose={() => setPicking(false)}
        title={t('countryConfirm.sheetTitle')}
        searchLabel={t('countryConfirm.search')}
        busy={saving}
        onPick={(c) => void save(c.id)}
      />
    </section>
  )
}
