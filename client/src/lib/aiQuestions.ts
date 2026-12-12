import { tHockiaAi } from '@/i18n/ns/hockiaAi'
import { COACH_POSITIONS, PAY_OPTIONS, PLAYER_POSITIONS, durationLabel, teamsFor, type PostRoleDraft } from '@/lib/postRole'
import { OFFER_ROLES, type OfferFields } from '@/lib/brandOffers'
import { placeMode } from '@/lib/campaignSteps'

/**
 * Hockia AI asks (Create with Hockia AI, slice 7, exports 8 and 9; founder
 * decision 4): after a draft, at most three questions, one at a time, each
 * with one-tap chips and "Skip". Required fields first; of the optional ones
 * only start and length, pay, and housing or flights. Never what the profile
 * already says (the club's location), never an invented option: every chip is
 * a value the form already offers. Worked out from the draft itself, so asking
 * costs no model call; a typed answer goes through the revise mode.
 */
export interface AiQuestion<K extends string = string> {
  key: K
  text: string
  options: { value: string; label: string }[]
}

export const MAX_QUESTIONS = 3
const LENGTHS = ['3 months', '6 months', 'Full season', 'Permanent']

export type RoleQuestionKey = 'position' | 'team' | 'pay' | 'length' | 'travel'

/** `all` lists every open question (to tell whether one is still open); the screen asks the first three. */
export function roleQuestions(d: PostRoleDraft, all = false): AiQuestion<RoleQuestionKey>[] {
  const player = d.type === 'player'
  const out: AiQuestion<RoleQuestionKey>[] = []
  if (!d.position) out.push({ key: 'position', text: tHockiaAi(player ? 'questions.position' : 'questions.coachRole'), options: (player ? PLAYER_POSITIONS : COACH_POSITIONS).map((o) => ({ value: o.value, label: o.label })) })
  if (!d.gender) out.push({ key: 'team', text: tHockiaAi('questions.team'), options: teamsFor(d.type).map((o) => ({ value: o.value, label: o.label })) })
  if (!d.pay) out.push({ key: 'pay', text: tHockiaAi('questions.pay'), options: PAY_OPTIONS.map((o) => ({ value: o.value, label: o.label })) })
  if (!d.duration) out.push({ key: 'length', text: tHockiaAi('questions.length'), options: LENGTHS.map((v) => ({ value: v, label: durationLabel(v) })) })
  if (!d.benefits.includes('housing') && !d.benefits.includes('flights')) {
    out.push({ key: 'travel', text: tHockiaAi('questions.travel'), options: [
      { value: 'housing', label: tHockiaAi('questions.housing') },
      { value: 'flights', label: tHockiaAi('questions.flights') },
      { value: 'both', label: tHockiaAi('questions.both') },
      { value: 'neither', label: tHockiaAi('questions.neither') },
    ] })
  }
  return all ? out : out.slice(0, MAX_QUESTIONS)
}

/** The draft after a chip. Unknown values leave it as it was. */
export function answerRole(d: PostRoleDraft, key: RoleQuestionKey, value: string): PostRoleDraft {
  switch (key) {
    case 'position': return { ...d, position: value as PostRoleDraft['position'] }
    case 'team': return { ...d, gender: value as PostRoleDraft['gender'] }
    case 'pay': return { ...d, pay: value as PostRoleDraft['pay'] }
    case 'length': return { ...d, duration: value }
    case 'travel': {
      const add = value === 'both' ? ['housing', 'flights'] : value === 'housing' || value === 'flights' ? [value] : []
      return { ...d, benefits: [...new Set([...d.benefits, ...add])] }
    }
  }
}

/**
 * What revise is told for a typed answer: the question and the answer, and to
 * use all of it (a "How long is it?" answer can also give the start date).
 */
export function answerInstruction(question: string, answer: string): string {
  return `The member answers "${question}": ${answer}. Set every field this answer gives, such as both the start date and the length.`
}

