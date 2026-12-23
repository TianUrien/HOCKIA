import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  Award, BookOpen, Briefcase, CalendarDays, Camera, ChevronRight, CircleCheck, Crosshair, Eye, FileText, Flag, Globe, Image as ImageIcon, Images,
  Landmark, Link2, Lock, Mail, MapPin, Medal, MessageSquare, Pencil, PenLine, Plus, Route, Shield, Sparkles, Trophy, UserPlus, Video,
  type LucideIcon,
} from 'lucide-react'
import { BottomSheet } from '@/components/ui/BottomSheet'
import { SquircleBox } from '@/components/home/v1/primitives'
import { cn } from '@/lib/utils'
import RolePlaceholder from '@/components/RolePlaceholder'
import { isRoleAvatarRole } from '@/lib/roleAvatar'
import { useProfileT } from '@/i18n/ns/profile'

/**
 * Own profile, under the hero (Figma PR2 101:46): Edit profile + Preview as…
 * (secondary 44) → ONE primary card (the next step) → private stats marked
 * "only you".
 */
export function OwnerButtons({ onEdit, previews, inline = false }: {
  onEdit: () => void
  /** Desktop identity row: two 52 pt outline pills, no row padding. */
  inline?: boolean
  /** "Preview as…" options (PR3): e.g. "Someone on Hockia", "A club". */
  previews: Array<{ key: string; label: string; detail: string; onSelect: () => void }>
}) {
  const t = useProfileT()
  const [open, setOpen] = useState(false)
  const btn = inline
    ? 'flex h-[52px] shrink-0 items-center justify-center gap-2 rounded-full border border-line bg-white px-6 text-[16px] font-semibold text-ink-1 hover:bg-surface-subtle'
    : 'flex h-11 flex-1 items-center justify-center gap-2 rounded-full border border-line bg-white text-[15px] font-semibold text-ink-1 transition-transform duration-300 active:scale-[0.97]'
  return (
    <div className={inline ? 'flex shrink-0 gap-3' : 'flex gap-2.5 px-4 pt-4'}>
      <button type="button" onClick={onEdit} className={btn} data-testid="profile-edit"><Pencil className="h-4 w-4" strokeWidth={1.8} /> {t('ownerArea.editProfile')}</button>
      <button type="button" onClick={() => setOpen(true)} className={btn} data-testid="profile-preview-as"><Eye className="h-4 w-4" strokeWidth={1.8} /> {t('ownerArea.previewAs')}</button>
      <BottomSheet open={open} onClose={() => setOpen(false)} ariaLabel={t('ownerArea.previewSheet')}>
        <div className="px-5 pb-4 pt-1">
          <h2 className="pb-3 text-body font-semibold text-ink-1">{t('ownerArea.previewTitle')}</h2>
          <div className="divide-y divide-line overflow-hidden rounded-card bg-surface-grouped">
            {previews.map((p) => (
              <button key={p.key} type="button" onClick={() => { setOpen(false); p.onSelect() }} className="flex min-h-[60px] w-full items-center gap-3 px-4 py-2.5 text-left">
                <span className="min-w-0 flex-1">
                  <span className="block text-body text-ink-1">{p.label}</span>
                  <span className="block text-secondary text-ink-2">{p.detail}</span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-ink-4" strokeWidth={2} />
              </button>
            ))}
          </div>
          <button type="button" onClick={() => setOpen(false)} className="mt-2.5 flex h-11 w-full items-center justify-center text-body font-semibold text-ink-1">{t('ownerArea.cancel')}</button>
        </div>
      </BottomSheet>
    </div>
  )
}

/** Icon per next-step part (audit A2: the next missing item, never a %). */
const STEP_ICONS: Record<string, LucideIcon> = {
  photo: Camera, crest: Shield, logo: ImageIcon, position: Crosshair, current_club: Shield, league: Trophy,
  passport: BookOpen, base_location: MapPin, video: Video, open_to_play: CircleCheck, availability: CalendarDays,
  bio: PenLine, career: Route, references: Award, work_permit: FileText, nationality_base: Flag,
  specialization: Crosshair, gallery: Images, friends: UserPlus, open_to_coach: CircleCheck, level: Medal,
  federation: Landmark, available: CircleCheck, appointments: CalendarDays, country: Flag, year_founded: CalendarDays,
  contact: Mail, website: Globe, media: Images, posts: MessageSquare, links: Link2, ambassadors: UserPlus,
}

