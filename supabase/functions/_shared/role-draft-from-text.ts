// Club speed CS1–CS2 · "Start with Hockia AI" (Figma 05 204:892 / 204:981).
// The club writes one sentence; the model fills the structured fields of
// Post a role steps 1–3 through a forced tool call, and everything it returns
// is checked here against the same vocabularies the form offers. Anything
// unknown is dropped (left "Not set"), never guessed. Location is drafted only
// when the club's words name a city ("in London"); otherwise the form keeps
// the club profile's city. Kept in _shared so the deno test suite covers it.

export const PLAYER_POSITIONS = ['goalkeeper', 'defender', 'midfielder', 'forward'] as const
export const COACH_POSITIONS = [
  'head_coach', 'assistant_coach', 'youth_coach', 'goalkeeper_coach',
  'strength_conditioning', 'performance_analyst', 'sports_scientist', 'other_coach',
] as const
export const PLAYER_TEAMS = ['Men', 'Women', 'Mixed'] as const
export const COACH_TEAMS = ['Men', 'Women', 'Mixed', 'Boys', 'Girls'] as const
export const LEVELS = ['competitive', 'high_performance', 'elite'] as const
export const PAY = ['paid', 'unpaid_development', 'either'] as const
export const PACKAGE = ['housing', 'flights', 'insurance', 'job', 'car', 'visa', 'bonuses', 'equipment'] as const
// Mirrors client/src/lib/postRole.ts SKILLS; sweeper_keeper is goalkeeper-only.
export const SKILLS = [
  'drag_flicker', 'penalty_corner', 'defensive_leader', 'target_forward', 'pressing', 'playmaker', 'indoor', 'sweeper_keeper',
] as const
export const DURATIONS = [
  '1 month', ...Array.from({ length: 11 }, (_, i) => `${i + 2} months`), 'Full season', 'Permanent',
] as const

/** As long as the description itself: words that fit there are never cut here (a coach lost text at 500, 2026-12-30). */
export const TEXT_MAX = 2000
export const TITLE_MAX = 120
export const DESCRIPTION_MAX = 2000
export const PLACE_MAX = 80

/**
 * The passport answer of an opportunity (20270121100000). The form has three:
 * any (null here), an EU passport or a visa, an EU passport only.
 */
export const PASSPORT_ANSWERS = ['eu_only', 'eu_or_visa'] as const
export type PassportAnswer = (typeof PASSPORT_ANSWERS)[number] | null

/**
 * The two booleans the app keeps, from a model answer or from the draft the app
 * sent. `passport` is the tool's field; `eu_passport` is how older answers and
 * installed apps say "EU passport only".
 */
export function passportFields(r: Record<string, unknown>): { euPassport: boolean; visaOk: boolean } {
  const answer = (PASSPORT_ANSWERS as readonly unknown[]).includes(r.passport) ? (r.passport as PassportAnswer) : null
  const euPassport = answer === 'eu_only' || (answer === null && r.eu_passport === true)
  return { euPassport, visaOk: !euPassport && answer === 'eu_or_visa' }
}
export const passportAnswerOf = (d: { euPassport: boolean; visaOk: boolean }): PassportAnswer => (d.euPassport ? 'eu_only' : d.visaOk ? 'eu_or_visa' : null)

export interface RoleDraftFromText {
  type: 'player' | 'coach'
  position: string | null
  team: string | null
  title: string
  level: string | null
  skills: string[]
  startDate: string | null
  duration: string | null
  pay: string | null
  package: string[]
  euPassport: boolean
  /** "EU passport or a visa to work": shown, never enforced. Never true with euPassport. */
  visaOk: boolean
  description: string
  /** Where the opportunity is, only when the club named a city. */
  city: string | null
  country: string | null
}

