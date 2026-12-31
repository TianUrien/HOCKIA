/**
 * Create with Hockia AI, slice 3: the phone campaign editor in three steps
 * (exports 25 to 27, 35, 36, 38, 39). Step 1 the goal, step 2 what members
 * see, step 3 who sees it. The rules are today's (offerMissing, the 7 to 15
 * day window, links needed only for product and offer); what changes is that
 * every missing item of a step shows at once, on Continue or Publish.
 */
import { aiInvoke, hasAiConsent } from '@/lib/aiConsent'
import { supabase } from '@/lib/supabase'
import { tBrands } from '@/i18n/ns/brands'
import {
  CAMPAIGN_MAX_DAYS,
  CAMPAIGN_MIN_DAYS,
  OFFER_BODY_MAX,
  OFFER_PERK_MAX,
  OFFER_TITLE_MAX,
  PROMO_CODE_RE,
  campaignDays,
  campaignEnd,
  linkOptional,
  normalizeOfferLink,
  type BrandOffer,
  type OfferFields,
} from '@/lib/brandOffers'
import type { CampaignDraft } from '@/lib/campaignDraft'
import type { Need } from '@/lib/marketplace'

export type CampaignStep = 1 | 2 | 3
/** The field a missing item belongs to, so the step can mark it. */
export type StepField = 'objective' | 'card' | 'perk' | 'code' | 'link' | 'where' | 'who' | 'runs' | 'partners' | 'need' | 'kind'
export interface StepProblem { field: StepField; message: string }

/** Every missing item of one step, in the order the step shows them. */
export function stepProblems(f: OfferFields, step: CampaignStep, opts: { liveAt?: string | null; openToPartners?: boolean; need?: Need | null; /** What stops it on "What are you promoting?" (kindProblem). */ kind?: string | null; /** By what it promotes (offerBodyMax). */ bodyMax?: number } = {}): StepProblem[] {
  const bodyMax = opts.bodyMax ?? OFFER_BODY_MAX
  const out: StepProblem[] = []
  // Keys are checked by the locale tests; the typed overloads don't take a built key.
  const tr = tBrands as unknown as (key: string, vars?: Record<string, unknown>) => string
  const add = (field: StepField, key: string, vars?: Record<string, unknown>) => out.push({ field, message: tr(key, vars) })
  if (step === 1) {
    if (opts.kind) out.push({ field: 'kind', message: opts.kind })
    if (!f.objective) add('objective', 'offers.missing.objective')
    return out
  }
  if (step === 2) {
    if (!f.image_url) add('card', 'offers.missing.photo')
    if (!f.title?.trim()) add('card', 'offers.missing.title')
    else if (f.title.trim().length > OFFER_TITLE_MAX) add('card', 'offers.missing.titleTooLong', { max: OFFER_TITLE_MAX })
    if (!f.body?.trim()) add('card', 'offers.missing.body')
    else if (f.body.trim().length > bodyMax) add('card', 'offers.missing.bodyTooLong', { max: bodyMax })
    if ((f.perk ?? '').trim().length > OFFER_PERK_MAX) add('perk', 'offers.missing.perkTooLong', { max: OFFER_PERK_MAX })
    if ((f.promo_code ?? '').trim() && !PROMO_CODE_RE.test((f.promo_code ?? '').trim())) add('code', 'offers.missing.promoCode')
    if (((f.link_url ?? '').trim() || !linkOptional(f.objective)) && !normalizeOfferLink(f.link_url)) add('link', 'offers.missing.link')
    return out
  }
  if (f.objective === 'ambassador' && !opts.openToPartners) add('partners', 'offerEditor.ambassadorNeedsOpen')
  if (f.roles.length === 0) add('who', 'offers.missing.who')
  if (!f.everywhere && f.country_ids.length === 0 && (f.regions ?? []).length === 0) add('where', 'offers.missing.where')
  if (!f.ends_at) add('runs', 'offers.missing.endRequired')
  else {
    const days = campaignDays(f, opts.liveAt)
    if (new Date(f.ends_at).getTime() <= Date.now() || (days != null && (days < CAMPAIGN_MIN_DAYS || days > CAMPAIGN_MAX_DAYS))) {
      add('runs', 'offers.missing.window', { min: CAMPAIGN_MIN_DAYS, max: CAMPAIGN_MAX_DAYS })
    }
  }
  if (opts.need === null) add('need', 'campaignSteps.needMissing')
  return out
}

