import type { Vacancy } from '@/lib/supabase'
import { EntityAvatar } from '@/components/ui/EntityAvatar'
import { CrestTile } from '@/components/opportunities/RoleCover'
import { CATEGORY_DOT_CLASSES, categoryFamily, genderPill, isDefaultRoleTitle, isPaid, roleBenefits, roleHeadline, whenLine } from '@/lib/opportunityCopy'
import { positionLabel } from '@/lib/identity'
import { cardFooterStatus } from '@/lib/opportunityRails'
import { usePressSpring } from '@/hooks/usePressSpring'
import { useRolePrefetch } from '@/hooks/useRolePrefetch'
import { getImageUrl } from '@/lib/imageUrl'
import { Trans } from 'react-i18next'
import { useOpportunitiesT } from '@/i18n/ns/opportunities'
import { ClubPlaceLine } from './ClubPlaceLine'
import { countryLabel } from '@/i18n/countryNames'

export interface RoleCardProps {
  vacancy: Vacancy
  clubName: string
  clubLogo: string | null
  /** 'club' or 'coach' — the crest shape: tile for a club, circle for an independent coach. */
  publisherRole: string | null | undefined
  countryFlag: string | null
  league: string | null
  /** The viewer already applied: the footer status reads "Applied 21 Nov". */
  applied: boolean
  /** When they applied (ISO); without it the footer says just "Applied". */
  appliedAt?: string | null
  /** The whole card opens the role detail; Apply lives only in the detail bottom bar. */
  onOpen: () => void
  /** A coach who posted for the club (lib/opportunityIdentity): the "Posted by" capsule. */
  postedBy?: { name: string; avatar: string | null } | null
  now?: Date
}

/**
 * Card / Opportunity (Figma 146:104, Opportunities v2): crest tile 52 ·
 * role title 17 · "Club, 🇮🇪 City" · league on its own line, then the "Posted by" capsule
 * when a coach posted for the club, the category chip (dot + label, the
 * team's own colour; Girls/Boys = outline) and up to three package chips,
 * and a footer "Starts …, duration" + a status that is never empty (Applied
 * 21 Nov / New / Closes in N days / Posted 3 weeks ago). Long content
 * (founder 2026-12-11): title two lines, club line one, league one, chips two rows at
 * most, and the status on the right is never cut. One tap target (founder ruling 2026-10-04): the card
 * opens the detail, Apply lives there. No save (ruling 2026-09-20, kept
 * 16 Oct 2026). No level, no counts, no reply time.
 */
