import { ChevronRight, Medal, Trophy, type LucideIcon } from 'lucide-react'
import { STATUS_TONE_PILL } from '@/lib/statusTone'
import { useOpportunitiesT } from '@/i18n/ns/opportunities'
import { closedRoleDate, closedRoleMeta, closedRoleOwnStatus, coachingRolesPostedLine, type ClosedCoachingRole } from '@/lib/coachRoles'

/**
 * Opportunities · Roles for a candidate coach when no coaching role is open
 * (Figma D6.2 377:614, DEV NOTE 378:313–314). The honest state: nothing is
 * open, the alert card ("Notify me" / "Alert on"), how many were posted this
 * year, two things that
 * make the coach stronger for the next role (each only while it is missing),
 * and the last two roles that closed. Player rules: no match, no counts of
 * other applicants, no Save; the coach's own status on a closed role is grey.
 */
export interface CoachRolesEmptyStateProps {
  /** Coaching roles posted this year; null when it could not be read. */
  postedThisYear: number | null
  recentlyClosed: ClosedCoachingRole[]
  /** The coach's own application status per role id. */
  ownStatuses: Record<string, string>
  careerEntryCount: number
  acceptedReferenceCount: number
  alertsOn: boolean
  alertsBusy?: boolean
  onToggleAlerts: () => void
  onAddCareer: () => void
  onAskReference: () => void
  onOpenRole: (id: string) => void
  now?: Date
}

function SectionTitle({ children }: { children: string }) {
  return <h2 className="px-1 pb-1 pt-5 text-[20px] font-semibold leading-6 tracking-[-0.08px] text-ink-1">{children}</h2>
}

function ReadyRow({ icon: Icon, title, detail, onClick, testId }: { icon: LucideIcon; title: string; detail: string; onClick: () => void; testId: string }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-[52px] w-full items-center gap-3 py-2.5 text-left" data-testid={testId}>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-tile bg-brand-soft text-brand-primary" aria-hidden="true">
        <Icon className="h-[18px] w-[18px]" strokeWidth={1.8} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-row font-semibold text-ink-1">{title}</span>
        <span className="block text-caption text-ink-3">{detail}</span>
      </span>
      <ChevronRight className="h-[18px] w-[18px] shrink-0 text-ink-4" strokeWidth={2} aria-hidden="true" />
    </button>
  )
}

export function CoachRolesEmptyState({
  postedThisYear, recentlyClosed, ownStatuses, careerEntryCount, acceptedReferenceCount,
  alertsOn, alertsBusy, onToggleAlerts, onAddCareer, onAskReference, onOpenRole, now,
}: CoachRolesEmptyStateProps) {
  const t = useOpportunitiesT()
  const posted = coachingRolesPostedLine(postedThisYear)
  const needsCareer = careerEntryCount === 0
  const needsReference = acceptedReferenceCount === 0

  return (
    <div className="flex flex-col px-5 pb-6" data-testid="coach-roles-empty">
      {/* The alert card (Figma exports 43 and 52, founder 2026-12-11). It reads the
          existing "Opportunities" notification setting, on by default: on shows
          "Alert on" with a way to turn it off, off offers "Notify me". */}
      <section className="mt-3 flex flex-col gap-4 rounded-[24px] border border-line bg-white p-5" data-testid="coach-alert-card">
        <div>
          {alertsOn && (
            <span className="mb-2.5 inline-flex rounded-full bg-positive-soft px-2.5 py-[3px] text-caption font-semibold text-positive" data-testid="coach-alert-on">{t('coachEmpty.alertOn')}</span>
          )}
          <h2 className="text-[22px] font-bold leading-[27px] tracking-[-0.13px] text-ink-1">{alertsOn ? t('coachEmpty.alertOnTitle') : t('coachEmpty.title')}</h2>
          <p className="mt-1.5 text-[16px] leading-[22px] text-ink-2">{alertsOn ? t('coachEmpty.alertOnBody') : t('coachEmpty.body')}</p>
        </div>
        {alertsOn ? (
          <button type="button" disabled={alertsBusy} onClick={onToggleAlerts} className="flex h-[52px] w-full items-center justify-center rounded-full border border-line bg-white text-body font-semibold text-ink-1 disabled:opacity-50" data-testid="coach-role-alerts">
            {t('coachEmpty.turnOff')}
          </button>
        ) : (
          <button type="button" disabled={alertsBusy} onClick={onToggleAlerts} className="flex h-[52px] w-full items-center justify-center rounded-full bg-hockia-primary text-body font-semibold text-white disabled:opacity-50" data-testid="coach-role-alerts">
            {t('coachEmpty.notifyMe')}
          </button>
        )}
      </section>
      {posted && <p className="px-1 pt-3 text-secondary text-ink-2" data-testid="coach-roles-posted-line">{posted}</p>}

      {(needsCareer || needsReference) && (
        <section data-testid="coach-be-ready">
          <SectionTitle>{t('coachEmpty.beReady')}</SectionTitle>
          {needsCareer && <ReadyRow icon={Trophy} title={t('coachEmpty.careerTitle')} detail={t('coachEmpty.careerDetail')} onClick={onAddCareer} testId="coach-ready-career" />}
          {needsReference && <ReadyRow icon={Medal} title={t('coachEmpty.referenceTitle')} detail={t('coachEmpty.referenceDetail')} onClick={onAskReference} testId="coach-ready-reference" />}
        </section>
      )}

      {recentlyClosed.length > 0 && (
        <section data-testid="coach-recently-closed">
          <SectionTitle>{t('coachEmpty.recentlyClosed')}</SectionTitle>
          {recentlyClosed.map((role) => {
            const own = closedRoleOwnStatus(ownStatuses[role.id])
            const where = closedRoleMeta(role)
            const when = closedRoleDate(role.closedAt, now)
            return (
              <button key={role.id} type="button" onClick={() => onOpenRole(role.id)} className="flex min-h-[52px] w-full items-center gap-3 py-2.5 text-left" data-testid="coach-closed-role">
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 block break-words text-row font-semibold text-ink-1">{role.title}</span>
                  {(where || when) && (
                    <span className="block truncate text-caption text-ink-3">
                      {where}
                      {where && when ? ' ' : null}
                      {when && <span className={where ? 'ml-2' : undefined}>{when}</span>}
                    </span>
                  )}
                </span>
                {own && <span className={`shrink-0 rounded-full px-2 py-0.5 text-caption font-semibold ${STATUS_TONE_PILL.grey}`} data-testid="coach-closed-role-status">{own}</span>}
                <ChevronRight className="h-[18px] w-[18px] shrink-0 text-ink-4" strokeWidth={2} aria-hidden="true" />
              </button>
            )
          })}
        </section>
      )}
    </div>
  )
}
