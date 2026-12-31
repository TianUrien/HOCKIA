import { otherSpecializationShortLabel, tidyOtherSpecializations } from '@/lib/coachSpecializations'
import { intlLocale } from '@/i18n/format'
import { useProfileT } from '@/i18n/ns/profile'
import { FactTile } from './ProfileSections'

/**
 * A coach's other specializations on the profile (design 2026-12-31). The
 * main one is already in the hero line, so this tile says only what is new:
 * "Other specializations", "Goalkeepers, youth". Nothing when there are none.
 * Full width, so two long names fit. Owner and visitors.
 */
export function OtherSpecializationsTile({ main, others }: { main: string | null | undefined; others: unknown }) {
  const t = useProfileT()
  const names = tidyOtherSpecializations(main, others).map(otherSpecializationShortLabel)
  if (names.length === 0) return null
  // One name keeps its capital; the second one follows a comma: "Goalkeepers, youth".
  const value = names.map((n, i) => (i === 0 ? n : n.toLocaleLowerCase(intlLocale()))).join(', ')
  return (
    <div data-testid="profile-other-specializations">
      <FactTile full label={t('playerProfileV2.overview.otherSpecializations', { count: names.length })} value={value} />
    </div>
  )
}