export function RoleCard({ vacancy, clubName, clubLogo, publisherRole, countryFlag, league, applied, appliedAt = null, onOpen, postedBy = null, now }: RoleCardProps) {
  const t = useOpportunitiesT()
  const press = usePressSpring<HTMLButtonElement>()
  const prefetch = useRolePrefetch(vacancy.id, press.ref)
  const pill = genderPill(vacancy.gender)
  const family = categoryFamily(vacancy.gender)
  const youth = vacancy.gender === 'Girls' || vacancy.gender === 'Boys'
  const headline = roleHeadline(vacancy)
  // A player opportunity names its position as the first chip, unless the title already is the position (fault 55).
  const position = vacancy.opportunity_type === 'player' && vacancy.position && vacancy.title?.trim() && !isDefaultRoleTitle(vacancy.title, vacancy.position) ? positionLabel(vacancy.position) : null
  const spoken = position ? `${headline.title}, ${position}` : headline.title
  const city = vacancy.location_city?.trim() || countryLabel(vacancy.location_country?.trim()) || ''
  const place = countryFlag && city ? `${countryFlag} ${city}` : city
  const packageChips = [...(isPaid(vacancy) ? [t('list.paidChip')] : []), ...roleBenefits(vacancy).map((b) => b.label), ...(vacancy.custom_benefits ?? [])]
  const status = cardFooterStatus(vacancy, applied ? appliedAt ?? '' : null, now)
  const isCoachCircle = publisherRole === 'coach'

  return (
    <article className="flex h-full flex-col rounded-[24px] border-[0.5px] border-[rgba(15,15,20,0.06)] bg-white px-4 pb-3.5 pt-4 shadow-[0_8px_12px_rgba(15,15,20,0.08),0_1px_1px_rgba(15,15,20,0.05)] lg:transition-[transform,box-shadow] lg:duration-200 lg:hover:-translate-y-0.5 lg:hover:shadow-[0_14px_24px_rgba(15,15,20,0.12),0_1px_1px_rgba(15,15,20,0.05)]" data-testid="role-card" data-status={applied ? 'applied' : 'open'}>
      <button
        ref={press.ref}
        type="button"
        onClick={onOpen}
        {...press.handlers}
        {...prefetch.handlers}
        className="flex w-full flex-1 flex-col items-stretch text-left [transform-origin:center] [will-change:transform]"
        aria-label={applied ? t('list.cardAriaApplied', { title: spoken, club: clubName }) : t('list.cardAria', { title: spoken, club: clubName })}
        data-testid="role-card-open"
      >
        <div className="flex items-start gap-3">
          {isCoachCircle
            ? <EntityAvatar src={clubLogo} name={clubName} role="coach" size={52} />
            : <CrestTile src={clubLogo} name={clubName} size={52} radius={14} />}
          <div className="min-w-0 flex-1 pt-0.5">
            <p className="line-clamp-2 break-words text-body font-semibold text-ink-1">{headline.title}</p>
            <ClubPlaceLine club={clubName} place={place} className="text-secondary text-ink-2" testId="role-card-subline" />
            {league && <p className="truncate text-secondary text-ink-2" data-testid="role-card-league">{league}</p>}
          </div>
        </div>

        {postedBy && (
          <span className="mt-3 inline-flex max-w-full items-center gap-1.5 self-start rounded-full bg-surface-subtle py-[5px] pl-1.5 pr-3 text-secondary text-ink-2" data-testid="role-posted-by">
            <span className="shrink-0"><EntityAvatar src={postedBy.avatar ? getImageUrl(postedBy.avatar, 'avatar-sm') ?? postedBy.avatar : null} name={postedBy.name} role="coach" size={22} /></span>
            {/* One line in every language: the label never wraps or shrinks, a long
                name is the only part that shortens. The coach's own title lives on
                the role detail, where it has room (founder 2026-12-02). */}
            <Trans t={t} i18nKey="list.postedByCapsule" values={{ name: postedBy.name }} components={{ label: <span className="shrink-0 whitespace-nowrap" />, name: <span className="min-w-0 truncate font-semibold text-ink-1" /> }} />
          </span>
        )}

        {/* Two rows of chips at most: what does not fit is on the detail page. */}
        {(position || pill || packageChips.length > 0) && (
        <div className="mt-3 flex max-h-[60px] flex-wrap items-center gap-1.5 overflow-hidden" data-testid="role-card-package">
          {position && <span className="inline-flex h-[27px] max-w-full items-center truncate rounded-full bg-brand-soft px-2.5 text-secondary font-semibold text-brand-text" data-testid="role-card-position">{position}</span>}
          {pill && family && (
            <span
              className={`inline-flex h-[27px] items-center gap-1.5 rounded-full px-2.5 text-secondary font-semibold ${youth ? `border-[1.25px] ${pill.className.split(' ').filter((c) => c.startsWith('text-')).join(' ')} border-current` : pill.className}`}
              data-testid="category-tag"
            >
              <span aria-hidden="true" className={`h-[7px] w-[7px] rounded-full ${CATEGORY_DOT_CLASSES[family]}`} />
              {pill.label}
            </span>
          )}
          {packageChips.map((label) => (
            <span key={label} className="inline-flex h-[27px] max-w-full items-center truncate rounded-full bg-surface-muted px-2.5 text-caption text-ink-2">{label}</span>
          ))}
        </div>
        )}

        {/* mt-auto: in the desktop grid the footers of one row line up, whatever sits above. */}
        <div className="mt-auto pt-3">
        <div className="flex items-center gap-2 border-t border-line pt-3 text-caption">
          <span className="min-w-0 flex-1 truncate text-ink-3">{whenLine(vacancy)}</span>
          <span
            className={`shrink-0 whitespace-nowrap ${status.tone === 'brand' ? 'font-semibold text-brand-primary' : status.tone === 'amber' ? 'font-semibold text-status-warning' : status.tone === 'quiet' ? 'text-ink-2' : 'text-ink-1'}`}
            data-testid={applied ? 'role-card-applied' : vacancy.application_deadline ? 'role-card-apply-by' : 'role-card-status'}
          >
            {status.label}
          </span>
        </div>
        </div>
      </button>
    </article>
  )
}
