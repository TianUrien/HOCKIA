/**
 * Hockia AI — open-role search for candidate viewers (players, and coaches
 * looking for work).
 *
 * Deterministic on purpose: the query is small ("midfielder roles in Europe
 * with housing") and every filter has to be explainable, so we parse it with
 * keyword rules and filter the rows of `public_opportunities` in memory.
 * That view already carries the visibility rules (status = open, publisher
 * not hidden / not a test account / onboarded); on top of it we apply the
 * same application-eligibility rules the `check_application_eligibility`
 * trigger enforces, so we only ever surface roles the viewer can apply to.
 *
 * Product rules honoured here: no fit/match scores, no applicant counts, no
 * level pills, no reply-time estimates, gender-neutral copy, and no internal
 * enum values in anything the user reads.
 *
 * Pure functions only — unit-tested in opportunity-search.test.ts.
 */

import { labelFor, labelForInline } from './display-labels.ts'
import { currentAiLanguage, type MemberLanguage } from './ai-language.ts'
import { spanishList } from './member-language.ts'
import { SPANISH_COUNTRY_NAMES, plainText, spanishCountryName, spanishPlaceName } from './country-names-es.ts'

export type OpportunityType = 'player' | 'coach'
export type OpportunityGender = 'Men' | 'Women' | 'Girls' | 'Boys' | 'Mixed'

/** A row of `public_opportunities` (only the columns we read). */
export interface OpportunityRow {
  id: string
  title: string | null
  opportunity_type: OpportunityType | null
  position: string | null
  gender: OpportunityGender | null
  location_city: string | null
  location_country: string | null
  application_deadline: string | null
  benefits: string[] | null
  custom_benefits: string[] | null
  eu_passport_required: boolean | null
  created_at: string | null
  club_name: string | null
  club_logo_url: string | null
  organization_name: string | null
  world_club_name: string | null
  world_club_avatar_url: string | null
}

/** What the client renders — labels only, never raw enum values. */
export interface OpportunityResult {
  id: string
  title: string
  position_label: string | null
  category_label: string | null
  location_label: string | null
  organization: string | null
  logo_url: string | null
  benefit_labels: string[]
  deadline: string | null
  navigate_to: string
}

export interface CountryRef {
  name: string
  common_name?: string | null
  region: string | null
}

export interface Viewer {
  role: 'player' | 'coach'
  /** 'men' | 'women' | null (unknown → never blocks). */
  gender: 'men' | 'women' | null
  /** true/false when nationality is known, null when it isn't. */
  euEligible: boolean | null
  position: string | null
  secondaryPosition: string | null
}

export interface OpportunityCriteria {
  opportunityType: OpportunityType
  positions: string[]
  benefits: string[]
  /** Team categories named in the query ("women's roles"). */
  genders: OpportunityGender[]
  /** Lower-cased country names/aliases to match location_country against. */
  countryNames: string[]
  /** Display label of the country filter, e.g. "Spain". */
  countryLabel: string | null
  /** Region named directly in the query, e.g. "Europe". */
  regionLabel: string | null
}

// ── Test accounts ──────────────────────────────────────────────────────────

/** The staging project's ref — the only place test roles may be surfaced. */
export const STAGING_PROJECT_REF = 'ivjkdaylalhsteyyclvl'

/**
 * `public_opportunities` never lists roles posted by test accounts. On
 * staging a test viewer (the E2E / QA accounts) must see them — every role
 * on staging is a test role, and the Opportunities page already shows them —
 * or "open roles for me" answers "none" while the page lists several.
 * Production is unchanged: test roles stay hidden from everyone.
 */
export function includeTestPublisherRoles(opts: { supabaseUrl: string | null | undefined; viewerIsTest: boolean | null | undefined }): boolean {
  return opts.viewerIsTest === true && isStagingProject(opts.supabaseUrl)
}

/** True only for the staging project's URL (SUPABASE_URL). */
export function isStagingProject(supabaseUrl: string | null | undefined): boolean {
  return (supabaseUrl ?? '').includes(STAGING_PROJECT_REF)
}

/** A test publisher's open role, read from `opportunities` with its publisher. */
export interface TestPublisherRoleRow {
  id: string
  title: string | null
  opportunity_type: OpportunityType | null
  position: string | null
  gender: OpportunityGender | null
  location_city: string | null
  location_country: string | null
  application_deadline: string | null
  benefits: string[] | null
  custom_benefits: string[] | null
  eu_passport_required: boolean | null
  created_at: string | null
  organization_name: string | null
  publisher: {
    full_name: string | null
    avatar_url: string | null
    is_test_account: boolean | null
    onboarding_completed: boolean | null
    is_blocked: boolean | null
    frozen_minor_at: string | null
  } | null
  world_club: { club_name: string | null; avatar_url: string | null } | null
}

