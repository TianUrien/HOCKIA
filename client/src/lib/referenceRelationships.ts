import { isEnglish } from '@/i18n/format'
import { tMedia } from '@/i18n/ns/media'
import { humanizeToken } from '@/lib/identity'

/**
 * Every relationship a reference can store, with the key of its text. The
 * stored values stay English: they are saved on the reference.
 */
export const RELATIONSHIP_KEYS = {
  'Teammate': 'teammate',
  'Team Captain': 'teamCaptain',
  'Former Teammate': 'formerTeammate',
  'Former Captain': 'formerCaptain',
  'Head Coach': 'headCoach',
  'Assistant Coach': 'assistantCoach',
  'Former Coach': 'formerCoach',
  'Academy Coach': 'academyCoach',
  'Club': 'club',
  'Former Club': 'formerClub',
  'Match Umpire': 'matchUmpire',
  'Tournament Official': 'tournamentOfficial',
  'Athlete I Coached': 'athleteICoached',
  'Former Athlete': 'formerAthlete',
  'Mentee': 'mentee',
  'Player': 'player',
  'Assistant Coach I Worked With': 'assistantCoachIWorkedWith',
  'Colleague': 'colleague',
  'Fellow Coach': 'fellowCoach',
  'Former Colleague': 'formerColleague',
  'Club Director': 'clubDirector',
  'Club Member': 'clubMember',
  'Former Member': 'formerMember',
  'Club Captain': 'clubCaptain',
  'Club Coach': 'clubCoach',
  'Club Umpire': 'clubUmpire',
  'Tournament Umpire': 'tournamentUmpire',
  'Umpiring Partner': 'umpiringPartner',
  'Fellow Umpire': 'fellowUmpire',
  'Senior Umpire': 'seniorUmpire',
  'Umpire Mentor': 'umpireMentor',
  'Umpire Assessor': 'umpireAssessor',
  'Panel Colleague': 'panelColleague',
  'Coach at Matches I Officiated': 'coachAtMatchesIOfficiated',
  'Tournament Coach': 'tournamentCoach',
  'Development Panel Coach': 'developmentPanelCoach',
  'Opposing Coach': 'opposingCoach',
  'Home Club': 'homeClub',
  'Club I Regularly Officiated For': 'clubIRegularlyOfficiatedFor',
  'Tournament Host Club': 'tournamentHostClub',
  'Team Captain I Officiated': 'teamCaptainIOfficiated',
  'Senior National Player': 'seniorNationalPlayer',
  'Sponsor': 'sponsor',
  'Equipment Partner': 'equipmentPartner',
  'Clinic / Academy Host': 'clinicAcademyHost',
  'Mentor': 'mentor',
} as const

type StoredRelationship = keyof typeof RELATIONSHIP_KEYS

/** The words shown for each stored value. Built on each call so the text follows the interface language. */
export function relationshipLabels(): Record<string, string> {
  const out: Record<string, string> = {}
  for (const value of Object.keys(RELATIONSHIP_KEYS) as StoredRelationship[]) out[value] = tMedia(`references.relationship.${RELATIONSHIP_KEYS[value]}`)
  return out
}

/**
 * A stored relationship as a member reads it (fault 58: "Teammate" showed in
 * English inside the Spanish app). English keeps the stored words.
 */
export function relationshipText(value: string | null | undefined): string | null {
  if (!value) return null
  if (!isEnglish() && Object.prototype.hasOwnProperty.call(RELATIONSHIP_KEYS, value)) return tMedia(`references.relationship.${RELATIONSHIP_KEYS[value as StoredRelationship]}`)
  return humanizeToken(value)
}