/** The forced tool the model fills. Enums mirror the form; every field may be null. */
export const ROLE_DRAFT_TOOL = {
  name: 'fill_role',
  description: 'Fill the Post a role form from what the club wrote. Use null for anything the club did not say.',
  input_schema: {
    type: 'object',
    properties: {
      type: { type: 'string', enum: ['player', 'coach'], description: 'player unless the club is looking for a coach or staff member' },
      position: { type: ['string', 'null'], enum: [...PLAYER_POSITIONS, ...COACH_POSITIONS, null], description: 'Player line (a left back is a defender) or the coaching role' },
      team: { type: ['string', 'null'], enum: [...COACH_TEAMS, null], description: 'Men, Women, Mixed; Boys or Girls only for a coach role' },
      title: { type: ['string', 'null'], description: 'Short role title in the club\'s words, e.g. "Left back" or "Head coach, women\'s 1st team". No club name.' },
      level: { type: ['string', 'null'], enum: [...LEVELS, null] },
      skills: { type: 'array', items: { type: 'string', enum: [...SKILLS] } },
      start_date: { type: ['string', 'null'], description: 'YYYY-MM-DD. A month alone means its 1st day, in the future.' },
      duration: { type: ['string', 'null'], enum: [...DURATIONS, null] },
      pay: { type: ['string', 'null'], enum: [...PAY, null] },
      package: { type: 'array', items: { type: 'string', enum: [...PACKAGE] }, description: 'Only what the club says it gives. "bonuses" is extra money for results, never a course, a trip or work paid apart. "job" is work outside the team. What fits none of these goes in the description only.' },
      passport: { type: ['string', 'null'], enum: [...PASSPORT_ANSWERS, null], description: '"eu_only" when the club takes only people with an EU passport. "eu_or_visa" when an EU passport or something else that lets the person work or stay is accepted (a visa, a student visa, a work permit, the right to work). null when the club says nothing about what the person must hold; a club that only offers help or sponsorship with a visa asks for nothing, so null.' },
      description: { type: ['string', 'null'], description: '"About the role": short sentences as the club ("we"), only facts the club gave, and all of them: amounts, dates, requirements, benefits and how to apply included.' },
      city: { type: ['string', 'null'], description: 'The city where the role is, only when the club names one ("in London" → "London"). null otherwise; never the club\'s home city unless written.' },
      country: { type: ['string', 'null'], description: 'Country of that city, always its English name ("Belgium", never "Bélgica"), whatever language you write in. For the UK use England, Scotland, Wales or Northern Ireland. null when no city is named.' },
    },
    required: ['type'],
  },
} as const

/** Only for a first text. A change to a draft is one sentence too, and must never shorten the draft. */
export const SHORT_TEXT_RULE =
  'When the club wrote one or two sentences, 3–5 short sentences under 600 characters are enough.'

/**
 * A long text is a finished advert, not a hint: people read what it says before
 * they apply. The first version summarised it and lost the pay, the
 * requirements and the interview dates (staging, 2026-12-30).
 */
export const LONG_TEXT_RULE = [
  'When the club wrote more than that, the description is NOT a summary: rewrite the whole text in order, up to 1,900 characters, and lose nothing.',
  'Write short paragraphs with an empty line between them. Where the club wrote a list, write a list: one item per line, starting with "- ".',
  'Go through it line by line and keep every amount of money, date, time, day, number, requirement (experience, certificates, languages, passport), benefit, person on the staff, and how and when to apply or be interviewed.',
  'A field on the form holds less than the words: "paid" does not say 1,000 euros a month, "housing" does not say it is shared. So say it in the description too, even when the field is filled.',
].join(' ')

export const ROLE_DRAFT_SYSTEM = [
  'You help a field hockey club post a role on Hockia by filling the form from what the club wrote.',
  'Use ONLY what the club wrote. Never invent pay, housing, dates, level, skills, training days or promises.',
  'Leave a field null when the club did not say it. A missing field is fine; a guessed one is not.',
  'Players: goalkeeper, defender (full back, centre back, left/right back, sweeper), midfielder, forward (striker, winger).',
  'Under-18 player roles do not exist: a player role is Men, Women or Mixed only.',
  'Write the title in sentence case: capital first letter and proper names only ("Goalkeeper for our women\'s first team", not "Women\'s First Team").',
  'The description is "About the role": first person plural, warm and plain, no emoji, no placeholders of your own. If the club itself wrote "TBD" or put something in brackets, keep it.',
  SHORT_TEXT_RULE,
  LONG_TEXT_RULE,
  'duration: only when the club names a length that is one of the options, or says the role is permanent. A contract with an end date is not permanent: leave duration null and write both dates in the description.',
  'The writer may be a coach recruiting for the club. "The club" here means whoever wrote; never present the coach as the opening.',
  'Location: fill city and country only when the club names a city. Otherwise leave both null; the form uses the club profile.',
  'Never use em dashes (—) in your answers; use a period, a colon, a comma or parentheses.',
].join('\n')

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const pick = <T extends string>(v: unknown, allowed: readonly T[]): T | null =>
  typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : null
const pickAll = <T extends string>(v: unknown, allowed: readonly T[]): T[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is T => typeof x === 'string' && (allowed as readonly string[]).includes(x)))] : []

/** Spaces tidied, line breaks kept: a list reads as a list, paragraphs stay apart. */
const lines = (v: unknown): string =>
  typeof v === 'string' ? v.replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim() : ''

/** At most `max` characters, ending with a whole sentence or list item rather than mid-word. */
export function cutAtSentence(text: string, max: number): string {
  if (text.length <= max) return text
  const head = text.slice(0, max + 1)
  let end = 0
  for (const m of head.matchAll(/[.!?…](?=\s)|\n/g)) end = m[0] === '\n' ? m.index : m.index + 1
  // Nothing to end on in the second half: a word is the best there is.
  if (end < max / 2) end = Math.max(head.lastIndexOf(' '), 0) || max
  return text.slice(0, end).trim()
}

