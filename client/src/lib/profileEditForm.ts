import type { Profile } from '@/lib/supabase'
import { type SocialLinks, cleanSocialLinks, validateSocialLinks } from '@/lib/socialLinks'
import { tidyOtherSpecializations, type CoachSpecialization, type OtherSpecialization } from '@/lib/coachSpecializations'
import { type PlayingCategory, type CoachUmpireCategory, isValidPlayingCategory, isValidCategoryArray } from '@/lib/hockeyCategories'
import { tProfileEdit } from '@/i18n/ns/profileEdit'

/**
 * The data and rules of the full profile form, shared by its two faces: the
 * dialog (EditProfileModal) and the coach's and umpire's phone screen
 * (RoleProfileForm). Saving lives in EditProfileModal.
 */

export type UmpireSpec = 'outdoor' | 'indoor' | 'both' | ''

export type ProfileFormData = {
  full_name: string
  base_location: string
  base_city: string
  base_country_id: number | null
  location_selected: boolean
  nationality: string
  nationality_country_id: number | null
  nationality2_country_id: number | null
  date_of_birth: string
  position: string
  secondary_position: string
  // Phase 3 hockey categories. Player single-select; coach + umpire multi.
  playing_category: PlayingCategory | ''
  coaching_categories: CoachUmpireCategory[]
  umpiring_categories: CoachUmpireCategory[]
  current_club: string
  current_world_club_id: string | null
  year_founded: string
  womens_league_division: string
  mens_league_division: string
  womens_league_id: number | null
  mens_league_id: number | null
  world_region_id: number | null
  website: string
  contact_email: string
  contact_email_public: boolean
  club_bio: string
  club_history: string
  bio: string
  avatar_url: string
  avatar_full_url: string | null
  social_links: SocialLinks
  open_to_play: boolean
  open_to_coach: boolean
  open_to_opportunities: boolean
  // Matching Increment #3 — player specialist skill tags.
  specialist_skills: string[]
  // Matching Increment #2 — candidate intent ("Interested" lens). Stored
  // as '' when unset (mapped to null on save); arrays of countries.id.
  relocation_willingness: string
  relocation_countries_open: number[]
  relocation_countries_excluded: number[]
  level_target: string
  opportunity_preference: string
  available_from: string
  availability_duration: string
  brand_representation: string
  coach_specialization: CoachSpecialization | ''
  coach_specialization_custom: string
  /** Up to two more specialities; kept tidy (tidyOtherSpecializations). */
  coach_other_specializations: OtherSpecialization[]
  /** D2 key fact "Current role" ("Head coach, U21 women"), max 60. */
  coach_current_role: string
  // Phase 1A.4 (v5 plan): coach dual-mode flag. Toggled here for existing
  // coaches; new coaches set it on onboarding step 3.
  coach_recruits_for_team: boolean
  // Umpire-specific (only surfaced when role='umpire')
  umpire_level: string
  federation: string
  umpire_since: string
  officiating_specialization: UmpireSpec
  languages: string[]
  // Controlled value for the language chip input — see handleSubmit flush
  // in CompleteProfile.tsx for the blur-vs-submit race this avoids.
  pending_language: string
}

const getInitialContactEmail = (profile?: Profile | null): string => profile?.contact_email || ''

// Length limits — chosen to keep hero/header layouts from breaking and
// to discourage a Bio that's so long it overwhelms profile completeness
// signals. QA found a 526-char Full Name overflowed the hero card and a
// 10,000-char Bio still counted toward profile completeness without any
// warning.
export const FULL_NAME_MAX_LENGTH = 80
/** profiles_coach_current_role_length CHECK (20260928250000). */
export const COACH_CURRENT_ROLE_MAX = 60
export const BIO_MAX_LENGTH = 1500
// Year-founded bounds for clubs. 1850 predates organised field hockey
// clubs comfortably; the upper bound is the current year (no future
// founding dates). QA found "99999" saved + rendered as "Founded 99999".
export const CLUB_YEAR_MIN = 1850

/**
 * Lenient website validator. Users routinely omit the scheme
 * ("example.com"), so we prepend https:// before parsing. `new URL`
 * alone is too permissive — "https://not-a-url" parses fine with host
 * "not-a-url" — so we additionally require a dotted hostname (a TLD).
 */
