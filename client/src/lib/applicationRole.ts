import { tClub } from '@/i18n/ns/club'
import { getSpecializationLabel } from '@/lib/coachSpecializations'
import { categoriesToDisplay } from '@/lib/hockeyCategories'
import { positionLabel, roleLabel } from '@/lib/identity'

/**
 * Two roles in one profile (two-roles-spec, section 8b): what a club reads of
 * an application follows the KIND of the opportunity, never profiles.role.
 *
 * Two server reads feed this, both fenced on the server:
 *  - get_application_role_facts: one row per application sent with the SECOND
 *    role. `is_live` tells whether the person still has that role; when not,
 *    `facts` is the copy kept with the application.
 *  - get_profile_extra_roles: the second role of each person who shows one now.
 * An application with no row was sent with the main role: the profile is the
 * source, as before.
 */
export type PersonRole = 'player' | 'coach'
const isPersonRole = (v: unknown): v is PersonRole => v === 'player' || v === 'coach'

export interface RoleSide {
  role: PersonRole
  position: string | null
  secondaryPosition: string | null
  playingCategory: string | null
  coachSpecialization: string | null
  coachSpecializationCustom: string | null
  coachOtherSpecializations: string[]
  coachingCategories: string[] | null
  clubId: string | null
  clubName: string | null
  clubCrest: string | null
}

/** One application as the club reads it. */
export interface ApplicationRole {
  /** The side the application was sent with: the kind of the opportunity. */
  side: RoleSide
  /** Sent with the person's SECOND role (`side` is not the profile's own facts). */
  sentWithSecond: boolean
  /** False once the person removed that role: `side` is then the copy sent. */
  isLive: boolean
  /** Both roles show on the profile now: the main one, which always goes first. Null → no mark. */
  bothMainFirst: PersonRole | null
  /** The role the application was NOT sent with, when the profile shows it now. */
  other: RoleSide | null
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null)
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x) : [])

/** A side from the server's snake_case facts (either read). Null when the role is not one a person has. */
export function sideFromFacts(facts: unknown): RoleSide | null {
  if (!facts || typeof facts !== 'object') return null
  const f = facts as Record<string, unknown>
  if (!isPersonRole(f.role)) return null
  const categories = list(f.coaching_categories)
  return {
    role: f.role,
    position: str(f.position),
    secondaryPosition: str(f.secondary_position),
    playingCategory: str(f.playing_category),
    coachSpecialization: str(f.coach_specialization),
    coachSpecializationCustom: str(f.coach_specialization_custom),
    coachOtherSpecializations: list(f.coach_other_specializations),
    coachingCategories: categories.length ? categories : null,
    clubId: str(f.club_id),
    clubName: str(f.club_name),
    clubCrest: str(f.club_crest),
  }
}

/** The main role's side, from the profile row the screens already read. */
export interface MainRoleProfile {
  role: string | null
  position?: string | null
  secondary_position?: string | null
  playing_category?: string | null
  coach_specialization?: string | null
  coach_specialization_custom?: string | null
  coach_other_specializations?: string[] | null
  coaching_categories?: string[] | null
  current_world_club_id?: string | null
  current_club?: string | null
}
export function sideFromProfile(p: MainRoleProfile, club?: { name: string | null; crest: string | null } | null): RoleSide | null {
  if (!isPersonRole(p.role)) return null
  return {
    role: p.role,
    position: str(p.position),
    secondaryPosition: str(p.secondary_position),
    playingCategory: str(p.playing_category),
    coachSpecialization: str(p.coach_specialization),
    coachSpecializationCustom: str(p.coach_specialization_custom),
    coachOtherSpecializations: list(p.coach_other_specializations),
    coachingCategories: p.coaching_categories?.length ? p.coaching_categories : null,
    clubId: str(p.current_world_club_id),
    clubName: str(club?.name) ?? str(p.current_club),
    clubCrest: str(club?.crest),
  }
}

export interface ApplicationFactsRow { application_id: string; applied_as: string | null; is_live: boolean | null; facts: unknown }

/**
 * Join the reads for one application. Null when the applicant is not a person
 * with a role (a club or a brand can never apply, but the type allows it).
 */
export function applicationRole(args: {
  profile: MainRoleProfile
  profileClub?: { name: string | null; crest: string | null } | null
  /** The row of get_application_role_facts for this application, if any. */
  sent?: ApplicationFactsRow | null
  /** The person's row of get_profile_extra_roles, if any. */
  extra?: unknown
}): ApplicationRole | null {
  const main = sideFromProfile(args.profile, args.profileClub)
  if (!main) return null
  const sentSide = args.sent && isPersonRole(args.sent.applied_as) ? sideFromFacts({ ...(args.sent.facts as object), role: args.sent.applied_as }) : null
  if (sentSide && sentSide.role !== main.role) {
    const isLive = args.sent?.is_live === true
    return { side: sentSide, sentWithSecond: true, isLive, bothMainFirst: isLive ? main.role : null, other: isLive ? main : null }
  }
  const extra = sideFromFacts(args.extra)
  const other = extra && extra.role !== main.role ? extra : null
  return { side: main, sentWithSecond: false, isLive: true, bothMainFirst: other ? main.role : null, other }
}

/** "Coach & player" / "Player & coach": the short form, main role first. */
export function bothRolesShort(mainFirst: PersonRole): string {
  return mainFirst === 'coach' ? tClub('recruitingCopy.twoRoles.coachFirst') : tClub('recruitingCopy.twoRoles.playerFirst')
}

const positions = (s: RoleSide): string[] =>
  [s.position, s.secondaryPosition].filter((v, i, a): v is string => Boolean(v) && a.indexOf(v) === i).map((v) => positionLabel(v) ?? v)

/**
 * The line under the name, by the side applied with: positions for a player;
 * for a coach the specialization, then the categories ("Assistant coach,
 * Women's"). Never the bare role when a fact exists.
 */
export function sideLine(s: RoleSide): string {
  if (s.role === 'player') {
    const p = positions(s)
    return p.length ? p.join(', ') : roleLabel('player')
  }
  const spec = s.coachSpecialization ? getSpecializationLabel(s.coachSpecialization, s.coachSpecializationCustom) : null
  const categories = categoriesToDisplay(s.coachingCategories)
  const parts = [spec, categories].filter(Boolean)
  return parts.length ? parts.join(', ') : roleLabel('coach')
}

/** The tile "Their other role": value and detail. */
export function otherRoleTile(other: RoleSide): { label: string; value: string; detail: string | null } {
  const value = other.role === 'coach'
    ? (other.coachSpecialization ? getSpecializationLabel(other.coachSpecialization, other.coachSpecializationCustom) : roleLabel('coach'))
    : [roleLabel('player'), ...positions(other)].join(', ')
  const detail = other.clubName
    ? tClub(other.role === 'coach' ? 'recruitingCopy.twoRoles.coachesAt' : 'recruitingCopy.twoRoles.playsAt', { club: other.clubName })
    : null
  return { label: tClub('recruitingCopy.twoRoles.otherRole'), value, detail }
}
