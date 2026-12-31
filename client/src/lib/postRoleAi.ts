import { BENEFIT_TILES, genderPill } from '@/lib/opportunityCopy'
import { positionLabel } from '@/lib/identity'
import { tHockiaAi } from '@/i18n/ns/hockiaAi'
import { countryLabel } from '@/i18n/countryNames'
import { DESCRIPTION_MAX, LEVELS, durationLabel, PAY_OPTIONS, SKILLS, TITLE_MAX, hardnessFootnote, startLabel, type PostRoleDraft, type RoleGender, type RoleLevel, type RolePay, type RolePosition } from '@/lib/postRole'

/**
 * Club speed CS1–CS2 · Start with Hockia AI (Figma 05 204:892 / 204:981).
 * The club's sentence → role-description-draft (mode 'from_text') → the
 * validated fields below, merged into a new draft. A city the club's words
 * name ("in London") is the location; otherwise it stays the club profile's.
 * Nothing is posted until "Post role"; whatever the club didn't say stays
 * empty and reads "Not set · optional".
 */
export interface AiRoleDraft {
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
  /** "EU passport or a visa". Absent from older server answers. */
  visaOk?: boolean
  description: string
  /** Only when the club's words name a city. Absent from older server answers. */
  city?: string | null
  country?: string | null
}

/** Router state handed from the start sheet to Post a role. */
export interface PostRoleStartState {
  ai?: { draft: AiRoleDraft; text: string }
  /** Hockia AI couldn't draft: start from scratch with the sentence in "About the role". */
  scratchText?: string
  /** Club speed CS3 · Post again: a closed role (the club's own) to copy. */
  postAgainId?: string
}

/** Same as the server's TEXT_MAX and the description's own limit. */
export const AI_TEXT_MAX = DESCRIPTION_MAX

/**
 * The drafted city and country, kept only when the country is a row of the
 * countries list (the form and the flag look it up by exact name). "UK" or
 * "United Kingdom" match nothing, so they give null and the profile location
 * stays (design review of PR 833). Case is forgiven; the row's own name is kept.
 */
export function draftedPlace(ai: Pick<AiRoleDraft, 'city' | 'country'>, countryNames: readonly string[]): { city: string; country: string } | null {
  const city = ai.city?.trim()
  const wanted = ai.country?.trim().toLowerCase()
  if (!city || !wanted) return null
  const country = countryNames.find((n) => n.toLowerCase() === wanted)
  return country ? { city, country } : null
}

/**
 * Merge the drafted fields into a fresh draft (keeps its cover and defaults).
 * A city named in the club's words wins over the profile city already in the
 * draft when its country is in `countryNames`; otherwise the location stays,
 * and only the profile's own location says "from your club profile".
 */
export function applyAiDraft(base: PostRoleDraft, ai: AiRoleDraft, countryNames: readonly string[] = []): PostRoleDraft {
  const player = ai.type === 'player'
  const place = draftedPlace(ai, countryNames)
  return {
    ...base,
    ...(place ?? {}),
    type: ai.type,
    position: (ai.position as RolePosition | null) ?? null,
    gender: (ai.team as RoleGender | null) ?? null,
    title: ai.title.slice(0, TITLE_MAX),
    level: player ? ((ai.level as RoleLevel | null) ?? null) : null,
    skills: player ? ai.skills : [],
    startDate: ai.startDate,
    duration: ai.duration,
    pay: (ai.pay as RolePay | null) ?? null,
    benefits: ai.package.filter((k) => k in BENEFIT_TILES),
    euPassport: ai.euPassport,
    visaOk: !ai.euPassport && ai.visaOk === true,
    description: ai.description.slice(0, DESCRIPTION_MAX),
  }
}

/**
 * "Fill this in from my words" on the open form (Create with Hockia AI,
 * slice 5; design rule 2026-12-12): Hockia AI fills only the fields that are
 * still empty and never overwrites what the member typed or chose. The type
 * (player or coach) follows the draft only while nothing type-specific is
 * set. `filled` counts the fields it set; 0 means nothing could be filled.
 * `kept` counts the fields where the words said something else and the
 * member's own value stayed.
 */