/** The first step with something missing, or null when the campaign can be published. */
export function firstStepWithProblems(f: OfferFields, opts: Parameters<typeof stepProblems>[2] = {}): CampaignStep | null {
  for (const s of [1, 2, 3] as CampaignStep[]) if (stepProblems(f, s, opts).length) return s
  return null
}

/** "Runs for 1 week / 2 weeks" (replaces the dates; the server keeps 7 to 15 days). */
export type RunsFor = 7 | 14
export function runsFor(f: Pick<OfferFields, 'starts_at' | 'ends_at'>, liveAt?: string | null): RunsFor | null {
  const days = campaignDays(f, liveAt)
  if (days == null) return null
  return days <= 10 ? 7 : 14
}
/** The end date for a run of 7 or 14 days from `start` (publish time, or the live window's start). */
export const endForRun = (start: Date, days: RunsFor) => campaignEnd(start, days)

/** Who it's for and where, copied from the brand's most recent campaign ("Same as your last campaign"). */
export type Audience = Pick<OfferFields, 'roles' | 'everywhere' | 'regions' | 'country_ids' | 'area'>
export function lastAudience(offers: Pick<BrandOffer, 'roles' | 'everywhere' | 'regions' | 'country_ids' | 'area' | 'updated_at' | 'created_at' | 'id'>[], exceptId?: string | null): Audience | null {
  const prev = [...offers]
    .filter((o) => o.id !== exceptId && (o.roles ?? []).length > 0)
    .sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))[0]
  if (!prev) return null
  return { roles: [...prev.roles], everywhere: prev.everywhere ?? false, regions: [...(prev.regions ?? [])], country_ids: [...(prev.country_ids ?? [])], area: prev.area ?? '' }
}
/** True while a new campaign has no audience of its own yet. */
export const audienceEmpty = (f: OfferFields) => f.roles.length === 0 && !f.everywhere && f.country_ids.length === 0 && (f.regions ?? []).length === 0

/** Where they live, as the three segments of step 3 (export 27, 39). */
export type PlaceMode = 'everywhere' | 'my_country' | 'choose'
export function placeMode(f: Pick<OfferFields, 'everywhere' | 'regions' | 'country_ids'>, brandCountryId: number | null | undefined): PlaceMode | null {
  if (f.everywhere) return 'everywhere'
  if (brandCountryId != null && f.country_ids.length === 1 && f.country_ids[0] === brandCountryId && (f.regions ?? []).length === 0) return 'my_country'
  if (f.country_ids.length || (f.regions ?? []).length) return 'choose'
  return null
}

/**
 * "Fill this in from my words" on the open campaign (slice 5 rule, design
 * 2026-12-12): the draft fills only what is still empty and never replaces
 * what the brand typed or chose. `kept` counts the fields where the words said
 * something else and the brand's own value stayed.
 */
export function fillEmptyCampaign(base: OfferFields, d: CampaignDraft, brandCountryId: number | null | undefined, now: Date = new Date()): { fields: OfferFields; filled: number; kept: number } {
  const f: OfferFields = { ...base }
  let filled = 0
  let kept = 0
  const text = (k: 'title' | 'body' | 'perk' | 'promo_code', v: string | null | undefined) => {
    const value = (v ?? '').trim()
    if (!value) return
    if ((base[k] ?? '').trim()) { if ((base[k] ?? '').trim() !== value) kept++; return }
    f[k] = value
    filled++
  }
  if (!base.objective) { f.objective = d.objective; filled++ } else if (base.objective !== d.objective) kept++
  const objective = f.objective
  text('title', d.title)
  text('body', d.body)
  if (objective === 'offer') { text('perk', d.perk); text('promo_code', d.promo_code) }
  if (base.roles.length === 0 && d.roles.length) { f.roles = objective === 'ambassador' ? ['player'] : [...d.roles]; filled++ }
  else if (d.roles.length && [...d.roles].sort().join() !== [...base.roles].sort().join()) kept++
  if (audienceEmpty({ ...base, roles: [] } as OfferFields)) {
    const own = d.place === 'my_country' && brandCountryId != null
    f.everywhere = !own
    f.country_ids = own ? [brandCountryId] : []
    filled++
  }
  if (!base.ends_at) f.ends_at = campaignEnd(now)
  return { fields: f, filled, kept }
}

