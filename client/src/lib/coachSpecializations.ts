/** Coach specialization types and display helpers. */
import { withLazyText } from '@/lib/opportunityLazyText'
import { tEnums } from '@/i18n/ns/enums'

export type CoachSpecialization =
  | 'head_coach'
  | 'assistant_coach'
  | 'goalkeeper_coach'
  | 'youth_coach'
  | 'strength_conditioning'
  | 'performance_analyst'
  | 'sports_scientist'
  | 'other'

export interface CoachSpecializationOption {
  value: CoachSpecialization
  label: string
  description: string
}

/** Labels in sentence case (design audit A6, 2026-10-21). Text follows the interface language. */
export const COACH_SPECIALIZATIONS: CoachSpecializationOption[] = [
  withLazyText({ value: 'head_coach' as const }, { label: () => tEnums('coachSpecializationOption.head_coach.label'), description: () => tEnums('coachSpecializationOption.head_coach.description') }),
  withLazyText({ value: 'assistant_coach' as const }, { label: () => tEnums('coachSpecializationOption.assistant_coach.label'), description: () => tEnums('coachSpecializationOption.assistant_coach.description') }),
  withLazyText({ value: 'goalkeeper_coach' as const }, { label: () => tEnums('coachSpecializationOption.goalkeeper_coach.label'), description: () => tEnums('coachSpecializationOption.goalkeeper_coach.description') }),
  withLazyText({ value: 'youth_coach' as const }, { label: () => tEnums('coachSpecializationOption.youth_coach.label'), description: () => tEnums('coachSpecializationOption.youth_coach.description') }),
  withLazyText({ value: 'strength_conditioning' as const }, { label: () => tEnums('coachSpecializationOption.strength_conditioning.label'), description: () => tEnums('coachSpecializationOption.strength_conditioning.description') }),
  withLazyText({ value: 'performance_analyst' as const }, { label: () => tEnums('coachSpecializationOption.performance_analyst.label'), description: () => tEnums('coachSpecializationOption.performance_analyst.description') }),
  withLazyText({ value: 'sports_scientist' as const }, { label: () => tEnums('coachSpecializationOption.sports_scientist.label'), description: () => tEnums('coachSpecializationOption.sports_scientist.description') }),
  withLazyText({ value: 'other' as const }, { label: () => tEnums('coachSpecializationOption.other.label'), description: () => tEnums('coachSpecializationOption.other.description') }),
]

/** Returns the display label for a specialization key, or the custom title for 'other'. */
export function getSpecializationLabel(
  specialization: string | null | undefined,
  customTitle?: string | null
): string {
  if (!specialization) return tEnums('coachSpecializationOption.fallback')
  if (specialization === 'other' && customTitle) return customTitle
  const option = COACH_SPECIALIZATIONS.find(s => s.value === specialization)
  return option?.label ?? tEnums('coachSpecializationOption.fallback')
}

/**
 * A coach's other specialities (design 2026-12-30): up to two more, shown on
 * the profile after the main one. Known values only, never the main one nor
 * 'other'. This is also the order they are shown and stored in, whatever
 * order they were picked in (the database trigger keeps the same order).
 */
export const OTHER_SPECIALIZATION_VALUES = [
  'head_coach', 'assistant_coach', 'goalkeeper_coach', 'youth_coach',
  'strength_conditioning', 'performance_analyst', 'sports_scientist',
] as const satisfies readonly CoachSpecialization[]
export type OtherSpecialization = (typeof OTHER_SPECIALIZATION_VALUES)[number]
export const MAX_OTHER_SPECIALIZATIONS = 2

/**
 * The list as it may be saved and shown: known values, without the main one,
 * no repeats, in the fixed order, two at most; empty when there is no main
 * one. Anything else (an old draft, a row read before the column existed) is
 * read as an empty list.
 */
export function tidyOtherSpecializations(main: string | null | undefined, list: unknown): OtherSpecialization[] {
  if (!main || !Array.isArray(list)) return []
  return OTHER_SPECIALIZATION_VALUES.filter((v) => v !== main && list.includes(v)).slice(0, MAX_OTHER_SPECIALIZATIONS)
}

/** The short name on a chip: "Goalkeepers", "Youth". */
export function otherSpecializationShortLabel(value: OtherSpecialization): string {
  return tEnums(`coachSpecializationShort.${value}`)
}

/** "goalkeepers, youth" for the profile's second line, or null when there are none. */
export function otherSpecializationsList(main: string | null | undefined, list: unknown, locale?: string): string | null {
  const names = tidyOtherSpecializations(main, list).map((v) => otherSpecializationShortLabel(v).toLocaleLowerCase(locale))
  return names.length ? names.join(', ') : null
}