export function fillEmptyFromAi(base: PostRoleDraft, ai: AiRoleDraft): { draft: PostRoleDraft; filled: number; kept: number } {
  const typeFree = base.position === null && base.level === null && base.skills.length === 0
  const type = typeFree ? ai.type : base.type
  const sameType = ai.type === type
  const player = type === 'player'
  const d: PostRoleDraft = { ...base, type }
  let filled = 0
  let kept = typeFree || ai.type === base.type ? 0 : 1
  const put = <K extends keyof PostRoleDraft>(key: K, empty: boolean, value: PostRoleDraft[K] | null | undefined) => {
    if (value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0)) return
    if (!empty) { if (JSON.stringify(base[key]) !== JSON.stringify(value)) kept++; return }
    d[key] = value as PostRoleDraft[K]
    filled++
  }
  if (sameType) {
    put('position', base.position === null, ai.position as RolePosition | null)
    if (player) {
      put('level', base.level === null, ai.level as RoleLevel | null)
      put('skills', base.skills.length === 0, ai.skills)
    }
  }
  put('gender', base.gender === null, ai.team as RoleGender | null)
  put('title', !base.title.trim(), ai.title.slice(0, TITLE_MAX))
  put('startDate', base.startDate === null, ai.startDate)
  put('duration', base.duration === null, ai.duration)
  put('pay', base.pay === null, ai.pay as RolePay | null)
  put('benefits', base.benefits.length === 0, ai.package.filter((k) => k in BENEFIT_TILES))
  // The passport answer is one field of three values: filled only while it still says "any".
  const untouched = !base.euPassport && !base.visaOk
  put('euPassport', untouched, ai.euPassport ? true : null)
  put('visaOk', untouched, !ai.euPassport && ai.visaOk === true ? true : null)
  put('description', !base.description.trim(), ai.description.slice(0, DESCRIPTION_MAX))
  return { draft: d, filled, kept }
}

export interface SummarySection {
  key: 'role' | 'who' | 'offer' | 'where' | 'about'
  label: string
  lines: string[]
  /** "Who you want" only: what blocks a candidate and what only ranks them. */
  note?: string
  /** "Not set · optional — level, start" */
  optionalMissing: string[]
  /** Needed before posting — position, team. */
  neededMissing: string[]
  /** Lines from this index on are secondary (ink-2): the title leads "The opportunity". */
  secondaryFrom?: number
}

const join = (xs: (string | null | undefined | false)[]) => xs.filter(Boolean).join(', ')

/**
 * The parts of "Check your role", each with an Edit. "Who you want" says back
 * the level, skills and EU passport the club asked for, and which of them
 * block a candidate (audit 2026-11-23: the check showed none of these, so a
 * club could not see whether Hockia AI understood who it is looking for).
 */
/** Pay and package in one line, the way both check screens say it. */
export function offerPackageLine(d: Pick<PostRoleDraft, 'pay' | 'benefits'>): string | null {
  const pay = PAY_OPTIONS.find((p) => p.value === d.pay)?.label ?? null
  const pkg = d.benefits.map((k) => BENEFIT_TILES[k]?.label).filter(Boolean) as string[]
  return [pay, ...pkg].filter(Boolean).join(', ') || null
}

/** The passport answer in words, or null when anyone can apply. */
export function passportLine(d: Pick<PostRoleDraft, 'euPassport' | 'visaOk'>): string | null {
  return d.euPassport ? tHockiaAi('postRole.euPassportLine') : d.visaOk ? tHockiaAi('postRole.euOrVisaLine') : null
}