/**
 * Shape test-publisher rows like `public_opportunities` rows, keeping the
 * view's other visibility rules (onboarded, not blocked, not frozen).
 */
export function testPublisherRowsToOpportunityRows(rows: TestPublisherRoleRow[]): OpportunityRow[] {
  return rows
    .filter(r => r.publisher
      && r.publisher.is_test_account === true
      && r.publisher.onboarding_completed === true
      && r.publisher.is_blocked !== true
      && !r.publisher.frozen_minor_at)
    .map(r => ({
      id: r.id,
      title: r.title,
      opportunity_type: r.opportunity_type,
      position: r.position,
      gender: r.gender,
      location_city: r.location_city,
      location_country: r.location_country,
      application_deadline: r.application_deadline,
      benefits: r.benefits,
      custom_benefits: r.custom_benefits,
      eu_passport_required: r.eu_passport_required,
      created_at: r.created_at,
      club_name: r.publisher?.full_name ?? null,
      club_logo_url: r.publisher?.avatar_url ?? null,
      organization_name: r.organization_name,
      world_club_name: r.world_club?.club_name ?? null,
      world_club_avatar_url: r.world_club?.avatar_url ?? null,
    }))
}

/** Union two row sets by id, newest first (created_at desc). */
export function mergeOpportunityRows(a: OpportunityRow[], b: OpportunityRow[]): OpportunityRow[] {
  const byId = new Map<string, OpportunityRow>()
  for (const r of [...a, ...b]) if (!byId.has(r.id)) byId.set(r.id, r)
  return [...byId.values()].sort((x, y) => (y.created_at ?? '').localeCompare(x.created_at ?? ''))
}

/**
 * Drop roles the viewer already applied to — every answer says "you can
 * apply to", and a role can only be applied to once. Same rule as the
 * Opportunities page's "For you" list.
 */
export function withoutAppliedRoles(rows: OpportunityRow[], appliedIds: Iterable<string>): OpportunityRow[] {
  const applied = new Set(appliedIds)
  return applied.size ? rows.filter(r => !applied.has(r.id)) : rows
}

/**
 * Drop roles the viewer published themselves (opportunities.club_id = viewer)
 * — a recruiting coach's own role is never "a role you can apply to".
 * `public_opportunities` hides club_id, so the caller passes the ids of the
 * viewer's own roles.
 */
export function withoutOwnRoles(rows: OpportunityRow[], ownRoleIds: Iterable<string>): OpportunityRow[] {
  const own = new Set(ownRoleIds)
  return own.size ? rows.filter(r => !own.has(r.id)) : rows
}

// ── Parsing ────────────────────────────────────────────────────────────────

const PLAYER_POSITION_PATTERNS: Array<[string, RegExp]> = [
  ['goalkeeper', /\b(?:goal ?keep(?:er|ers|ing)?|gks?|keepers?|arquer[oa]s?|porter[oa]s?)\b/i],
  ['defender', /\b(?:defen(?:der|ders|ce|sive)|defensor(?:es|as?)?)\b/i],
  ['midfielder', /\b(?:mid ?field(?:er|ers)?|mediocampistas?|volantes?)\b/i],
  ['forward', /\b(?:forwards?|strikers?|attack(?:er|ers|ing)?|delanter[oa]s?)\b/i],
]

const COACH_POSITION_PATTERNS: Array<[string, RegExp]> = [
  ['head_coach', /\bhead coach(?:es|ing)?\b/i],
  ['assistant_coach', /\bassistant coach(?:es|ing)?\b/i],
  ['youth_coach', /\b(?:youth|junior) coach(?:es|ing)?\b/i],
  ['goalkeeper_coach', /\b(?:gk|goal ?keep(?:er|ing)) coach(?:es|ing)?\b/i],
  ['strength_conditioning', /\b(?:s ?& ?c|strength (?:and|&) conditioning)\b/i],
  ['performance_analyst', /\b(?:performance )?analysts?\b/i],
  ['sports_scientist', /\bsports? scientists?\b/i],
]

