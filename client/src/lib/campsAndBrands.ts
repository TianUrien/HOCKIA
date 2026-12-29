import { supabase } from '@/lib/supabase'
import { countryInSentence, type OfferObjective, type OfferRole } from '@/lib/brandOffers'
import { offerRegionLabel, type MemberOffer } from '@/lib/memberOffers'
import { formatList, isEnglish } from '@/i18n/format'
import { tBrands } from '@/i18n/ns/brands'
import type { Need } from '@/lib/marketplace'

/**
 * Camps & brands (founder approved 2026-12-28): the page's own read of the
 * campaigns a member may see, and what a campaign promotes. Same door as Home
 * (where the member lives and their role, never nationality or their goal).
 */

/** What the brand promotes; null = the brand or its products. */
export type CampaignKind = 'camp' | 'scholarship' | 'scholarship_advice' | null
export type PostKind = Exclude<CampaignKind, null> | 'brand'
export type CampsChip = 'all' | 'camps' | 'scholarships' | 'brands'

export interface CampPost extends MemberOffer {
  /** Undefined only in a brand's own view when its kinds could not be read. */
  kind: CampaignKind | undefined
  objective: OfferObjective
  live_at: string | null
}

const isKind = (v: unknown): v is Exclude<CampaignKind, null> => v === 'camp' || v === 'scholarship' || v === 'scholarship_advice'

/** Rows come in the server's order: not yet shown first, then the newest. */
export async function fetchCampsAndBrands(): Promise<CampPost[]> {
  const { data, error } = await supabase.rpc('get_camps_and_brands' as never)
  if (error) throw error
  return spreadBrands((data ?? []) as unknown as CampPost[])
}

/** Never two in a row of one brand while another brand has one to show. */
export function spreadBrands<T extends { brand_id: string }>(list: T[]): T[] {
  const left = [...list]
  const out: T[] = []
  while (left.length) {
    const last = out[out.length - 1]?.brand_id
    const i = left.findIndex((x) => x.brand_id !== last)
    out.push(...left.splice(Math.max(i, 0), 1))
  }
  return out
}

export const chipOf = (kind: CampaignKind | undefined): CampsChip => (kind === 'camp' ? 'camps' : kind ? 'scholarships' : 'brands')

/** All and the kinds there is something of; none when there is one kind only. */
export function campsChips(posts: Pick<CampPost, 'kind'>[]): CampsChip[] {
  const has = new Set(posts.map((p) => chipOf(p.kind)))
  return has.size > 1 ? ['all', ...(['camps', 'scholarships', 'brands'] as const).filter((c) => has.has(c))] : []
}

/**
 * "Camp, promoted". The one place for the word (camps.promoted in the catalog):
 * the day a brand pays it becomes "Ad" (Legal 2026-12-28). A kind that could
 * not be read says only "Promoted": "Brand" could be false for a camp.
 */
export const promotedLabel = (kind: CampaignKind | undefined): string => tBrands(`camps.promoted.${kind === undefined ? 'unknown' : kind ?? 'brand'}`)

/**
 * The editor's answer to "What are you promoting?". Undefined = not answered:
 * a new campaign must answer, because the label and the safety line hang on it.
 * 'failed' = a saved campaign whose kind could not be read: nothing is published until it is.
 */
export interface KindState { status: 'ok' | 'loading' | 'failed'; value?: PostKind; retry?: () => void }

/** Where members find it, by what it is (design 2026-12-29). Before Hockia AI's guess, after the brand's own choice. */
export const needByKind = (kind: PostKind | null | undefined): Need | null => (kind === 'camp' ? 'training_recovery' : kind === 'scholarship' || kind === 'scholarship_advice' ? 'moving_abroad' : null)

/**
 * What the editor asks for in the photo, the title and the text. A camp or a
 * scholarship asks for dates, place and price; the brand's own products and an
 * ambassador search keep the texts of their goal (founder 2026-12-29).
 */