export function checkSummary(d: PostRoleDraft, opts: { fromClub: boolean; /** A coach: the place is theirs, not a club profile's. */ fromLocation?: boolean }): SummarySection[] {
  const player = d.type === 'player'
  const team = genderPill(d.gender)?.label
  const pos = positionLabel(d.position)
  const title = d.title.trim()
  const pay = d.pay
  const start = startLabel(d.startDate)
  const level = player ? LEVELS.find((l) => l.value === d.level)?.label ?? null : null
  const skills = player ? d.skills.map((k) => SKILLS.find((x) => x.value === k)?.label ?? k) : []
  // The country in the viewer's language; the draft keeps it as stored.
  const place = [d.city, countryLabel(d.country)].map((x) => x.trim()).filter(Boolean).join(', ')
  return [
    {
      key: 'role',
      label: tHockiaAi('postRole.sectionRole'),
      // The title on its own line, then position and team once each (UX review 2026-12-12).
      lines: [title || null, join([pos, team ? tHockiaAi('postRole.teamLine', { team }) : null])].filter((x): x is string => Boolean(x)),
      secondaryFrom: title ? 1 : undefined,
      optionalMissing: [],
      neededMissing: [!d.position ? (player ? tHockiaAi('postRole.missingPosition') : tHockiaAi('postRole.missingRole')) : null, !d.gender ? tHockiaAi('postRole.missingTeam') : null].filter((x): x is string => Boolean(x)),
    },
    {
      key: 'who',
      label: tHockiaAi('postRole.sectionWho'),
      lines: [level ? tHockiaAi('postRole.levelLine', { level }) : null, skills.length ? tHockiaAi('postRole.skillsLine', { skills: skills.join(', ') }) : null, passportLine(d)].filter((x): x is string => Boolean(x)),
      note: hardnessFootnote(d),
      optionalMissing: player ? [!level ? tHockiaAi('postRole.missingLevel') : null, !skills.length ? tHockiaAi('postRole.missingSkills') : null].filter((x): x is string => Boolean(x)) : [],
      neededMissing: [],
    },
    {
      key: 'offer',
      label: tHockiaAi('postRole.sectionOffer'),
      lines: [join([start ? tHockiaAi('postRole.starts', { date: start }) : null, d.duration ? durationLabel(d.duration) : null]), offerPackageLine(d)].filter((x): x is string => Boolean(x)),
      optionalMissing: [!start ? tHockiaAi('postRole.missingStart') : null, !d.duration ? tHockiaAi('postRole.missingLength') : null, !pay ? tHockiaAi('postRole.missingPay') : null].filter((x): x is string => Boolean(x)),
      neededMissing: [],
    },
    {
      key: 'where',
      label: tHockiaAi('postRole.sectionWhere'),
      lines: place ? [join([place, opts.fromClub ? tHockiaAi(opts.fromLocation ? 'postRole.fromLocation' : 'postRole.fromClub') : null])] : [],
      optionalMissing: [],
      neededMissing: d.city.trim() && d.country.trim() ? [] : [tHockiaAi('postRole.missingWhere')],
    },
    {
      key: 'about',
      label: tHockiaAi('postRole.sectionAbout'),
      lines: d.description.trim() ? [d.description.trim()] : [],
      optionalMissing: d.description.trim() ? [] : [tHockiaAi('postRole.missingDescription')],
      neededMissing: [],
    },
  ]
}

/** Why Hockia AI couldn't draft, in the toast. */
/** After "Fill this in from my words": what changed, and that the member's own choices stayed (design 2026-12-12). */
export function formFillToast(filled: number, kept: number): string {
  const head = tHockiaAi('screenFill.filled', { count: filled })
  return kept > 0 ? `${head} ${tHockiaAi('screenFill.kept')}` : head
}

export function aiDraftFailedCopy(reason: string | null | undefined): string {
  return reason === 'limit' ? tHockiaAi('postRole.draftLimit') : tHockiaAi('postRole.draftFailed')
}

/** The fields Hockia AI drafts, read back from the form (the inverse of applyAiDraft). */
export function draftToAi(d: PostRoleDraft): AiRoleDraft {
  return {
    type: d.type,
    position: d.position,
    team: d.gender,
    title: d.title,
    level: d.level,
    skills: d.skills,
    startDate: d.startDate,
    duration: d.duration,
    pay: d.pay,
    package: d.benefits,
    euPassport: d.euPassport,
    visaOk: !d.euPassport && d.visaOk,
    description: d.description,
  }
}