const BENEFIT_PATTERNS: Array<[string, RegExp]> = [
  ['housing', /\b(?:housing|accommodation|apartment|place to (?:live|stay)|vivienda|alojamiento)\b/i],
  ['flights', /\b(?:flights?|airfare|plane tickets?|pasajes?)\b/i],
  ['visa', /\bvisas?\b/i],
  ['car', /\b(?:car|vehicle)\b/i],
  ['job', /\b(?:(?:a )?(?:job|work) (?:arranged|included|provided)|employment|trabajo)\b/i],
  ['insurance', /\binsurance\b/i],
  ['bonuses', /\bbonus(?:es)?\b/i],
  ['equipment', /\b(?:equipment|kit provided|sticks provided)\b/i],
  ['meals', /\b(?:meals?|food)\b/i],
  ['education', /\b(?:education|study|studies|university|scholarship)\b/i],
]

const GENDER_PATTERNS: Array<[OpportunityGender[], RegExp]> = [
  [['Women'], /\b(?:women'?s?|womens|ladies|female|damas?|femenin[oa]s?|mujeres)\b/i],
  [['Men'], /\b(?:men'?s?|mens|male|caballeros?|masculin[oa]s?|varones|hombres)\b/i],
  [['Girls'], /\bgirls?\b/i],
  [['Boys'], /\bboys?\b/i],
  [['Mixed'], /\b(?:mixed|mixt[oa]s?)\b/i],
]

/** Aliases the countries table spells differently from how people type. */
const COUNTRY_ALIASES: Record<string, string[]> = {
  'united kingdom': ['uk', 'britain', 'great britain', 'england', 'scotland', 'wales'],
  'united states': ['usa', 'us', 'america', 'united states of america'],
  netherlands: ['holland', 'the netherlands'],
}

const REGION_ALIASES: Record<string, string[]> = {
  europe: ['europe', 'european', 'europa'],
  'south america': ['south america', 'latin america', 'sudamerica', 'america del sur', 'latinoamerica', 'america latina'],
  'north america': ['north america', 'norteamerica', 'america del norte'],
  oceania: ['oceania'],
  asia: ['asia'],
  africa: ['africa'],
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function wordIn(text: string, phrase: string): boolean {
  if (!phrase) return false
  return new RegExp(`(^|[^\\p{L}])${escapeRe(phrase)}([^\\p{L}]|$)`, 'iu').test(text)
}

function namesFor(c: CountryRef): string[] {
  const base = [c.name, c.common_name].filter((n): n is string => !!n).map(n => n.toLowerCase())
  const extra = base.flatMap(n => COUNTRY_ALIASES[n] ?? [])
  return Array.from(new Set([...base, ...extra]))
}

/** Extra Spanish ways to name a country, by its English name. */
const SPANISH_COUNTRY_ALIASES: Record<string, string[]> = {
  'united kingdom': ['gran bretana'],
  'united states': ['eeuu', 'ee. uu.', 'estados unidos de america'],
  netherlands: ['holanda'],
}

/**
 * The same names as a Spanish speaker types them ("Inglaterra", "Países
 * Bajos", "Holanda"), lower case and without accents: compare them with
 * `plainText(query)`. Names spelled the same in English are left out.
 */
function spanishNamesFor(c: CountryRef): string[] {
  const out = new Set<string>()
  for (const n of namesFor(c)) {
    const es = SPANISH_COUNTRY_NAMES[n]
    if (es) out.add(plainText(es))
    for (const alias of SPANISH_COUNTRY_ALIASES[n] ?? []) out.add(alias)
  }
  return Array.from(out)
}

/**
 * Parse a candidate's role query. `countries` is the countries table
 * (name, common_name, region) so geography stays data-driven.
 */
export function parseOpportunityQuery(
  query: string,
  viewer: Viewer,
  countries: CountryRef[],
  lang: MemberLanguage = currentAiLanguage(),
): OpportunityCriteria {
  const q = query ?? ''
  const qPlain = plainText(q)
  const opportunityType: OpportunityType = viewer.role === 'coach' ? 'coach' : 'player'
  const positionPatterns = opportunityType === 'coach' ? COACH_POSITION_PATTERNS : PLAYER_POSITION_PATTERNS
  // Strip coach phrases before reading player positions so "goalkeeper coach"
  // is never read as a goalkeeper role, and vice-versa.
  const positionInput = opportunityType === 'player'
    ? q.replace(/\b(?:gk|goal ?keep(?:er|ing)) coach(?:es|ing)?\b/gi, ' ')
    : q
  const positions = positionPatterns.filter(([, re]) => re.test(positionInput)).map(([k]) => k)

  const benefits = BENEFIT_PATTERNS.filter(([, re]) => re.test(q)).map(([k]) => k)

  // Remove "women…" before testing "men…" — /men/ would otherwise hit
  // inside "women", and a query naming both keeps both.
  const genders: OpportunityGender[] = []
  const withoutWomen = q.replace(/\b(?:women'?s?|womens)\b/gi, ' ')
  for (const [g, re] of GENDER_PATTERNS) {
    const text = g[0] === 'Men' ? withoutWomen : q
    if (re.test(text)) genders.push(...g)
  }

  // Region named directly ("in Europe").
  let regionLabel: string | null = null
  for (const [region, aliases] of Object.entries(REGION_ALIASES)) {
    // Compared without accents: "África", "Oceanía", "Sudamérica".
    if (aliases.some(a => wordIn(qPlain, a))) {
      const canonical = countries.find(c => (c.region ?? '').toLowerCase() === region)?.region
      regionLabel = canonical ?? region.replace(/\b\w/g, ch => ch.toUpperCase())
      break
    }
  }

  // Countries named directly ("in Spain"). Two-letter aliases ("us") are
  // only honoured in upper case so "roles for us" is not the USA.
  const countryNames: string[] = []
  // Label = only the country the person NAMED. "England" also matches United
  // Kingdom through its aliases (kept for filtering), but the copy must say
  // "England", never "United Kingdom, England".
  const named: string[] = []
  const viaAlias: string[] = []
  for (const c of countries) {
    const names = namesFor(c)
    const matches = (n: string) => n.length <= 2 ? new RegExp(`\\b${n.toUpperCase()}\\b`).test(q) : wordIn(q, n)
    // Spanish names are read whatever the member's language: a question
    // typed in Spanish on an English interface means the same country.
    const spanish = spanishNamesFor(c)
    const matchesSpanish = (n: string) => wordIn(qPlain, n)
    const hit = names.some(matches) || spanish.some(matchesSpanish)
    if (hit) {
      countryNames.push(...names)
      const own = [c.name, c.common_name].filter((n): n is string => !!n).map(n => n.toLowerCase())
      const ownSpanish = own.map(n => SPANISH_COUNTRY_NAMES[n]).filter((n): n is string => !!n).map(plainText)
      const label = lang === 'es' ? spanishCountryName(c.common_name || c.name) : c.common_name || c.name
      if (own.some(matches) || ownSpanish.some(matchesSpanish)) named.push(label)
      else viaAlias.push(label)
    }
  }
  const labelParts = named.length ? named : viaAlias
  const countryLabel: string | null = labelParts.length ? Array.from(new Set(labelParts)).join(', ') : null

  return {
    opportunityType,
    positions,
    benefits,
    genders,
    countryNames: Array.from(new Set(countryNames)),
    countryLabel,
    regionLabel,
  }
}

// ── Eligibility + filtering ────────────────────────────────────────────────

/**
 * Mirrors check_application_eligibility: EU passport and (player roles only)
 * team gender. Unknown viewer data never blocks.
 */
export function viewerCanApply(row: OpportunityRow, viewer: Viewer): boolean {
  if (row.eu_passport_required === true && viewer.euEligible === false) return false
  if (row.opportunity_type === 'player' && row.gender && row.gender !== 'Mixed' && viewer.gender) {
    const forWomen = row.gender === 'Women' || row.gender === 'Girls'
    const forMen = row.gender === 'Men' || row.gender === 'Boys'
    if (forWomen && viewer.gender === 'men') return false
    if (forMen && viewer.gender === 'women') return false
  }
  return true
}

function deadlinePassed(deadline: string | null, today: string): boolean {
  if (!deadline) return false
  return deadline.slice(0, 10) < today
}

export type GeoMode = 'original' | 'region' | 'none'

export interface GeoFilter {
  /** Lower-cased country names/aliases that pass. Empty = no country filter. */
  countryNames: string[]
}

/** Country names (lower-cased, with aliases) for every country in `region`. */
export function regionCountryNames(region: string, countries: CountryRef[]): string[] {
  const r = region.toLowerCase()
  return Array.from(new Set(
    countries.filter(c => (c.region ?? '').toLowerCase() === r).flatMap(namesFor),
  ))
}

/**
 * Filter rows to the ones the viewer can apply to and that match the
 * criteria. Geography is passed separately so the caller can widen it.
 */
export function filterOpportunities(
  rows: OpportunityRow[],
  criteria: OpportunityCriteria,
  viewer: Viewer,
  geo: GeoFilter,
  today: string,
  opts: { ignoreEligibility?: boolean } = {},
): OpportunityRow[] {
  const geoSet = new Set(geo.countryNames)
  return rows.filter(row => {
    if (row.opportunity_type !== criteria.opportunityType) return false
    if (deadlinePassed(row.application_deadline, today)) return false
    if (!opts.ignoreEligibility && !viewerCanApply(row, viewer)) return false
    if (criteria.positions.length && !(row.position && criteria.positions.includes(row.position))) return false
    if (criteria.genders.length) {
      // Coach roles are often posted without a team category — keep those.
      const ok = row.gender
        ? criteria.genders.includes(row.gender) || row.gender === 'Mixed'
        : row.opportunity_type === 'coach'
      if (!ok) return false
    }
    if (criteria.benefits.length) {
      const have = new Set((row.benefits ?? []).map(b => b.toLowerCase()))
      if (!criteria.benefits.every(b => have.has(b))) return false
    }
    if (geoSet.size) {
      const country = (row.location_country ?? '').trim().toLowerCase()
      if (!country || !geoSet.has(country)) return false
    }
    return true
  })
}

/**
 * Order: the viewer's own position first (then their secondary position),
 * then newest by created_at — the founder ruling for "Newest" ordering.
 * No score is computed or exposed.
 */
export function orderOpportunities(rows: OpportunityRow[], viewer: Viewer): OpportunityRow[] {
  const rank = (r: OpportunityRow) =>
    r.position && r.position === viewer.position ? 0
      : r.position && r.position === viewer.secondaryPosition ? 1
        : 2
  return [...rows].sort((a, b) => {
    const d = rank(a) - rank(b)
    if (d !== 0) return d
    return (b.created_at ?? '').localeCompare(a.created_at ?? '')
  })
}

// ── Presentation ───────────────────────────────────────────────────────────

const BENEFIT_LABELS: Record<string, string> = {
  housing: 'Housing', flights: 'Flights', visa: 'Visa', car: 'Car', job: 'Job',
  insurance: 'Insurance', bonuses: 'Bonuses', equipment: 'Equipment', meals: 'Meals',
  education: 'Education',
}

const CATEGORY_LABELS: Record<OpportunityGender, string> = {
  Men: "Men's team", Women: "Women's team", Girls: 'Girls', Boys: 'Boys', Mixed: 'Mixed',
}

// Spanish (Stage 3, client/src/locales/glossary.md).
const BENEFIT_LABELS_ES: Record<string, string> = {
  housing: 'Alojamiento', flights: 'Pasajes', visa: 'Visa', car: 'Auto', job: 'Trabajo',
  insurance: 'Seguro', bonuses: 'Premios', equipment: 'Equipamiento', meals: 'Comidas',
  education: 'Estudios',
}

const CATEGORY_LABELS_ES: Record<OpportunityGender, string> = {
  Men: 'Caballeros', Women: 'Damas', Girls: 'Juveniles damas', Boys: 'Juveniles caballeros', Mixed: 'Mixto',
}

function clean(s: string | null | undefined, max = 80): string | null {
  if (!s) return null
  const t = s.replace(/\s+/g, ' ').trim().slice(0, max)
  return t || null
}

export function toOpportunityResult(row: OpportunityRow, lang: MemberLanguage = currentAiLanguage()): OpportunityResult {
  const es = lang === 'es'
  const benefitTable = es ? BENEFIT_LABELS_ES : BENEFIT_LABELS
  const categoryTable = es ? CATEGORY_LABELS_ES : CATEGORY_LABELS
  const location = [clean(row.location_city, 40), clean(row.location_country, 40)].filter(Boolean).join(', ')
  return {
    id: row.id,
    title: clean(row.title, 120) ?? (es
      ? (row.position ? `Oportunidad: ${labelFor(row.position, lang)}` : 'Oportunidad abierta')
      : (row.position ? `${labelFor(row.position, lang)} role` : 'Open role')),
    position_label: row.position ? labelFor(row.position, lang) : null,
    category_label: row.gender ? categoryTable[row.gender] ?? null : null,
    location_label: location || null,
    organization: clean(row.world_club_name) ?? clean(row.organization_name) ?? clean(row.club_name),
    logo_url: row.world_club_avatar_url ?? row.club_logo_url ?? null,
    benefit_labels: (row.benefits ?? [])
      .map(b => benefitTable[b.toLowerCase()] ?? null)
      .filter((b): b is string => !!b)
      .slice(0, 4),
    deadline: row.application_deadline ?? null,
    navigate_to: `/opportunities/${row.id}`,
  }
}

/** "midfielder roles", "head coach roles", "open roles" — plural noun phrase. */
export function describeRoleNoun(criteria: OpportunityCriteria, lang: MemberLanguage = currentAiLanguage()): { plural: string; singular: string } {
  if (lang === 'es') return describeRoleNounEs(criteria)
  const pos = criteria.positions.map(p => labelForInline(p))
  const head = pos.length === 0 ? 'open'
    : pos.length === 1 ? pos[0]
      : `${pos.slice(0, -1).join(', ')} or ${pos[pos.length - 1]}`
  const cat = criteria.genders.length === 1 && criteria.genders[0] !== 'Mixed'
    ? `${labelForInline(criteria.genders[0] === 'Men' ? 'adult_men' : criteria.genders[0] === 'Women' ? 'adult_women' : criteria.genders[0].toLowerCase())} `
    : ''
  return { plural: `${cat}${head} roles`, singular: `${cat}${head} role` }
}

/** "oportunidades de volante en Damas", "oportunidades abiertas". */
function describeRoleNounEs(criteria: OpportunityCriteria): { plural: string; singular: string } {
  const pos = criteria.positions.map(p => labelForInline(p, 'es'))
  const what = pos.length === 0 ? ''
    : pos.length === 1 ? pos[0]
      : `${pos.slice(0, -1).join(', ')} o ${pos[pos.length - 1]}`
  const cat = criteria.genders.length === 1 && criteria.genders[0] !== 'Mixed'
    ? ` en ${CATEGORY_LABELS_ES[criteria.genders[0]]}`
    : ''
  if (!what) return { plural: `oportunidades abiertas${cat}`, singular: `oportunidad abierta${cat}` }
  return { plural: `oportunidades de ${what}${cat}`, singular: `oportunidad de ${what}${cat}` }
}

function benefitsPhraseEs(criteria: OpportunityCriteria): string {
  if (!criteria.benefits.length) return ''
  const labels = criteria.benefits.map(b => (BENEFIT_LABELS_ES[b] ?? b).toLowerCase())
  return ` con ${spanishList(labels)}`
}

function benefitsPhrase(criteria: OpportunityCriteria): string {
  if (!criteria.benefits.length) return ''
  const labels = criteria.benefits.map(b => (BENEFIT_LABELS[b] ?? b).toLowerCase())
  const joined = labels.length === 1 ? labels[0] : `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`
  return ` with ${joined}`
}

/** Headline for a successful role search. Gender-neutral, count-of-roles only. */
export function buildOpportunityMessage(count: number, criteria: OpportunityCriteria, geoLabel: string | null, lang: MemberLanguage = currentAiLanguage()): string {
  if (lang === 'es') {
    const noun = describeRoleNounEs(criteria)
    const n = count === 1 ? noun.singular : noun.plural
    const where = geoLabel ? ` en ${spanishPlaceName(geoLabel)}` : ''
    return `Encontré ${count} ${n}${where}${benefitsPhraseEs(criteria)} a ${count === 1 ? 'la' : 'las'} que puedes postularte.`
  }
  const noun = describeRoleNoun(criteria)
  const n = count === 1 ? noun.singular : noun.plural
  const where = geoLabel ? ` in ${geoLabel}` : ''
  return `I found ${count} ${n}${where}${benefitsPhrase(criteria)} you can apply to.`
}

/** Copy when nothing matched even after widening geography. */
export function buildNoOpportunitiesMessage(criteria: OpportunityCriteria, geoLabel: string | null, lang: MemberLanguage = currentAiLanguage()): string {
  if (lang === 'es') {
    const noun = describeRoleNounEs(criteria)
    const where = geoLabel ? ` en ${spanishPlaceName(geoLabel)}` : ''
    const narrowed = criteria.positions.length > 0 || criteria.benefits.length > 0 || criteria.genders.length > 0
    return narrowed
      ? `Por ahora no hay ${noun.plural}${where}${benefitsPhraseEs(criteria)} a las que puedas postularte. Se publican oportunidades nuevas todo el tiempo. Puedes ampliar la búsqueda o ver todas las oportunidades abiertas.`
      : `Por ahora no hay oportunidades abiertas${where} a las que puedas postularte. Se publican oportunidades nuevas todo el tiempo. Mantén tu perfil al día para que los clubes también puedan encontrarte.`
  }
  const noun = describeRoleNoun(criteria)
  const where = geoLabel ? ` in ${geoLabel}` : ''
  const hasNarrowing = criteria.positions.length > 0 || criteria.benefits.length > 0 || criteria.genders.length > 0
  return hasNarrowing
    ? `There are no ${noun.plural}${where}${benefitsPhrase(criteria)} you can apply to right now. New roles are posted all the time. You can widen the search or browse every open role.`
    : `There are no open roles${where} you can apply to right now. New roles are posted all the time. Keep your profile up to date so clubs can find you too.`
}

/**
 * Roles exist where the person asked, but none they can apply to (EU passport,
 * team category). Honest instead of "no roles in England on HOCKIA yet":
 *   "There are open roles in England, but none you can apply to right now."
 * With widened results, it goes on to name them:
 *   "… right now — here are 3 you can apply to elsewhere in Europe."
 */
export function buildIneligibleMessage(
  criteria: OpportunityCriteria,
  askedLabel: string | null,
  widened: { count: number; region: string | null } | null = null,
  lang: MemberLanguage = currentAiLanguage(),
): string {
  if (lang === 'es') {
    const noun = describeRoleNounEs(criteria)
    const where = askedLabel ? ` en ${spanishPlaceName(askedLabel)}` : ' en Hockia'
    const head = `Hay ${noun.plural}${where}${benefitsPhraseEs(criteria)}, pero por ahora no puedes postularte a ninguna`
    if (!widened || widened.count === 0) return `${head}.`
    const n = widened.count === 1 ? `1 ${noun.singular}` : `${widened.count} ${noun.plural}`
    const elsewhere = widened.region ? `en otra parte de ${spanishPlaceName(widened.region)}` : 'en otras partes del mundo'
    return `${head}. Hay ${n} ${elsewhere} a ${widened.count === 1 ? 'la' : 'las'} que puedes postularte.`
  }
  const noun = describeRoleNoun(criteria)
  const where = askedLabel ? ` in ${askedLabel}` : ' on HOCKIA'
  const head = `There are ${noun.plural}${where}${benefitsPhrase(criteria)}, but none you can apply to right now`
  if (!widened || widened.count === 0) return `${head}.`
  const n = widened.count === 1 ? `is 1 ${noun.singular}` : `are ${widened.count} ${noun.plural}`
  const elsewhere = widened.region ? `elsewhere in ${widened.region}` : 'elsewhere in the world'
  return `${head}. Here ${n} you can apply to ${elsewhere}.`
}

/**
 * Nothing left to offer because the viewer already applied to every role
 * they can apply to. Says so instead of "none you can apply to", which reads
 * as if no club wanted them. `count` is the viewer's own applications only.
 */
export function buildAlreadyAppliedMessage(
  count: number,
  criteria: OpportunityCriteria,
  askedLabel: string | null,
  lang: MemberLanguage = currentAiLanguage(),
): string {
  if (lang === 'es') {
    const noun = describeRoleNounEs(criteria)
    const where = askedLabel ? ` en ${spanishPlaceName(askedLabel)}` : ''
    const what = `${where}${benefitsPhraseEs(criteria)}`
    const head = count === 1
      ? `Ya te postulaste a la única ${noun.singular}${what} a la que puedes postularte por ahora`
      : `Ya te postulaste a las ${count} ${noun.plural}${what} a las que puedes postularte por ahora`
    return `${head}. Se publican oportunidades nuevas todo el tiempo.`
  }
  const noun = describeRoleNoun(criteria)
  const where = askedLabel ? ` in ${askedLabel}` : ''
  const what = `${where}${benefitsPhrase(criteria)}`
  const head = count === 1
    ? `You have already applied to the only ${noun.singular}${what} you can apply to right now`
    : `You have already applied to all ${count} ${noun.plural}${what} you can apply to right now`
  return `${head}. New roles are posted all the time.`
}

// ── Orchestration (pure) ───────────────────────────────────────────────────

export type LandedStep = 'original' | 'region' | 'worldwide'

export interface OpportunitySearchOutcome {
  criteria: OpportunityCriteria
  /** Every match on the rung we landed on, ordered for display. */
  matched: OpportunityRow[]
  landed: LandedStep
  /** The geography the user asked for ("Spain", "Europe"), or null. */
  askedLabel: string | null
  /** The region we widened into, when landed === 'region'. */
  widenedRegion: string | null
  /** Roles matching the query where the person asked (first rung) that the
   *  viewer CAN'T apply to (EU passport / team category) — only counted when
   *  none there are applyable. 0 otherwise. */
  ineligibleInAsked: number
  /** Roles matching the query where the person asked that the viewer already
   *  applied to and could apply to — only counted when nothing else there is
   *  applyable. 0 otherwise. */
  appliedInAsked: number
}

const OWN_POSITION = /\b(?:my (?:position|role)s?|mi posici[oó]n)\b/i
/**
 * "Find opportunities that fit me" and close wording (fault 75): a goalkeeper
 * who asks for what fits wants goalkeeper roles. "For me" alone is not here:
 * "Show me all open roles for me" is the way back to every role.
 */
const FITS_ME = new RegExp([
  String.raw`\b(?:fit(?:s|ting)?|suit(?:s|ed|able)?|match(?:es|ing)?|right|good|ideal|perfect)(?: (?:for|to|with))? (?:me|my profile)\b`,
  String.raw`\b(?:encaj|coincid|compatib)\p{L}*(?: bien| mejor)? con(?:migo| mi perfil)(?!\p{L})`,
  String.raw`\bme (?:encaj|convien|conveng)\p{L}*`,
  String.raw`\b(?:para|seg[uú]n) mi perfil(?!\p{L})`,
].join('|'), 'iu')

/**
 * Parse → filter → widen empty geography (country → its region →
 * worldwide; a region asked directly → worldwide). Only geography is ever
 * widened — position, category and package filters are kept, so the answer
 * never drifts from what was asked.
 */
export function runOpportunitySearch(
  query: string,
  rows: OpportunityRow[],
  countries: CountryRef[],
  viewer: Viewer,
  today: string,
  /** Open roles the viewer already applied to (never part of `rows`). */
  appliedRows: OpportunityRow[] = [],
): OpportunitySearchOutcome {
  const criteria = parseOpportunityQuery(query, viewer, countries)
  // "for my position" and, for a player, "that fit me" → their own position(s).
  if (!criteria.positions.length && (OWN_POSITION.test(query) || (viewer.role === 'player' && FITS_ME.test(query))) && viewer.position) {
    criteria.positions = [viewer.position, viewer.secondaryPosition].filter((p): p is string => !!p)
  }

  const rungs: Array<{ step: LandedStep; names: string[]; region: string | null }> = []
  let askedLabel: string | null = null
  if (criteria.countryNames.length) {
    askedLabel = criteria.countryLabel
    rungs.push({ step: 'original', names: criteria.countryNames, region: null })
    const region = countries.find(c =>
      [c.name, c.common_name].some(n => n && criteria.countryNames.includes(n.toLowerCase())),
    )?.region ?? null
    if (region) rungs.push({ step: 'region', names: regionCountryNames(region, countries), region })
    rungs.push({ step: 'worldwide', names: [], region: null })
  } else if (criteria.regionLabel) {
    askedLabel = criteria.regionLabel
    rungs.push({ step: 'original', names: regionCountryNames(criteria.regionLabel, countries), region: null })
    rungs.push({ step: 'worldwide', names: [], region: null })
  } else {
    rungs.push({ step: 'original', names: [], region: null })
  }

  let matched: OpportunityRow[] = []
  let landed = rungs[0]
  for (const rung of rungs) {
    matched = filterOpportunities(rows, criteria, viewer, { countryNames: rung.names }, today)
    landed = rung
    if (matched.length > 0) break
  }
  if (matched.length === 0) landed = rungs[0]

  // Nothing applyable where they asked: are there roles there at all?
  const ineligibleInAsked = landed.step === 'original' && matched.length > 0
    ? 0
    : filterOpportunities(rows, criteria, viewer, { countryNames: rungs[0].names }, today, { ignoreEligibility: true }).length
  const appliedInAsked = landed.step === 'original' && matched.length > 0
    ? 0
    : filterOpportunities(appliedRows, criteria, viewer, { countryNames: rungs[0].names }, today).length

  return {
    criteria,
    matched: orderOpportunities(matched, viewer),
    landed: landed.step,
    askedLabel,
    widenedRegion: landed.step === 'region' ? landed.region : null,
    ineligibleInAsked,
    appliedInAsked,
  }
}
