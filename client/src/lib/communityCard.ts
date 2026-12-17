/**
 * Community photo-first cards + preview (Figma "New Hockia 2 · Draft",
 * Community production handoff v1, section 19:191, spec 26:1020). Pure
 * helpers so the grid card, the club card and the preview read the same
 * words for the same member.
 */
import { brandCategoryLabel, coachSpecialtyLabel, positionLabel } from '@/lib/identity'
import { getInitials } from '@/lib/utils'
import { tCommunity } from '@/i18n/ns/community'
import { tEnums } from '@/i18n/ns/enums'
import { intlLocale, isEnglish } from '@/i18n/format'
import { countryLabel } from '@/i18n/countryNames'
import { umpireLevelLabel } from '@/lib/umpireLabels'

export type CommunityRole = 'player' | 'coach' | 'club' | 'brand' | 'umpire'

/** Fields the helpers read — a structural subset of the Community row. */
export interface CardMember {
  id: string
  full_name: string | null
  role: CommunityRole
  avatar_url: string | null
  position?: string | null
  secondary_position?: string | null
  playing_category?: string | null
  coaching_categories?: string[] | null
  coach_specialization?: string | null
  coach_specialization_custom?: string | null
  umpire_level?: string | null
  brand_category?: string | null
  brand_logo_url?: string | null
  current_club?: string | null
  base_location?: string | null
  base_country_id?: number | null
  nationality_country_id?: number | null
  nationality2_country_id?: number | null
  available_from?: string | null
  open_to_play?: boolean | null
  open_to_coach?: boolean | null
  year_founded?: number | null
}

/** The team a player plays in, as the card says it ("Men’s", "Women’s"). */
const TEAM_KEYS = ['adult_men', 'adult_women', 'mixed', 'girls', 'boys'] as const
type TeamKey = (typeof TEAM_KEYS)[number]

export function teamLabel(category: string | null | undefined): string | null {
  if (!category || !(TEAM_KEYS as readonly string[]).includes(category)) return null
  return tCommunity(`card.team.${category as TeamKey}`)
}

/** Month names for card dates: en-GB in English (unchanged copy), the interface language otherwise. */
function cardDateLocale(): string {
  return isEnglish() ? 'en-GB' : intlLocale()
}

/**
 * Card line 2: "Midfielder · Men’s", "Coach · Head coach",
 * "Umpire · FIH Level 2", "Brand · Equipment". Never empty.
 */
export function cardRoleLine(m: CardMember): string {
  switch (m.role) {
    case 'player': {
      const position = positionLabel(m.position) ?? tEnums('role.player')
      const team = teamLabel(m.playing_category)
      return team ? tCommunity('card.roleLine.player', { position, team }) : position
    }
    case 'coach': {
      const spec = coachSpecialtyLabel(m.coach_specialization ?? null, m.coach_specialization_custom ?? null)
      const plain = tEnums('role.coach')
      return spec && spec !== plain && spec !== tEnums('coachSpecialization.other_coach') ? tCommunity('card.roleLine.coach', { specialty: spec }) : plain
    }
    case 'umpire':
      return umpireLevelLabel(m.umpire_level) ? tCommunity('card.roleLine.umpire', { level: umpireLevelLabel(m.umpire_level) ?? '' }) : tEnums('role.umpire')
    case 'brand': {
      const cat = brandCategoryLabel(m.brand_category ?? null)
      return cat ? tCommunity('card.roleLine.brand', { category: cat }) : tEnums('role.brand')
    }
    default:
      return tEnums('role.club')
  }
}

/** The city part of a free-text location ("Buenos Aires, Argentina" → "Buenos Aires"). */
export function cityOf(location: string | null | undefined): string | null {
  const city = location?.split(',')[0]?.trim()
  return city ? city : null
}

type CountryLike = { id: number; code: string; name: string; common_name: string | null; flag_emoji: string | null }

