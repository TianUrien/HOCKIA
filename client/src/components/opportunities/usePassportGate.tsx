import { useState, type ReactNode } from 'react'
import { useAuthStore } from '@/lib/auth'
import { hasNoNationality, nextPassportSlot, saveNationality } from '@/lib/passportOnFile'
import { CountryPickerSheet } from '@/components/ui/CountryPickerSheet'
import { useOpportunitiesT } from '@/i18n/ns/opportunities'

interface PassportGate {
  /** The opportunity asks for an EU passport and the member has none on file: ask before anything is sent. */
  missing: boolean
  /** One passport on file and room for a second ("Add another passport"). */
  canAddAnother: boolean
  /** Opens the picker for the passport still missing. */
  ask: () => void
  /** Render once, next to the apply surface. */
  sheet: ReactNode
}

/**
 * Applying where an EU passport is required with no nationality on file
 * (fault 57): the picker opens before anything is sent. The pick is saved to
 * the profile and the apply surface re-reads eligibility; nothing is sent by
 * itself, and closing the picker changes nothing.
 */
export function usePassportGate(vacancy: { eu_passport_required?: boolean | null } | null | undefined): PassportGate {
  const t = useOpportunitiesT()
  const profile = useAuthStore((s) => s.profile)
  const refreshProfile = useAuthStore((s) => s.refreshProfile)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const slot = nextPassportSlot(profile)
  const asksEu = vacancy?.eu_passport_required === true

  const sheet = (
    <CountryPickerSheet
      open={open && slot !== null}
      onClose={() => { setOpen(false); setFailed(false) }}
      title={t('apply.passportGate.title')}
      body={t('apply.passportGate.body')}
      searchLabel={t('apply.passportGate.search')}
      withFlags
      busy={busy}
      problem={failed ? t('apply.passportGate.saveFailed') : null}
      excludeId={slot === 'second' ? profile?.nationality_country_id : null}
      onPick={(country) => {
        if (!profile || !slot || busy) return
        setBusy(true)
        setFailed(false)
        void saveNationality(profile.id, country, slot).then(async (saved) => {
          if (saved) { await refreshProfile(); setOpen(false) } else setFailed(true)
          setBusy(false)
        })
      }}
    />
  )
  return {
    missing: asksEu && hasNoNationality(profile),
    canAddAnother: asksEu && slot === 'second',
    ask: () => setOpen(true),
    sheet,
  }
}
