import { useState } from 'react'
import { Globe } from 'lucide-react'
import { useAuthStore } from '@/lib/auth'
import { nationalityAskDue, saveNationality, snoozeNationalityAsk } from '@/lib/passportOnFile'
import { Button } from '@/components/ui/Button'
import { CountryPickerSheet } from '@/components/ui/CountryPickerSheet'
import { useHomeT } from '@/i18n/ns/home'
import { countryLabel } from '@/i18n/countryNames'
import { useToastStore } from '@/lib/toast'

/**
 * Home card for players with no nationality (fault 57): clubs check the
 * passport for visas and permits, and opportunities that ask for an EU
 * passport cannot be judged without it. It never blocks the app and never
 * proposes a nationality: not from the location, the connection, the name
 * or the language. The member picks, or says "Not now" (14 days).
 */
export function NationalityCard() {
  const t = useHomeT()
  const profile = useAuthStore((s) => s.profile)
  const refreshProfile = useAuthStore((s) => s.refreshProfile)
  const addToast = useToastStore((s) => s.addToast)
  const [hidden, setHidden] = useState(false)
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  if (hidden || !profile || !nationalityAskDue(profile)) return null

  const later = () => { snoozeNationalityAsk(profile.id); setHidden(true) }

  return (
    <section className="mx-4 mt-3 rounded-[20px] border border-line bg-white p-4" aria-labelledby="nationality-ask-title" data-testid="nationality-ask">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-primary">
          <Globe className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="nationality-ask-title" className="text-body font-semibold text-ink-1">{t('nationalityAsk.title')}</h2>
          <p className="mt-0.5 text-row text-ink-2">{t('nationalityAsk.body')}</p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="small" onClick={() => setPicking(true)} data-testid="nationality-ask-add">{t('nationalityAsk.add')}</Button>
        <Button size="small" variant="tertiary" onClick={later} data-testid="nationality-ask-later">{t('nationalityAsk.notNow')}</Button>
      </div>
      <CountryPickerSheet
        open={picking}
        onClose={() => { setPicking(false); setFailed(false) }}
        title={t('nationalityAsk.title')}
        searchLabel={t('countryConfirm.search')}
        withFlags
        busy={busy}
        problem={failed ? t('countryConfirm.saveFailed') : null}
        onPick={(country) => {
          if (busy) return
          setBusy(true)
          setFailed(false)
          void saveNationality(profile.id, country, 'first').then(async (saved) => {
            if (saved) {
              setPicking(false)
              // One tap in a long list saves at once and the card goes: say what was saved.
              addToast(t('nationalityAsk.saved', { country: countryLabel(country.common_name || country.name) }), 'success')
              await refreshProfile()
              setHidden(true)
            } else setFailed(true)
            setBusy(false)
          })
        }}
      />
    </section>
  )
}