/** The next missing item's own icon in a white tile. */
export function NextStepIcon({ stepKey }: { stepKey: string }) {
  const Icon = STEP_ICONS[stepKey] ?? Sparkles
  return (
    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[14px] bg-white text-hockia-primary" aria-hidden="true" data-testid="next-step-icon">
      <Icon className="h-6 w-6" strokeWidth={1.8} />
    </span>
  )
}

/** The ONE primary card: the next step (ring + copy + CTA), or a role-specific card (applicants …). */
export function PrimaryCard({ stepKey, title, subtitle, cta, onAction, visual, secondary = false, wrapperClassName = 'px-4 pt-3', role }: {
  /** The next missing part's key: shows that item's icon (never a completeness %). */
  stepKey?: string | null
  title: string
  subtitle: string
  cta: string
  onAction: () => void
  /** Replaces the step icon (e.g. applicant faces). */
  visual?: ReactNode
  /** Another card owns the screen's one primary button: white pill, brand text. */
  secondary?: boolean
  /** Outer spacing; the desktop dashboard's side column passes ''. */
  wrapperClassName?: string
  /** The owner's role: the photo / crest / logo step shows its Avatar / Placeholder. */
  role?: string | null
}) {
  const photoStep = stepKey === 'photo' || stepKey === 'crest' || stepKey === 'logo'
  const placeholder = photoStep && isRoleAvatarRole(role) ? (
    <span className={cn('block h-12 w-12 shrink-0 overflow-hidden', role === 'brand' ? 'rounded-[12px]' : 'rounded-full')} data-testid="next-step-placeholder">
      <RolePlaceholder role={role} label="" />
    </span>
  ) : null
  return (
    <div className={wrapperClassName}>
      <SquircleBox className="flex items-center gap-3 bg-hockia-soft px-4 py-3.5" >
        {visual ?? placeholder ?? (stepKey ? <NextStepIcon stepKey={stepKey} /> : null)}
        <span className="min-w-0 flex-1">
          <span className="block line-clamp-2 text-body font-semibold text-ink-1">{title}</span>
          <span className="block line-clamp-2 text-secondary text-ink-2">{subtitle}</span>
        </span>
        <button
          type="button"
          onClick={onAction}
          className={cn('flex h-11 min-w-[58px] shrink-0 items-center justify-center rounded-full px-4 text-[14px] font-semibold transition-transform duration-300 active:scale-[0.97]', secondary ? 'bg-white text-hockia-primary' : 'bg-hockia-primary text-white')}
          data-testid="profile-primary-cta"
        >
          {cta}
        </button>
      </SquircleBox>
    </div>
  )
}

/** Private stats (🔒 only you). Hidden until there is data (spec: stats hidden until there's data). */
export function PrivateStats({ stats, emptyText }: { stats: Array<{ value: number; label: string }>; /** PR25: one quiet line instead of nothing while every stat is 0. */ emptyText?: string }) {
  const t = useProfileT()
  if (stats.every((s) => s.value === 0)) {
    return emptyText ? (
      <p className="flex items-center gap-1 px-4 pt-3 text-caption text-ink-3" data-testid="profile-private-stats-empty">
        <Lock className="h-3 w-3" strokeWidth={2} aria-hidden="true" /> {emptyText}
      </p>
    ) : null
  }
  return (
    <div className="px-4 pt-3" data-testid="profile-private-stats">
      <div className="flex divide-x divide-line rounded-[20px] border border-line bg-white">
        {stats.map((s) => (
          <div key={s.label} className="flex flex-1 flex-col items-center py-3">
            <span className="text-title tabular-nums text-ink-1">{s.value}</span>
            <span className="text-caption text-ink-2">{s.label}</span>
          </div>
        ))}
      </div>
      <Link to="/inbox/activity" className={cn('mt-2 flex min-h-[32px] items-center gap-1 text-caption text-ink-3')}>
        <Lock className="h-3 w-3" strokeWidth={2} aria-hidden="true" /> {t('ownerArea.onlyYou')} <ChevronRight className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
      </Link>
    </div>
  )
}

/**
 * Recruiting card (Figma PR7 / PR12, owner only) for clubs and recruiting
 * coaches. One primary per screen: with applicants to review it owns the
 * filled button; otherwise it goes white and the next-step card keeps it.
 * No review CTA when there is nothing to review.
 */