export type CampaignQuestionKey = 'who' | 'where'

/**
 * "Where do they live?" is asked while the draft reaches everyone by default
 * and the brand has a country to narrow to; "Who is it for?" while no role is set.
 */
export function campaignQuestions(f: OfferFields, brandCountryId: number | null): AiQuestion<CampaignQuestionKey>[] {
  const out: AiQuestion<CampaignQuestionKey>[] = []
  if (f.objective !== 'ambassador' && f.roles.length === 0) {
    out.push({ key: 'who', text: tHockiaAi('questions.who'), options: [...OFFER_ROLES.map((r) => ({ value: r.value as string, label: r.label })), { value: 'all', label: tHockiaAi('questions.everyone') }] })
  }
  if (brandCountryId != null && placeMode(f, brandCountryId) === 'everywhere') {
    out.push({ key: 'where', text: tHockiaAi('questions.where'), options: [
      { value: 'everywhere', label: tHockiaAi('questions.everywhere') },
      { value: 'my_country', label: tHockiaAi('questions.myCountry') },
      { value: 'choose', label: tHockiaAi('questions.chooseCountries') },
    ] })
  }
  return out.slice(0, MAX_QUESTIONS)
}

/** The fields of a revised opportunity draft an answer can use (AiRoleDraft's shape). */
interface RoleAnswerSource { type: string; position: string | null; team: string | null; pay: string | null; duration: string | null; startDate: string | null; package: string[] }

/**
 * A typed answer goes through revise, which returns a whole draft; only the
 * asked field is taken from it, so the answer never overwrites what the club
 * set through Edit (UX 2026-12-12). Null when it gave that field nothing new.
 */
export function takeRoleAnswer(d: PostRoleDraft, key: RoleQuestionKey, ai: RoleAnswerSource): PostRoleDraft | null {
  switch (key) {
    case 'position': {
      const ok = ai.type === d.type && (d.type === 'player' ? PLAYER_POSITIONS : COACH_POSITIONS).some((o) => o.value === ai.position)
      return ok && ai.position !== d.position ? { ...d, position: ai.position as PostRoleDraft['position'] } : null
    }
    case 'team':
      return ai.team && ai.team !== d.gender && teamsFor(d.type).some((o) => o.value === ai.team) ? { ...d, gender: ai.team as PostRoleDraft['gender'] } : null
    case 'pay':
      return ai.pay && ai.pay !== d.pay && PAY_OPTIONS.some((o) => o.value === ai.pay) ? { ...d, pay: ai.pay as PostRoleDraft['pay'] } : null
    case 'length': {
      const duration = ai.duration && ai.duration !== d.duration ? ai.duration : null
      const startDate = ai.startDate && ai.startDate !== d.startDate ? ai.startDate : null
      return duration || startDate ? { ...d, duration: duration ?? d.duration, startDate: startDate ?? d.startDate } : null
    }
    case 'travel': {
      const add = ai.package.filter((k) => (k === 'housing' || k === 'flights') && !d.benefits.includes(k))
      return add.length ? { ...d, benefits: [...d.benefits, ...add] } : null
    }
  }
}

/** The campaign counterpart: who → roles; where → the place, only when the answer moved it. */
export function takeCampaignAnswer(f: OfferFields, key: CampaignQuestionKey, d: { roles: string[]; place: 'everywhere' | 'my_country' }, sentPlace: 'everywhere' | 'my_country', brandCountryId: number | null): OfferFields | null {
  if (key === 'who') {
    const roles = d.roles.filter((r) => OFFER_ROLES.some((o) => o.value === r)) as OfferFields['roles']
    return roles.length && [...roles].sort().join() !== [...f.roles].sort().join() ? { ...f, roles } : null
  }
  if (d.place === sentPlace) return null
  const own = d.place === 'my_country' && brandCountryId != null
  return { ...f, everywhere: !own, country_ids: own ? [brandCountryId] : [], regions: [] }
}
