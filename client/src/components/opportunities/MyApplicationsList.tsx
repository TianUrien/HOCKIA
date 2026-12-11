import { useMemo, useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { Chip } from '@/components/ui/Chip'
import { EntityAvatar } from '@/components/ui/EntityAvatar'
import { ConversationSkeleton } from '@/components/Skeleton'
import { useMyApplicationsAll, type MyApplicationRow } from '@/hooks/useMyApplicationsAll'
import { buttonClassName } from '@/components/ui/buttonClasses'
import { dayFirst } from '@/lib/dayFirst'
import { APPLICATION_TONE_CLASS, applicationStatusPill, roleHeadline } from '@/lib/opportunityCopy'
import { APPLICATION_STATUS_LABELS } from '@/lib/applicationStatus'
import { useOpportunitiesT } from '@/i18n/ns/opportunities'
import { countryLabel } from '@/i18n/countryNames'

export type ApplicationsSegment = 'active' | 'closed'

interface MyApplicationsListProps {
  /** 'tab' = inside the Opportunities page (Active | Archived as chips); 'page' = the standalone screen. */
  variant: 'tab' | 'page'
  initialSegment?: ApplicationsSegment
  /** Empty Active state: "Browse opportunities". */
  onBrowse: () => void
}

/**
 * The member's applications: Active | Archived, one card each, and the "No
 * reply after two weeks?" help. Shared by the Applied tab of the phone
 * Opportunities page (founder 2026-12-11: Applied is a tab in place) and the
 * standalone My applications screen. Long text: title two lines, club line
 * one line; the status and "Applied <date>" are never cut.
 */
export function MyApplicationsList({ variant, initialSegment = 'active', onBrowse }: MyApplicationsListProps) {
  const t = useOpportunitiesT()
  const navigate = useNavigate()
  const location = useLocation()
  const { rows, loading } = useMyApplicationsAll()
  const [segment, setSegment] = useState<ApplicationsSegment>(initialSegment)

  const active = useMemo(() => rows.filter((r) => r.active), [rows])
  const closed = useMemo(() => rows.filter((r) => !r.active), [rows])
  const list = segment === 'active' ? active : closed
  const waitingLongest = active.find((r) => r.status === 'pending' && applicationStatusPill(r.status, r.appliedAt, r.roleOpen).waitingLong === true)

  const renderRow = (r: MyApplicationRow) => {
    const live = applicationStatusPill(r.status, r.appliedAt, r.roleOpen)
    // Archived outcomes are grey whatever the status was (approved rule; design review 2026-12-11).
    const pill = r.active ? live : { ...live, tone: 'grey' as const }
    // Title first, then position · team (the role title was missing, so two
    // roles for the same position read identically).
    const role = r.title ? roleHeadline({ position: r.position, title: r.title, opportunity_type: r.opportunityType ?? 'player', gender: r.gender }) : null
    const headline = role?.title ?? t('applications.unavailable')
    const sub = [r.club?.name, countryLabel(r.country)].filter(Boolean).join(', ')
    const applied = dayFirst(r.appliedAt)
    // Card (rebrand page 20 · My applications): crest, title, club, then
    // the status chip and "Applied <day>". In review violet with a dot,
    // Shortlisted green, Not this time and other endings neutral grey.
    return (
      <li key={r.id} data-testid="application-row" data-tone={pill.tone}>
        <button
          type="button"
          onClick={() => r.title && navigate(`/opportunities/${r.opportunityId}`, { state: { from: location.pathname } })}
          className="flex w-full flex-col gap-3 rounded-[20px] border border-line bg-white p-4 text-left shadow-card active:bg-surface-subtle"
        >
          <span className="flex w-full items-center gap-3">
            <EntityAvatar src={r.club?.avatarUrl} name={r.club?.name} role={r.club?.role ?? 'club'} size={44} />
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 break-words font-display text-[17px] font-bold leading-[22px] text-ink-1" data-testid="application-role-title">{headline}</span>
              {role?.detail && <span className="block truncate text-secondary text-ink-2">{role.detail}</span>}
              {sub && <span className="block truncate text-secondary text-ink-2">{sub}</span>}
            </span>
            {r.title && <ChevronRight className="h-[18px] w-[18px] shrink-0 text-ink-4" strokeWidth={1.6} data-testid="application-row-chevron" />}
          </span>
          {r.hasClubNote ? (
            <span className="flex w-full items-center gap-2 text-secondary" data-testid="club-note-line">
              <span className={`shrink-0 rounded-full px-2.5 py-1 text-caption font-semibold ${APPLICATION_TONE_CLASS.grey}`}>{APPLICATION_STATUS_LABELS.rejected}</span>
              <span className="truncate font-semibold text-hockia-primary">{t('applications.readClubNote')}</span>
            </span>
          ) : (
            <span className="flex w-full items-center justify-between gap-2 text-secondary">
              <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-caption font-semibold ${APPLICATION_TONE_CLASS[pill.tone]}`} data-testid="application-status">
                {pill.tone === 'neutral' && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />}
                {pill.label}
              </span>
              {applied && <span className="shrink-0 whitespace-nowrap text-caption text-ink-3" data-testid="application-applied">{t('applications.appliedOn', { date: applied })}</span>}
            </span>
          )}
        </button>
      </li>
    )
  }

  return (
    <>
      {variant === 'tab' ? (
        <div className="flex gap-2 px-5 pb-1 pt-1" role="group" aria-label={t('applications.segmentAria')} data-testid="applications-segment-chips">
          <Chip label={t('list.chipCount', { label: t('applications.active'), count: active.length })} selected={segment === 'active'} onClick={() => setSegment('active')} />
          <Chip label={t('list.chipCount', { label: t('applications.archived'), count: closed.length })} selected={segment === 'closed'} onClick={() => setSegment('closed')} />
        </div>
      ) : (
        <div className="px-5 pb-1.5 pt-2">
          <SegmentedControl<ApplicationsSegment>
            ariaLabel={t('applications.segmentAria')}
            value={segment}
            onChange={setSegment}
            options={[
              { value: 'active', label: t('applications.active'), count: active.length },
              { value: 'closed', label: t('applications.archived'), count: closed.length },
            ]}
          />
        </div>
      )}

        {loading ? (
          <div><ConversationSkeleton /><ConversationSkeleton /></div>
        ) : list.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <p className="text-row font-semibold text-ink-1">{segment === 'active' ? t('applications.emptyActiveTitle') : t('applications.emptyArchivedTitle')}</p>
            <p className="mt-1 text-secondary text-ink-2">
              {segment === 'active' ? t('applications.emptyActiveBody') : t('applications.emptyArchivedBody')}
            </p>
            {segment === 'active' && (
              <button type="button" onClick={onBrowse} className={buttonClassName({ variant: 'primary', size: 'large', radius: 'rounded-full', className: 'mt-4' })}>
                {t('applications.browse')}
              </button>
            )}
          </div>
        ) : (
          <ul className="flex flex-col gap-3 px-4 pt-2" data-testid="applications-list">
            {list.map(renderRow)}
          </ul>
        )}

        {segment === 'active' && waitingLongest?.club && (
          <div className="px-5 pt-5">
            <div className="rounded-card bg-surface-muted px-4 py-3.5" data-testid="no-reply-help">
              <p className="text-row font-semibold text-ink-1">{t('applications.noReplyTitle')}</p>
              <p className="mt-1 text-secondary text-ink-2">
                {t('applications.noReplyBody')}
              </p>
              {/* Link button (Figma Button, Style: Link, Small): brand text, no chevron. */}
              <button
                type="button"
                onClick={() => navigate(`/messages?new=${waitingLongest.club!.id}`, { state: { from: location.pathname } })}
                className={buttonClassName({ variant: 'link', size: 'small', className: 'mt-1 !px-0' })}
                data-testid="no-reply-message-link"
              >
                {t('applications.messageClub', { club: waitingLongest.club.name })}
              </button>
            </div>
          </div>
        )}
    </>
  )
}