/** Country names people type that differ from the countries table. */
const COUNTRY_ALIASES: Record<string, string> = { uk: 'GB', 'united kingdom': 'GB', england: 'GB', scotland: 'GB', wales: 'GB', usa: 'US', 'united states': 'US', holland: 'NL' }

const POSTCODE = /^(?=.*\d)[A-Za-z0-9 -]{2,9}$/ // "BR3 3BP", "1425", "SW1A 1AA"

export interface DisplayPlace {
  /** The city or locality, never a postcode or a region string. */
  city: string | null
  /** The country name, shown when there is no city. */
  country: string | null
  flag: string | null
}

/**
 * Where a member is, for cards and the preview (Figma spec 26:1046): the city
 * from the location text, the flag of the country. Postcodes ("BR3 3BP"),
 * regions ("Metropolitan City of Rome Capital") and state codes ("VIC") are
 * dropped; with no city, the country name stands in.
 */
export function displayPlace(location: string | null | undefined, countryId: number | null | undefined, countries: CountryLike[]): DisplayPlace {
  const segments = (location ?? '').split(',').map((x) => x.trim()).filter(Boolean)
  const matchCountry = (seg: string): CountryLike | undefined => {
    const key = seg.toLowerCase()
    const alias = COUNTRY_ALIASES[key]
    return countries.find((c) => (alias ? c.code === alias : c.name.toLowerCase() === key || c.common_name?.toLowerCase() === key))
  }
  let country = typeof countryId === 'number' ? countries.find((c) => c.id === countryId) : undefined
  if (!country) for (const seg of [...segments].reverse()) { country = matchCountry(seg); if (country) break }
  const first = segments[0]
  let city: string | null = null
  if (first && !POSTCODE.test(first) && !matchCountry(first)) {
    // "Melbourne VIC" → "Melbourne"; "Golden Grove SA" → "Golden Grove".
    city = first.replace(/\s+[A-Z]{2,3}$/, '').trim() || null
    if (city && city.length < 3) city = null // two-letter stubs are codes, not cities
    // "kisumu" → "Kisumu": only a city typed all lowercase is touched.
    if (city && city === city.toLowerCase()) city = city.replace(/(^|[\s-])(\p{L})/gu, (_m, sep: string, ch: string) => sep + ch.toUpperCase())
  }
  return { city, country: country ? countryLabel(country.common_name || country.name) : null, flag: country?.flag_emoji ?? null }
}

/** "🇮🇹 Rome" — or "🇮🇹 Italy" with no city; null when nothing is known. */
export function placeLabel(place: DisplayPlace, withCountry = false): string | null {
  const where = place.city ? (withCountry && place.country ? `${place.city}, ${place.country}` : place.city) : place.country
  const out = [place.flag, where].filter(Boolean).join(' ')
  return out || null
}

/**
 * Card line 3: "22 · 🇦🇷 Buenos Aires". The age is the server age (hidden when
 * unknown); the flag is the country the member is based in; either half can
 * be missing. Null when there is nothing to say.
 */
export function cardPlaceLine(age: number | null | undefined, place: string | null | undefined): string | null {
  const parts = [typeof age === 'number' ? String(age) : null, place || null].filter(Boolean)
  return parts.length > 0 ? parts.join(', ') : null
}

/** Up to two initials for the no-photo monogram. */
export function initialsOf(name: string | null | undefined): string {
  // One rule app-wide (lib/utils getInitials): letters only, bracketed tags
  // dropped ("[QA] Safe Area" → SA, "QA Test Club 03" → QC).
  return getInitials(name)
}

/**
 * No-photo background per role (rebrand 2026-10-25, Gradient/Role/* and
 * --gradient-role-* in globals.css): the role colour, lighter top-left to
 * darker bottom-right. Player turf, coach cyan, club blue, brand rust,
 * umpire ink.
 */
