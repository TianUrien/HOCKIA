import { Fragment, useState } from 'react'
import { useLeaveForScreen } from '@/components/hockiaAi/useLeaveForScreen'
import { ChevronDown, Globe2, Check } from 'lucide-react'
import Avatar from '@/components/Avatar'
import RoleBadge from '@/components/RoleBadge'
import { ConditionalAvailabilityPill } from '@/components/AvailabilityPill'
import { isOpenToAvailability } from '@/lib/availabilityLabel'
import type { DiscoverResult } from '@/hooks/useDiscover'
import { getSpecializationLabel } from '@/lib/coachSpecializations'
import { useAuthStore } from '@/lib/auth'
import { isRecruitingViewer } from '@/lib/recruiterAccess'
import { useHockiaAiT } from '@/i18n/ns/hockiaAi'
import { hasEnumsKey, useEnumsT } from '@/i18n/ns/enums'
import { countryLabel, nationalityLabel, placeText } from '@/i18n/countryNames'
import { EuBadge } from '@/components/ui/NationalityBadges'
import { useCountries } from '@/hooks/useCountries'
import { hasEuPassport, nationalityCountries } from '@/lib/nationality'

interface DiscoverResultCardProps {
  result: DiscoverResult
  /** The search asked for this one role: every row has it, so no row says it. */
  roleAsked?: boolean
  /** The search asked for people who are open: same. */
  openAsked?: boolean
}

// Phase 4 MVP-A — fit-level visual treatment. emerald = positive accent,
// sky = neutral-positive, gray = muted. "Strong match" means strong against
// the search criteria, not a quality judgement of the person.
const FIT_LEVEL_PRESET: Record<NonNullable<DiscoverResult['fit_level']>, {
  labelKey: 'discover.fitStrong' | 'discover.fitGood' | 'discover.fitMoreInfo'
  pillBg: string
  pillText: string
}> = {
  strong_match: { labelKey: 'discover.fitStrong', pillBg: 'bg-emerald-50', pillText: 'text-emerald-700' },
  possible_match: { labelKey: 'discover.fitGood', pillBg: 'bg-hockia-soft', pillText: 'text-brand-text' },
  needs_more_info: { labelKey: 'discover.fitMoreInfo', pillBg: 'bg-gray-100', pillText: 'text-gray-600' },
}