function isValidWebsite(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed) return true // empty is allowed — the field is optional
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
  try {
    const url = new URL(candidate)
    return url.hostname.includes('.') && !url.hostname.startsWith('.') && !url.hostname.endsWith('.')
  } catch {
    return false
  }
}

export type FormField =
  | 'name' | 'bio' | 'secondPosition' | 'location' | 'yearFounded' | 'website' | 'clubBio' | 'clubHistory'
  | 'level' | 'federation' | 'specialization' | 'languages' | 'social'
/** What stops a save: the message, and the field it belongs to (the phone form shows it there). */
export interface FormError { field: FormField; message: string }

/** Checks the form before saving. Returns the first problem, or null. */
export function validateFormData(formData: ProfileFormData, role: string): FormError | null {
  // Universal required field. The name input is labelled "Club Name"
  // for clubs, so the error wording follows the role.
  if (!formData.full_name.trim()) {
    return { field: 'name', message: role === 'club' ? tProfileEdit('modalValidation.clubNameRequired') : tProfileEdit('modalValidation.fullNameRequired') }
  }
  if (formData.full_name.length > FULL_NAME_MAX_LENGTH) {
    return {
      field: 'name',
      message: role === 'club'
        ? tProfileEdit('modalValidation.clubNameTooLong', { max: FULL_NAME_MAX_LENGTH })
        : tProfileEdit('modalValidation.fullNameTooLong', { max: FULL_NAME_MAX_LENGTH }),
    }
  }
  if (formData.bio && formData.bio.length > BIO_MAX_LENGTH) {
    return { field: 'bio', message: tProfileEdit('modalValidation.bioTooLong', { max: BIO_MAX_LENGTH }) }
  }

  // Role-specific validation
  if (role === 'player' && formData.secondary_position && formData.secondary_position === formData.position) {
    return { field: 'secondPosition', message: tProfileEdit('modalValidation.samePositions') }
  }

  if ((role === 'player' || role === 'coach' || role === 'umpire') && !formData.base_location.trim()) {
    return { field: 'location', message: tProfileEdit('modalValidation.locationRequired') }
  }

  if (role === 'club' && !formData.base_location.trim()) {
    return { field: 'location', message: tProfileEdit('modalValidation.clubLocationRequired') }
  }

  if (role === 'club') {
    // Year founded — optional, but if present must be a plausible year.
    const yearText = formData.year_founded.trim()
    if (yearText) {
      const currentYear = new Date().getFullYear()
      const year = Number(yearText)
      if (!Number.isInteger(year) || year < CLUB_YEAR_MIN || year > currentYear) {
        return { field: 'yearFounded', message: tProfileEdit('modalValidation.yearFounded', { min: CLUB_YEAR_MIN, max: currentYear }) }
      }
    }
    if (!isValidWebsite(formData.website)) {
      return { field: 'website', message: tProfileEdit('modalValidation.website') }
    }
    if (formData.club_bio && formData.club_bio.length > BIO_MAX_LENGTH) {
      return { field: 'clubBio', message: tProfileEdit('modalValidation.clubBioTooLong', { max: BIO_MAX_LENGTH }) }
    }
    if (formData.club_history && formData.club_history.length > BIO_MAX_LENGTH) {
      return { field: 'clubHistory', message: tProfileEdit('modalValidation.clubHistoryTooLong', { max: BIO_MAX_LENGTH }) }
    }
  }

  if (role === 'umpire') {
    if (!formData.umpire_level.trim()) return { field: 'level', message: tProfileEdit('modalValidation.umpireLevelRequired') }
    if (!formData.federation.trim()) return { field: 'federation', message: tProfileEdit('modalValidation.federationRequired') }
    if (!formData.officiating_specialization) return { field: 'specialization', message: tProfileEdit('modalValidation.specializationRequired') }
    if (!formData.languages || formData.languages.length === 0) {
      return { field: 'languages', message: tProfileEdit('modalValidation.languageRequired') }
    }
  }

  const cleanedSocialLinks = cleanSocialLinks(formData.social_links)
  const socialLinksValidation = validateSocialLinks(cleanedSocialLinks)
  if (!socialLinksValidation.valid) {
    return { field: 'social', message: socialLinksValidation.error || tProfileEdit('modalValidation.socialInvalid') }
  }

  return null
}

