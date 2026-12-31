import type { KeyFact } from '@/lib/keyFacts'
import { useProfileT } from '@/i18n/ns/profile'
import { FactTile } from './ProfileSections'

/**
 * A coach's other specializations on the profile (design 2026-12-30). The
 * main one is already in the hero line, so this tile shows only when there
 * are more: "Head coach" with "Also: goalkeepers, youth" under it. Full
 * width, so two long names fit on its two lines. Owner and visitors.
 */
export function OtherSpecializationsTile({ fact }: { fact: KeyFact | undefined }) {
  const t = useProfileT()
  if (!fact || fact.missing || !fact.detail) return null
  return (
    <div data-testid="profile-other-specializations">
      <FactTile full label={t('playerProfileV2.overview.specialization')} value={fact.value} detail={fact.detail} />
    </div>
  )
}