const ROLE_GRADIENT: Record<CommunityRole, [string, string]> = {
  player: ['rgb(38, 127, 73)', 'rgb(13, 51, 28)'],
  coach: ['rgb(16, 151, 183)', 'rgb(3, 61, 75)'],
  umpire: ['rgb(39, 35, 61)', 'rgb(13, 12, 23)'],
  brand: ['rgb(194, 77, 38)', 'rgb(80, 30, 13)'],
  club: ['rgb(49, 119, 255)', 'rgb(18, 48, 113)'],
}

/** The two gradient stops for a role (the no-photo SVG in RolePlaceholder). */
export function roleGradientStops(role: string | null | undefined): [string, string] {
  return ROLE_GRADIENT[role as CommunityRole] ?? ROLE_GRADIENT.player
}

export function roleGradient(role: CommunityRole): string {
  const [from, to] = ROLE_GRADIENT[role] ?? ROLE_GRADIENT.player
  return `linear-gradient(127deg, ${from} 0%, ${to} 71.4%)`
}

/** The preview's no-photo area uses the same colours on the taller frame. */
export function rolePreviewGradient(role: CommunityRole): string {
  const [from, to] = ROLE_GRADIENT[role] ?? ROLE_GRADIENT.player
  return `linear-gradient(180deg, rgba(15, 15, 20, 0) 55%, rgba(15, 15, 20, 0.7) 100%), linear-gradient(135deg, ${from} 14%, ${to} 86%)`
}

/**
 * Club card variant (Figma Card / Club wide 12:41): a cover photo wins; else
 * the crest on its colour ("Cover=Crest"); else the brand gradient with a
 * monogram ("Cover=None").
 */
export type ClubCover = 'photo' | 'crest' | 'none'

export function clubCover(coverUrl: string | null | undefined, crestUrl: string | null | undefined): ClubCover {
  if (coverUrl) return 'photo'
  if (crestUrl) return 'crest'
  return 'none'
}

/** Brand gradient for Cover=None, and the stand-in for a crest without a stored colour. */
export const CLUB_BRAND_GRADIENT = 'linear-gradient(152deg, rgb(124, 58, 237) 7%, rgb(52, 18, 120) 79%)'

/** "rgb(r, g, b)" → the Cover=Crest gradient (crest colour, darkened towards the bottom right). */
export function crestGradient(hex: string | null | undefined): string {
  const rgb = parseHex(hex)
  if (!rgb) return CLUB_BRAND_GRADIENT
  const dark = rgb.map((v) => Math.round(v * 0.38))
  return `linear-gradient(180deg, rgba(0, 0, 0, 0) 50%, rgba(0, 0, 0, 0.35) 100%), linear-gradient(152deg, rgb(${rgb.join(', ')}) 7%, rgb(${dark.join(', ')}) 79%)`
}

function parseHex(hex: string | null | undefined): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex?.trim() ?? '')
  if (!m) return null
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/**
 * Club card meta: "Recruiting · Defender, Forward" while the club has an
 * open role (no counts — players never see counts), else
 * "Serie A Elite · 🇮🇹 Rome, Italy" (league · flag place).
 */
export function clubMetaLine(opts: {
  recruiting: boolean
  positions: string[]
  league: string | null
  /** placeLabel() of the club ("🇮🇹 Rome"). */
  place: string | null
}): string {
  if (opts.recruiting) {
    const roles = opts.positions.map((p) => (p === 'coach' ? tEnums('role.coach') : positionLabel(p) ?? p)).filter(Boolean)
    const unique = [...new Set(roles)]
    return unique.length > 0 ? tCommunity('card.recruitingFor', { positions: unique.join(', ') }) : tCommunity('card.recruiting')
  }
  return [opts.league, opts.place].filter(Boolean).join(', ') || tEnums('role.club')
}

/**
 * "Available" fact (players and coaches, visible to everyone — founder ruling
 * 2026-10-11): "Now" when open and no later date, "From Jan" for a future
 * date in the next twelve months, "From Jan 2028" beyond that; null when
 * the member hasn't said they're open.
 */