export function editorTexts(objective: OfferObjective | null | undefined, kind: PostKind | null | undefined) {
  if (objective !== 'ambassador' && kind && kind !== 'brand') {
    return {
      photoHint: tBrands(`offerEditor.byKind.photoHint.${kind}`),
      title: tBrands(`offerEditor.byKind.title.${kind}`),
      bodyLabel: tBrands(`offerEditor.byKind.bodyLabel.${kind}`),
      body: tBrands(`offerEditor.byKind.body.${kind}`),
      bodyHint: tBrands(`offerEditor.byKind.bodyHint.${kind}`),
    }
  }
  const goal = objective ?? 'offer'
  return {
    photoHint: tBrands('offerEditor.photoHint'),
    title: tBrands(`offerEditor.titlePlaceholders.${goal}`),
    bodyLabel: tBrands(goal === 'ask' ? 'offerEditor.bodyLabelAsk' : 'offerEditor.bodyLabel'),
    body: tBrands(`offerEditor.bodyPlaceholders.${goal}`),
    bodyHint: tBrands(goal === 'ask' ? 'offerEditor.bodyHintAsk' : 'offerEditor.bodyHint'),
  }
}

/** What stops publishing, in the brand's words; null when nothing does. */
export const kindProblem = (k: KindState): string | null => (k.status !== 'ok' ? tBrands('camps.kindUnread') : k.value ? null : tBrands('camps.kindMissing'))

/** The post's button, by what it is and what the brand asks for. */
export function campAction(p: Pick<CampPost, 'kind' | 'objective'>): string {
  return tBrands(`camps.action.${p.kind ?? p.objective}`)
}

/** The kind of one live campaign. Undefined when it could not be read: the page then keeps the safety line. */
export async function fetchCampaignKind(offerId: string): Promise<CampaignKind | undefined> {
  try {
    const { data, error } = await supabase.from('brand_offers').select('kind').eq('id', offerId).maybeSingle()
    if (error || !data) return undefined
    const kind = (data as unknown as { kind: unknown }).kind
    return isKind(kind) ? kind : null
  } catch { return undefined }
}

/** The signed-in brand's own kinds, for the editor. */
export async function fetchMyCampaignKinds(): Promise<Map<string, CampaignKind>> {
  const { data, error } = await supabase.rpc('get_my_brand_offer_kinds' as never)
  if (error) throw error
  return new Map(((data ?? []) as unknown as { id: string; kind: CampaignKind }[]).map((r) => [r.id, r.kind]))
}

export async function setCampaignKind(offerId: string, kind: CampaignKind): Promise<void> {
  const { error } = await supabase.rpc('set_brand_offer_kind' as never, { p_offer_id: offerId, p_kind: kind } as never)
  if (error) throw error
}

const ROLE_KEY = { player: 'players', coach: 'coaches', club: 'clubs', umpire: 'umpires' } as const satisfies Record<OfferRole, string>

/**
 * "Why am I seeing this?" from the brand's real choice: every role it named and
 * the place (Legal 2026-12-28). `direct`: opened from a link by someone outside
 * that choice, so it never says their profile was used.
 */
export function whyShown(o: Pick<MemberOffer, 'brand_name' | 'roles' | 'everywhere' | 'regions' | 'area'>, countryNames: string[], direct: boolean): string {
  const list = (items: string[], type: 'conjunction' | 'disjunction') =>
    isEnglish() && items.length > 1 ? `${items.slice(0, -1).join(', ')} ${type === 'conjunction' ? 'and' : 'or'} ${items[items.length - 1]}` : formatList(items, type)
  const who = list(o.roles.map((r) => tBrands(`memberOffers.role.${ROLE_KEY[r]}`).toLocaleLowerCase()), 'conjunction')
  const where = list([...(o.regions ?? []).map(offerRegionLabel), ...countryNames.map(countryInSentence)], 'disjunction')
  const audience = o.everywhere ? tBrands('camps.why.anywhere', { who })
    : o.area ? tBrands('camps.why.near', { who, area: o.area })
      : where ? tBrands('camps.why.liveIn', { who, where }) : who
  const brand = o.brand_name
  if (direct) return tBrands('camps.why.direct', { brand, audience })
  return tBrands(o.everywhere ? 'camps.why.byRole' : 'camps.why.byRoleAndPlace', { brand, audience })
}