export const buildInitialFormData = (profile?: Profile | null): ProfileFormData => ({
  full_name: profile?.full_name || '',
  base_location: profile?.base_location || '',
  base_city: profile?.base_city || '',
  base_country_id: profile?.base_country_id ?? null,
  location_selected: !!(profile?.base_city && profile?.base_country_id),
  nationality: profile?.nationality || '',
  nationality_country_id: profile?.nationality_country_id ?? null,
  nationality2_country_id: profile?.nationality2_country_id ?? null,
  date_of_birth: profile?.date_of_birth || '',
  position: profile?.position || '',
  secondary_position: profile?.secondary_position || '',
  playing_category: isValidPlayingCategory(profile?.playing_category) ? profile.playing_category : '',
  coaching_categories: isValidCategoryArray(profile?.coaching_categories)
    ? ((profile?.coaching_categories ?? []) as CoachUmpireCategory[])
    : [],
  umpiring_categories: isValidCategoryArray(profile?.umpiring_categories)
    ? ((profile?.umpiring_categories ?? []) as CoachUmpireCategory[])
    : [],
  current_club: profile?.current_club || '',
  current_world_club_id: profile?.current_world_club_id ?? null,
  year_founded: profile?.year_founded?.toString() || '',
  womens_league_division: profile?.womens_league_division || '',
  mens_league_division: profile?.mens_league_division || '',
  womens_league_id: profile?.womens_league_id ?? null,
  mens_league_id: profile?.mens_league_id ?? null,
  world_region_id: profile?.world_region_id ?? null,
  website: profile?.website || '',
  contact_email: getInitialContactEmail(profile),
  contact_email_public: Boolean(profile?.contact_email_public),
  club_bio: profile?.club_bio || '',
  club_history: profile?.club_history || '',
  bio: profile?.bio || '',
  avatar_url: profile?.avatar_url || '',
  avatar_full_url: profile?.avatar_full_url ?? null,
  social_links: (profile?.social_links as SocialLinks) || {},
  open_to_play: Boolean(profile?.open_to_play),
  open_to_coach: Boolean(profile?.open_to_coach),
  open_to_opportunities: Boolean(profile?.open_to_opportunities),
  specialist_skills: profile?.specialist_skills ?? [],
  relocation_willingness: profile?.relocation_willingness ?? '',
  relocation_countries_open: profile?.relocation_countries_open ?? [],
  relocation_countries_excluded: profile?.relocation_countries_excluded ?? [],
  level_target: profile?.level_target ?? '',
  opportunity_preference: profile?.opportunity_preference ?? '',
  available_from: profile?.available_from ?? '',
  availability_duration: profile?.availability_duration ?? '',
  brand_representation: profile?.brand_representation || '',
  coach_specialization: (profile?.coach_specialization as CoachSpecialization) || '',
  coach_specialization_custom: profile?.coach_specialization_custom || '',
  coach_other_specializations: tidyOtherSpecializations(profile?.coach_specialization, profile?.coach_other_specializations),
  coach_current_role: profile?.coach_current_role ?? '',
  coach_recruits_for_team: Boolean(profile?.coach_recruits_for_team),
  umpire_level: profile?.umpire_level ?? '',
  federation: profile?.federation ?? '',
  umpire_since: profile?.umpire_since?.toString() ?? '',
  officiating_specialization: (profile?.officiating_specialization as UmpireSpec) ?? '',
  languages: profile?.languages ?? [],
  pending_language: '',
})

// Candidate-intent option sets (Matching Increment #2 — Interested lens).
// Labels live in the profileEdit catalog (modalIntent.*), read at render.
export const RELOCATION_OPTIONS = [
  { value: 'relocate' },
  { value: 'home_only' },
  { value: 'open_to_discuss' },
] as const
export const LEVEL_TARGET_OPTIONS = [
  { value: 'top' },
  { value: 'competitive' },
  { value: 'development' },
  { value: 'any' },
] as const
export const OPPORTUNITY_PREF_OPTIONS = [
  { value: 'paid' },
  { value: 'development' },
  { value: 'either' },
] as const
export const AVAILABILITY_DURATION_OPTIONS = [
  { value: 'full_season' },
  { value: 'half_season' },
  { value: 'short_term' },
  { value: 'flexible' },
] as const
