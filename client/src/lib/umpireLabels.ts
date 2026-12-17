import { tEnums } from '@/i18n/ns/enums'
import { currentLanguage } from '@/i18n'

/**
 * Umpire level and language names in the interface language.
 *
 * Both are free text in the database (`profiles.umpire_level`,
 * `profiles.languages`) with a suggestion list in English, and are matched and
 * saved as stored. These translate the suggested values at the moment they are
 * shown; anything a member typed themselves is returned unchanged.
 */
const LEVEL_KEYS = {
  'fih world panel': 'fihWorldPanel',
  'fih international umpire': 'fihInternational',
  'continental panel': 'continentalPanel',
  'national panel': 'nationalPanel',
  national: 'national',
  regional: 'regional',
  club: 'club',
  learning: 'learning',
} as const

export function umpireLevelLabel(level: string | null | undefined): string | null {
  const raw = level?.trim()
  if (!raw) return null
  const key = LEVEL_KEYS[raw.toLowerCase() as keyof typeof LEVEL_KEYS]
  return key ? tEnums(`umpireLevel.${key}`) : raw
}

const LANGUAGE_CODES: Record<string, string> = {
  english: 'en', spanish: 'es', french: 'fr', german: 'de', dutch: 'nl', afrikaans: 'af', arabic: 'ar', bengali: 'bn', catalan: 'ca',
  czech: 'cs', danish: 'da', finnish: 'fi', greek: 'el', hebrew: 'he', hindi: 'hi', hungarian: 'hu', indonesian: 'id', italian: 'it',
  japanese: 'ja', korean: 'ko', malay: 'ms', norwegian: 'no', polish: 'pl', portuguese: 'pt', russian: 'ru', swedish: 'sv', thai: 'th',
  turkish: 'tr', ukrainian: 'uk', urdu: 'ur', vietnamese: 'vi', welsh: 'cy', 'chinese (mandarin)': 'zh', 'chinese (cantonese)': 'yue',
}

export function languageLabel(name: string): string {
  const code = LANGUAGE_CODES[name.trim().toLowerCase()]
  const language = currentLanguage()
  if (!code || language === 'en' || typeof Intl.DisplayNames !== 'function') return name
  try {
    const label = new Intl.DisplayNames([language], { type: 'language' }).of(code)
    return label && label !== code ? label.charAt(0).toUpperCase() + label.slice(1) : name
  } catch { return name }
}