export function availableLabel(m: CardMember, now = new Date()): string | null {
  const open = m.role === 'coach' ? m.open_to_coach : m.open_to_play
  if (!open) return null
  const from = m.available_from ? new Date(m.available_from) : null
  if (!from || Number.isNaN(from.getTime()) || from <= now) return tCommunity('card.availableNow')
  const month = from.toLocaleDateString(cardDateLocale(), { month: 'short', timeZone: 'UTC' })
  const withinYear = from.getTime() - now.getTime() < 330 * 24 * 3600 * 1000
  return withinYear ? tCommunity('card.availableFrom', { month }) : tCommunity('card.availableFromYear', { month, year: from.getUTCFullYear() })
}

/** "Friends since Sep 2026". */
export function friendsSinceLabel(acceptedAt: string | null | undefined): string | null {
  if (!acceptedAt) return null
  const d = new Date(acceptedAt)
  if (Number.isNaN(d.getTime())) return null
  return tCommunity('card.friendsSince', { date: d.toLocaleDateString(cardDateLocale(), { month: 'short', year: 'numeric', timeZone: 'UTC' }) })
}

/** "3 friends in common" / "1 friend in common". */
export function inCommonCountLabel(n: number): string | null {
  if (n <= 0) return null
  return tCommunity('card.inCommon', { count: n })
}

/** "3 of your friends play here" / "1 of your friends plays here". */
export function friendsHereLabel(n: number): string | null {
  if (n <= 0) return null
  return tCommunity('card.friendsHere', { count: n })
}

/**
 * Eased photo scrim (finish pass): 7 stops on a cubic ease-in-out between two
 * positions, so the dark-to-clear edge never shows a band. `from`/`to` are
 * percentages down the image; alpha runs fromAlpha → toAlpha.
 */
export function easedScrim(from: number, to: number, fromAlpha: number, toAlpha: number, rgb = '15, 15, 20'): string[] {
  const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
  return Array.from({ length: 7 }, (_, i) => {
    const t = i / 6
    const alpha = fromAlpha + (toAlpha - fromAlpha) * ease(t)
    return `rgba(${rgb}, ${alpha.toFixed(3)}) ${(from + (to - from) * t).toFixed(1)}%`
  })
}

/** linear-gradient(180deg, …) from one or more eased segments. */
export function scrimGradient(...segments: string[][]): string {
  return `linear-gradient(180deg, ${segments.flat().join(', ')})`
}

/** Person cards: clear to 40 %, then eased to 82 % ink at the bottom (Card / Member photo). */
export const CARD_SCRIM = scrimGradient(easedScrim(40, 100, 0, 0.82))
/** Preview photo: a light top shade for the controls, clear middle, eased bottom for the name. */
export const PHOTO_SCRIM = scrimGradient(easedScrim(0, 18, 0.45, 0), easedScrim(55, 100, 0, 0.85))
/** Club cover: purple-tinted, eased (Card / Club wide). */
export const CLUB_COVER_SCRIM = scrimGradient(easedScrim(0, 30, 0.35, 0, '26, 10, 69'), easedScrim(45, 100, 0, 0.9, '26, 10, 69'))

/** Finish pass tokens. */
export const HAIRLINE_ON_PHOTO = 'shadow-[inset_0_0_0_0.5px_rgba(255,255,255,0.10)]'
export const LIGHT_SHADOW = 'shadow-[0_1px_2px_rgba(15,15,20,0.06),0_10px_28px_rgba(15,15,20,0.10)]'
export const GLASS = 'backdrop-blur-[20px] backdrop-saturate-[1.8] shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]'
/** Press: 0.97 with a light spring. */
export const PRESS = 'transition-transform duration-300 ease-[cubic-bezier(0.34,1.36,0.64,1)] active:scale-[0.97]'