/** Title-case a stored lowercase position word for display. */
function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** Claimed / directory pill for World-directory club rows. */
function WorldClubPill({ claimed }: { claimed: boolean }) {
  const t = useHockiaAiT()
  return (
    <span
      className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-medium flex-shrink-0 ${
        claimed ? 'bg-emerald-50 text-emerald-700' : 'bg-surface-muted text-ink-2'
      }`}
      title={claimed ? t('discover.claimedTitle') : t('discover.directoryTitle')}
    >
      <Globe2 className="w-2.5 h-2.5" aria-hidden="true" />
      {claimed ? t('discover.claimed') : t('discover.directory')}
    </span>
  )
}

/** One label / value line in the expanded "Key info" block. */
function KeyInfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-[3px]">
      <span className="text-[11px] text-gray-400 flex-shrink-0">{label}</span>
      <span className="text-xs text-gray-800 text-right truncate">{value}</span>
    </div>
  )
}

/**
 * A single Hockia AI search result — a flat list row, Apple-list style.
 *
 * No card box or shadow: rows are separated by the parent's hairline
 * dividers, which keeps a long result list light and scannable. Tapping the
 * row body opens the full profile; the chevron on the right expands an
 * in-place drawer.
 *
 * The compact row carries the full summary exactly once (name, role,
 * position, dual nationality, club, match strength, availability). The
 * drawer never repeats any of it — it holds only *additional* facts (Age,
 * Based in; Phase 3 adds Journey highlights, references, etc.).
 *
 * World-directory club rows carry no profile-shaped detail, so they render
 * as a plain navigation row with no expander.
 */
export default function DiscoverResultCard({ result, roleAsked = false, openAsked = false }: DiscoverResultCardProps) {
  const leaveFor = useLeaveForScreen()
  const t = useHockiaAiT()
  const te = useEnumsT()
  const [expanded, setExpanded] = useState(false)
  // Match language is recruiter-only (founder rule 2026-09-25): players and
  // coaches looking for a role never see "Strong / Good match" pills.
  const showFit = useAuthStore((s) => isRecruitingViewer(s.profile))

  const isWorldClub = result.result_type === 'world_club'
  const { countries } = useCountries()
  const euPassport = !isWorldClub && hasEuPassport(nationalityCountries([result.nationality_country_id, result.nationality2_country_id], countries))

  const handleNavigate = () => {
    if (isWorldClub) {
      if (result.claimed && result.claimed_profile_id) {
        leaveFor(`/clubs/id/${result.claimed_profile_id}?ref=discover`)
      } else if (result.country_code) {
        leaveFor(`/world/${result.country_code.toLowerCase()}?ref=discover`)
      } else {
        leaveFor('/world?ref=discover')
      }
      return
    }
    if (result.role === 'brand') leaveFor('/community/brands')
    else if (result.role === 'club') leaveFor(`/clubs/id/${result.id}?ref=discover`)
    else if (result.role === 'umpire') leaveFor(`/umpires/id/${result.id}?ref=discover`)
    else if (result.role === 'coach') leaveFor(`/coaches/id/${result.id}?ref=discover`)
    else leaveFor(`/players/id/${result.id}?ref=discover`)
  }

  const specializationLabel = !isWorldClub && result.role === 'coach' && result.coach_specialization
    ? getSpecializationLabel(result.coach_specialization, result.coach_specialization_custom)
    : null

  // Secondary line under the name: position(s) for a player, specialization
  // for a coach, league/region for a World-directory club.
  const positionLine = isWorldClub
    ? [result.league_name, result.province_name, countryLabel(result.base_country_name)].filter(Boolean).join(', ')
    : specializationLabel
      || [result.position, result.secondary_position].filter(Boolean).map(s => (hasEnumsKey(`position.${s}`) ? te(`position.${s}` as never) : cap(s as string))).join(', ')
      || null

  const nationality = !isWorldClub ? nationalityLabel(result.nationality_name) : null
  const nationality2 = !isWorldClub ? result.nationality2_name : null
  const baseLine = placeText(result.base_location) || countryLabel(result.base_country_name)
  const club = !isWorldClub ? result.current_club : null

  const fitPreset = showFit && result.fit_level ? FIT_LEVEL_PRESET[result.fit_level] : null

  const availabilityPill = !openAsked && !isWorldClub && isOpenToAvailability(result.role, result) ? (
    <ConditionalAvailabilityPill
      role={result.role}
      open_to_play={result.open_to_play}
      open_to_coach={result.open_to_coach}
      open_to_opportunities={result.open_to_opportunities}
      size="sm"
    />
  ) : null

  // Compact-row meta line — dual nationality only. The current club moved
  // into the Key info drawer: next to two nationalities it never had room
  // and only ever rendered as a useless one-letter truncation.
  const isPersonRole = !isWorldClub && (result.role === 'player' || result.role === 'coach')
  const metaItems: { flag?: string | null; text: string }[] = []
  if (nationality) metaItems.push({ flag: result.flag_emoji, text: nationality })
  // Production audit B22 — some profiles have the same nationality stored
  // twice (e.g. Argentine + Argentine). Skip the duplicate display rather
  // than render the same flag and label back-to-back.
  if (nationality2 && nationality2.toLowerCase() !== (nationality ?? '').toLowerCase()) {
    metaItems.push({ flag: result.flag_emoji2, text: nationality2 })
  }

  // Expanded drawer "Key info" — facts NOT on the compact row. Nationality
  // and availability appear above and are never repeated; current club
  // lives here (it doesn't fit above). The drawer is for additional
  // insight. (Phase 3 adds Journey highlights, references, and strengths.)
  const keyInfo: { label: string; value: string }[] = []
  if (result.age != null) keyInfo.push({ label: t('discover.age'), value: String(result.age) })
  if (baseLine) keyInfo.push({ label: t('discover.basedIn'), value: baseLine })
  if (isPersonRole) keyInfo.push({ label: t('discover.currentClub'), value: club || t('discover.noCurrentClub') })
  else if (club) keyInfo.push({ label: t('discover.currentClub'), value: club })

  // Phase 3 — rule-based Journey highlights, derived by the backend.
  const highlights = !isWorldClub ? (result.highlights ?? []) : []

  // World-club rows carry no profile-shaped detail — no expander for them.
  const canExpand = !isWorldClub && (keyInfo.length > 0 || highlights.length > 0)

  return (
    <div>
      <div className="flex items-center gap-2 px-4 py-3">
        {/* Body — tapping it opens the full profile. */}
        <button
          type="button"
          onClick={handleNavigate}
          className="flex-1 min-w-0 flex items-start gap-3 text-left"
        >
          <Avatar
            src={result.avatar_url}
            alt={result.full_name ?? undefined}
            initials={result.full_name?.charAt(0)}
            size="md"
            role={isWorldClub ? 'club' : result.role}
          />
          <div className="flex-1 min-w-0">
            {/* The name has the first line to itself and is never cut; what
                describes the row goes under it (iPhone review 2026-12-20). */}
            <p className="break-words text-[15px] font-semibold leading-5 text-ink-1" data-testid="ai-result-name">
              {result.full_name ?? t('discover.unknown')}
            </p>

            {positionLine && (
              <p className="text-xs text-gray-500 truncate mt-0.5">{positionLine}</p>
            )}

            {metaItems.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-xs text-gray-600">
                {metaItems.map((it, i) => (
                  <Fragment key={i}>
                    {i > 0 ? ' ' : null}
                    <span className="inline-flex items-center gap-1">
                      {it.flag && <span aria-hidden="true">{it.flag}</span>}
                      <span>{it.text}</span>
                    </span>
                  </Fragment>
                ))}
                {euPassport && <EuBadge surface="light" />}
              </div>
            )}

            {(isWorldClub || !roleAsked || fitPreset || availabilityPill) && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5" data-testid="ai-result-tags">
                {isWorldClub ? (
                  <WorldClubPill claimed={!!(result.claimed && result.claimed_profile_id)} />
                ) : !roleAsked && (
                  <RoleBadge role={result.role} className="flex-shrink-0" />
                )}
                {fitPreset && (
                  <span
                    className={`inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-medium whitespace-nowrap ${fitPreset.pillBg} ${fitPreset.pillText}`}
                  >
                    {t(fitPreset.labelKey)}
                  </span>
                )}
                {availabilityPill}
              </div>
            )}

            {/* International-experience provenance — the honesty contract on
                the card itself. Verified shows the matched career entry;
                a bio mention is ALWAYS labelled unverified. Colours meet AA
                on their tints (emerald-700/amber-800 post token pass). */}
            {result.provenance === 'verified' && (
              <p className="mt-1 flex items-center gap-1 text-xs">
                <span className="inline-flex items-center rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                  {t('discover.verified')}
                </span>
                {result.provenance_label && (
                  <span className="truncate text-gray-700">{result.provenance_label}</span>
                )}
              </p>
            )}
            {result.provenance === 'self_described' && (
              <p className="mt-1 text-xs">
                <span className="inline-flex items-center rounded-full bg-surface-grouped px-1.5 py-0.5 text-[10px] font-semibold text-ink-2">
                  {t('discover.bioMention')}
                </span>
              </p>
            )}
          </div>
        </button>

        {/* Expander — chevron on the right, Apple-list style. */}
        {canExpand && (
          <button
            type="button"
            onClick={() => setExpanded(e => !e)}
            aria-label={expanded ? t('discover.hideDetails') : t('discover.showDetails')}
            className="relative flex-shrink-0 w-9 h-9 before:absolute before:-inset-1 before:content-[''] flex items-center justify-center rounded-full border border-gray-200 text-gray-400 hover:border-hockia-primary/40 hover:text-hockia-primary transition-colors"
          >
            <ChevronDown
              className={`w-4 h-4 transition-transform duration-300 ${expanded ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          </button>
        )}
      </div>

      {/* Drawer — grid-rows 0fr→1fr animates to natural height. */}
      {canExpand && (
        <div
          className={`grid transition-[grid-template-rows] duration-300 ease-out ${
            expanded ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
          }`}
        >
          <div className="overflow-hidden">
            <div className="px-4 pb-3 pt-0.5 space-y-3">
              {keyInfo.length > 0 && (
                <section>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400 mb-0.5">
                    {t('discover.keyInfo')}
                  </p>
                  <div>
                    {keyInfo.map(row => (
                      <KeyInfoRow key={row.label} label={row.label} value={row.value} />
                    ))}
                  </div>
                </section>
              )}
              {highlights.length > 0 && (
                <section>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400 mb-1">
                    {t('discover.highlights')}
                  </p>
                  <ul className="space-y-1">
                    {highlights.map((h, i) => (
                      <li
                        key={i}
                        className="flex items-start gap-1.5 text-xs text-gray-700 leading-snug"
                      >
                        <Check className="w-3.5 h-3.5 text-emerald-600 mt-px flex-shrink-0" aria-hidden="true" />
                        <span>{h}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