export function RecruitingCard({ pending, openRoleCount, roleNames, hasNextStep, onReview, onPostRole, testId }: {
  pending: number
  openRoleCount: number
  roleNames: string[]
  hasNextStep: boolean
  onReview: () => void
  onPostRole: () => void
  testId?: string
}) {
  const t = useProfileT()
  const recruiting = openRoleCount > 0
  const toReview = recruiting && pending > 0
  const names = [...new Set(roleNames.filter(Boolean))].slice(0, 2).join(', ')
  return (
    <div className="px-4">
      <div className={cn('flex flex-col gap-3 rounded-[24px] p-4', toReview ? 'bg-hockia-soft' : 'border border-line bg-white')} data-testid={testId ?? 'recruiting-card'}>
        <div className="flex items-center gap-3">
          <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-hockia-primary', toReview ? 'bg-white' : 'bg-hockia-soft')}><Briefcase className="h-5 w-5" strokeWidth={1.8} /></span>
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 break-words text-[16px] font-semibold leading-[21px] text-ink-1">
              {toReview ? t('ownerArea.applicantsToReview', { count: pending }) : recruiting ? t('ownerArea.noNewApplicants') : t('ownerArea.notRecruiting')}
            </span>
            <span className="line-clamp-2 break-words text-secondary text-ink-2">
              {recruiting ? (names ? t('ownerArea.openRolesWithNames', { count: openRoleCount, names }) : t('ownerArea.openRoles', { count: openRoleCount })) : t('ownerArea.postToReceive')}
            </span>
          </span>
        </div>
        {recruiting && !toReview ? (
          // No new applicants: the useful next move is posting (Tonal), viewing is
          // Secondary. Short labels so both sit side by side without wrapping; they
          // stack only below 340 px.
          <div className="flex gap-2.5 max-[339px]:flex-col">
            <button type="button" onClick={onPostRole} className="flex h-11 min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-hockia-soft px-3 text-[16px] font-semibold text-brand-text active:bg-brand-soft-pressed" aria-label={t('ownerArea.newOpportunityAria')} data-testid="recruiting-new-opportunity">
              <Plus className="h-[18px] w-[18px] shrink-0" strokeWidth={2} aria-hidden="true" />{t('ownerArea.newOpportunity')}
            </button>
            <button type="button" onClick={onReview} className="flex h-11 min-w-0 flex-1 items-center justify-center whitespace-nowrap rounded-full bg-white px-3 text-[16px] font-semibold text-ink-1 ring-1 ring-inset ring-line active:bg-surface-muted" data-testid="recruiting-view-all">
              {t('ownerArea.viewAll')}
            </button>
          </div>
        ) : toReview ? (
          // Short labels, the title already says what there is to review. They never
          // wrap inside a pill: side by side when both fit, else one per row.
          <div className="flex flex-wrap gap-2.5">
            <button type="button" onClick={onReview} aria-label={t('ownerArea.reviewApplicants')} className="flex h-11 flex-1 items-center justify-center whitespace-nowrap rounded-full bg-hockia-primary px-4 text-[16px] font-semibold text-white" data-testid="recruiting-review">{t('ownerArea.review')}</button>
            <button type="button" onClick={onPostRole} className="flex h-11 grow items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-white px-3 text-[16px] font-semibold text-hockia-primary" aria-label={t('ownerArea.newOpportunityAria')} data-testid="recruiting-new-opportunity">
              <Plus className="h-[18px] w-[18px] shrink-0" strokeWidth={2} aria-hidden="true" />{t('ownerArea.newOpportunity')}
            </button>
          </div>
        ) : (
        <div className="flex">
          <button type="button" onClick={onPostRole} className={cn('flex h-11 items-center justify-center whitespace-nowrap rounded-full px-4 text-[16px] font-semibold', hasNextStep ? 'border border-line bg-white text-hockia-primary' : 'flex-1 bg-hockia-primary text-white')}>{t('ownerArea.postOpportunity')}</button>
        </div>
        )}
      </div>
    </div>
  )
}

/**
 * Placeholder for the owner's cards while their data loads (next step, goal,
 * offers). They used to appear one by one and push the page down on open
 * (simulator, 2026-11-28). While it shows, the sections after it are hidden
 * (globals.css, [data-owner-hold]), so when the real cards land, at their own
 * height, nothing visible moves.
 */
export function OwnerCardsSkeleton() {
  return (
    <div className="flex flex-col gap-3 px-4" aria-hidden="true" data-testid="owner-cards-skeleton" data-owner-hold="">
      <div className="h-[132px] animate-pulse rounded-[24px] bg-surface-grouped" />
      <div className="h-[104px] animate-pulse rounded-[24px] bg-surface-grouped" />
      <div className="h-[88px] animate-pulse rounded-[24px] bg-surface-grouped" />
    </div>
  )
}