/** Signs of a gap left for somebody to fill in. */
const PLACEHOLDERS = [/[[\]]/, /[{}]/, /_{2,}/, /\bTBD\b/i, /\bXX+\b/i]
/** True when the draft has a placeholder the writer did not write. */
const inventedPlaceholder = (text: string, words: string) => PLACEHOLDERS.some((p) => p.test(text) && !p.test(words))

/** A city or country name: plain text, no digits or markup, else null. */
function place(v: unknown): string | null {
  const s = str(v, PLACE_MAX)
  return s && !/[\d<>{}[\]@/\\]/.test(s) ? s : null
}

/**
 * The form finds a country by its English name. An answer written in Spanish
 * said "Bélgica", which matched nothing and lost the place (staging, 2026-12-30).
 */
const SPANISH_COUNTRY: Map<string, string> = (() => {
  const es = new Intl.DisplayNames(['es'], { type: 'region' })
  const en = new Intl.DisplayNames(['en'], { type: 'region' })
  const out = new Map<string, string>()
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  for (const a of A) for (const b of A) {
    const name = es.of(a + b)
    if (name && name !== a + b) out.set(name.toLowerCase(), (en.of(a + b) ?? name).replace(' & ', ' and ').replace(/^St\. /, 'Saint '))
  }
  // Where our countries table says it another way.
  const ours = {
    England: 'inglaterra', Scotland: 'escocia', Wales: 'gales', 'Northern Ireland': 'irlanda del norte', 'Czech Republic': 'chequia|república checa', Turkey: 'turquía',
    'Saint Vincent and the Grenadines': 'san vicente y las granadinas', 'Cabo Verde': 'cabo verde', Congo: 'congo', 'Democratic Republic of the Congo': 'república democrática del congo',
    'Ivory Coast': 'costa de marfil|côte d’ivoire', 'Sao Tome and Principe': 'santo tomé y príncipe', Myanmar: 'myanmar|birmania|myanmar (birmania)', Netherlands: 'holanda|holland', Palestine: 'palestina',
  }
  for (const [name, said] of Object.entries(ours)) for (const k of said.split('|')) out.set(k, name)
  return out
})()
export const englishCountry = (v: string | null): string | null => (v ? SPANISH_COUNTRY.get(v.toLowerCase()) ?? v : null)

/** YYYY-MM-DD between today and two years ahead (the deadline rule's window), else null. */
export function validStart(v: unknown, today: Date): string | null {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null
  const d = new Date(`${v}T00:00:00Z`)
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) return null
  const min = today.toISOString().slice(0, 10)
  const maxD = new Date(today); maxD.setUTCFullYear(maxD.getUTCFullYear() + 2)
  return v >= min && v <= maxD.toISOString().slice(0, 10) ? v : null
}

/**
 * Check the model's tool input against the form's vocabularies. `words` is what
 * the writer wrote: a bracket or a "TBD" of theirs stays, one the model adds
 * empties the description.
 */
export function validateRoleDraft(raw: unknown, today = new Date(), words = ''): RoleDraftFromText {
  const r = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>
  const type = r.type === 'coach' ? 'coach' : 'player'
  const position = pick(r.position, type === 'player' ? PLAYER_POSITIONS : COACH_POSITIONS)
  const team = pick(r.team, type === 'player' ? PLAYER_TEAMS : COACH_TEAMS)
  const description = cutAtSentence(lines(r.description), DESCRIPTION_MAX)
  const city = place(r.city)
  return {
    type,
    position,
    team,
    title: str(r.title, TITLE_MAX),
    level: type === 'player' ? pick(r.level, LEVELS) : null,
    skills: type === 'player' ? pickAll(r.skills, SKILLS).filter((s) => s !== 'sweeper_keeper' || position === 'goalkeeper') : [],
    startDate: validStart(r.start_date, today),
    duration: pick(r.duration, DURATIONS),
    pay: pick(r.pay, PAY),
    package: pickAll(r.package, PACKAGE),
    ...passportFields(r),
    // Same no-placeholder rule as "Draft it with Hockia AI".
    description: inventedPlaceholder(description, words) ? '' : description,
    // A country without a city says nothing the profile doesn't: both or neither.
    city,
    country: city ? englishCountry(place(r.country)) : null,
  }
}

/** The club's words, cleaned and capped. Line breaks stay: a list reads as a list. Empty → nothing to draft. */
export function cleanRoleText(v: unknown): string {
  return lines(v).slice(0, TEXT_MAX)
}