/** "Use an offer, code HOCKIA15": the goal and the code under the finished card (step 3). */
export function cardSummary(f: OfferFields): string {
  const goal = f.objective ? tBrands(`offers.objectives.${f.objective}.label` as const) : ''
  const code = f.objective === 'offer' && (f.promo_code ?? '').trim() ? tBrands('campaignSteps.withCode', { code: (f.promo_code ?? '').trim() }) : ''
  return code ? `${goal}, ${code}` : goal
}

/**
 * Where members find the campaign, inferred from its title and line by
 * campaign-draft (mode 'need'; founder decision 2 of 2026-12-11). Null when
 * Hockia could not tell or is not available: the brand then picks it.
 */
export async function inferCampaignNeed(title: string, body: string): Promise<{ need: Need | null; reason?: string }> {
  // Runs by itself as the brand writes: never asks, and sends nothing without permission (fault 71).
  if (!hasAiConsent()) return { need: null, reason: 'unavailable' }
  const { data, error } = await supabase.functions.invoke('campaign-draft', { body: { mode: 'need', title, body } })
  if (error) return { need: null, reason: 'unavailable' }
  const res = data as { need?: Need | null; reason?: string } | null
  return { need: res?.need ?? null, reason: res?.reason }
}

/**
 * "Tell Hockia AI what to change" on Check your campaign (slice 6, export 7):
 * campaign-draft mode 'revise' with the campaign as the brand sees it. The
 * place is sent as everywhere or my country; a chosen list of countries is
 * kept unless the change moves it.
 */
export async function reviseCampaign(f: OfferFields, need: Need | null, brandCountryId: number | null, instruction: string): Promise<{ draft: CampaignDraft; sentPlace: CampaignDraft['place'] } | { draft: null; reason: 'limit' | 'unavailable' }> {
  const sentPlace: CampaignDraft['place'] = placeMode(f, brandCountryId) === 'my_country' ? 'my_country' : 'everywhere'
  const draft: CampaignDraft = { objective: f.objective ?? 'offer', title: f.title ?? '', body: f.body ?? '', need, roles: f.roles, place: sentPlace, perk: f.perk || null, promo_code: f.promo_code || null }
  const { data, error } = await aiInvoke('campaign-draft', { body: { mode: 'revise', draft, instruction } })
  if (error) return { draft: null, reason: 'unavailable' }
  const res = data as { draft?: CampaignDraft | null; reason?: string } | null
  return res?.draft ? { draft: res.draft, sentPlace } : { draft: null, reason: res?.reason === 'limit' ? 'limit' : 'unavailable' }
}

/** The revised draft over the campaign: photo, link, dates and a chosen audience stay. */
export function applyRevisedCampaign(f: OfferFields, d: CampaignDraft, sentPlace: CampaignDraft['place'], brandCountryId: number | null): OfferFields {
  const offer = d.objective === 'offer'
  const next: OfferFields = {
    ...f,
    objective: d.objective,
    title: d.title || f.title,
    body: d.body || f.body,
    roles: d.objective === 'ambassador' ? ['player'] : d.roles.length ? d.roles : f.roles,
    perk: offer ? d.perk ?? '' : '',
    promo_code: offer ? d.promo_code ?? '' : '',
  }
  if (d.place !== sentPlace) {
    const own = d.place === 'my_country' && brandCountryId != null
    next.everywhere = !own
    next.country_ids = own ? [brandCountryId] : []
    next.regions = []
  }
  return next
}
