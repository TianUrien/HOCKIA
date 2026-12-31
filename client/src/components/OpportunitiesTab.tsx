import { useState, useEffect, useCallback, useRef } from 'react'
import type { ReactNode } from 'react'
import { Plus, Edit2, Copy, Archive, MapPin, Calendar, Users, Eye, Rocket, RotateCcw, Trash2, Loader2, MoreHorizontal, CheckCircle, AlertCircle, XCircle, Briefcase } from 'lucide-react'
import * as Sentry from '@sentry/react'
import { useLocation, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { logger } from '../lib/logger'
import { useAuthStore } from '../lib/auth'
import { useToastStore } from '@/lib/toast'
import type { Vacancy } from '../lib/supabase'
import { roleTeamLabel } from '@/lib/opportunityCopy'
import Button from './Button'
import CreateOpportunityModal from './CreateOpportunityModal'
import ApplyToOpportunityModal from './ApplyToOpportunityModal'
import OpportunityDetailView from './OpportunityDetailView'
import { readVisaAnswers, withVisaAnswers } from '@/lib/vacancyVisaAnswer'
import PublishConfirmationModal from './PublishConfirmationModal'
import DeleteOpportunityModal from './DeleteOpportunityModal'
import Skeleton, { OpportunityCardSkeleton } from './Skeleton'
import { reportSupabaseError } from '@/lib/sentryHelpers'
import { isRoleHasSigningError, isRoleTakenDownError, reopenRoleToast, reopenRolePatch, roleHasSigningMessage, roleTakenDownMessage } from '@/lib/roleLifecycle'
import { CloseRoleSheet } from '@/components/club/CloseRoleSheet'
import { useRecruitingContextStore } from '@/hooks/useRecruitingContext'
import { fetchRolesWithSigning } from '@/lib/roleWaiting'
import { dayFirst } from '@/lib/dayFirst'
import { positionLabel } from '@/lib/identity'
import { tOpportunities, useOpportunitiesT } from '@/i18n/ns/opportunities'
import { isEnglish } from '@/i18n/format'
import { countryLabel } from '@/i18n/countryNames'
import { startCreate } from '@/components/create/createStartStore'

type VacancyWithCount = Vacancy & { applicant_count: number | null }

interface VacanciesTabProps {
  profileId?: string
  readOnly?: boolean
  triggerCreate?: boolean
  onCreateTriggered?: () => void
  /** When the tab is opened from a role-specific dashboard (e.g. the
   *  Coach dashboard), this seeds the Create modal's opportunity_type
   *  so users don't land on a player-position form. */
  initialOpportunityType?: 'player' | 'coach'
}

interface VacancyActionMenuProps {
  vacancy: Vacancy
  disabled?: boolean
  /** The role has a signing (confirmed or waiting): "Delete permanently" is off. */
  hasSigning?: boolean
  onEdit: (vacancy: Vacancy) => void
  onDuplicate: (vacancy: Vacancy) => void
  onPublish: (vacancy: Vacancy) => void
  onClose: (vacancy: Vacancy) => void
  onReopen: (vacancy: Vacancy) => void
  onDelete: (vacancy: Vacancy) => void
}

function VacancyActionMenu({ vacancy, disabled, hasSigning = false, onEdit, onDuplicate, onPublish, onClose, onReopen, onDelete }: VacancyActionMenuProps) {
  const t = useOpportunitiesT()
  const [open, setOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return

    const handleClick = (event: MouseEvent | TouchEvent) => {
      if (menuRef.current?.contains(event.target as Node)) {
        return
      }
      setOpen(false)
    }

    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
      }
    }

    document.addEventListener('mousedown', handleClick)
    document.addEventListener('touchstart', handleClick)
    document.addEventListener('keydown', handleKey)

    return () => {
      document.removeEventListener('mousedown', handleClick)
      document.removeEventListener('touchstart', handleClick)
      document.removeEventListener('keydown', handleKey)
    }
  }, [open])

  const closeMenu = () => setOpen(false)

  const menuItems: Array<{ key: string; label: string; icon: ReactNode; onClick: () => void; tone?: 'danger' | 'primary'; disabled?: boolean; hint?: string }> = []

  if (vacancy.status === 'draft') {
    menuItems.push({
      key: 'publish',
      label: t('manage.menu.publish'),
      icon: <Rocket className="w-4 h-4 text-green-600" />,
      onClick: () => {
        closeMenu()
        onPublish(vacancy)
      },
      tone: 'primary'
    })
  }

  if (vacancy.status === 'open') {
    menuItems.push({
      key: 'close',
      label: t('manage.menu.close'),
      icon: <Archive className="w-4 h-4 text-ink-2" />,
      onClick: () => {
        closeMenu()
        onClose(vacancy)
      },
      tone: 'danger'
    })
  }

  // Reopen — flips status back to 'open'. The old kebab menu offered
  // only Edit / Duplicate / Delete on closed rows, so the only path
  // back to live was Duplicate, which created a new draft and lost the
  // original applicant history. QA-flagged. Reopen reinstates the same
  // row so applicant history stays attached.
  if (vacancy.status === 'closed') {
    menuItems.push({
      key: 'reopen',
      label: t('manage.menu.reopen'),
      icon: <RotateCcw className="w-4 h-4 text-green-600" />,
      onClick: () => {
        closeMenu()
        onReopen(vacancy)
      },
      tone: 'primary'
    })
  }

  menuItems.push(
    {
      key: 'edit',
      label: t('manage.menu.edit'),
      icon: <Edit2 className="w-4 h-4" />,
      onClick: () => {
        closeMenu()
        onEdit(vacancy)
      }
    },
    {
      key: 'duplicate',
      label: t('manage.menu.duplicate'),
      icon: <Copy className="w-4 h-4" />,
      onClick: () => {
        closeMenu()
        onDuplicate(vacancy)
      }
    }
  )

  if ((vacancy.status === 'closed' || vacancy.status === 'draft') && hasSigning) {
    // A signing must never be erased with its role (founder ruling 2026-10-09);
    // the server refuses the delete too. The role stays closed instead.
    menuItems.push({
      key: 'delete',
      label: vacancy.status === 'draft' ? t('manage.menu.deleteDraft') : t('manage.menu.deletePermanently'),
      icon: <Trash2 className="w-4 h-4 text-gray-400" />,
      onClick: () => {},
      disabled: true,
      hint: roleHasSigningMessage()
    })
  } else if (vacancy.status === 'closed' || vacancy.status === 'draft') {
    menuItems.push({
      key: 'delete',
      label: vacancy.status === 'draft' ? t('manage.menu.deleteDraft') : t('manage.menu.deletePermanently'),
      icon: <Trash2 className="w-4 h-4 text-red-600" />,
      onClick: () => {
        closeMenu()
        onDelete(vacancy)
      },
      tone: 'danger'
    })
  }

  return (
    <div className="relative" ref={menuRef}>
      <button
        type="button"
        aria-label={t('manage.menu.openAria')}
        onClick={() => setOpen((prev) => !prev)}
        disabled={disabled}
        className="rounded-full border border-gray-200 p-2 text-gray-500 transition hover:text-gray-900 disabled:opacity-50"
      >
        <MoreHorizontal className="w-5 h-5" />
      </button>
      {open && (
        <div className="absolute right-0 mt-3 w-56 rounded-2xl border border-gray-100 bg-white p-2 shadow-lg ring-1 ring-black/5">
          {menuItems.map((item) => item.disabled ? (
            <div key={item.key} className="px-3 py-2">
              <button
                type="button"
                disabled
                aria-describedby={item.hint ? `menu-hint-${vacancy.id}-${item.key}` : undefined}
                className="flex w-full cursor-not-allowed items-center gap-3 text-sm font-medium text-left text-gray-400"
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
              {item.hint && (
                <p id={`menu-hint-${vacancy.id}-${item.key}`} className="mt-1 pl-7 text-xs text-gray-500">
                  {item.hint}
                </p>
              )}
            </div>
          ) : (
            <button
              key={item.key}
              type="button"
              onClick={item.onClick}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-left transition hover:bg-gray-50 ${
                item.tone === 'danger'
                  ? 'text-red-600'
                  : item.tone === 'primary'
                  ? 'text-green-600'
                  : 'text-gray-700'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export default function VacanciesTab({ profileId, readOnly = false, triggerCreate, onCreateTriggered, initialOpportunityType }: VacanciesTabProps) {
  const t = useOpportunitiesT()
  const { user, profile } = useAuthStore()
  const targetUserId = profileId || user?.id
  const navigate = useNavigate()
  const location = useLocation()
  const { addToast } = useToastStore()
  const [vacancies, setVacancies] = useState<Vacancy[]>([])
  const [applicantCounts, setApplicantCounts] = useState<Record<string, number>>({})
  const [userApplications, setUserApplications] = useState<Set<string>>(new Set())
  // Closed / draft roles with a signing: "Delete permanently" is off for them.
  const [rolesWithSigning, setRolesWithSigning] = useState<Set<string>>(new Set())
  const [isLoading, setIsLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [editingVacancy, setEditingVacancy] = useState<Vacancy | null>(null)
  type VacancyAction = 'publish' | 'close' | 'delete' | 'duplicate'
  const [actionLoading, setActionLoading] = useState<{ id: string; action: VacancyAction } | null>(null)
  type StatusFilter = 'all' | 'draft' | 'open' | 'closed'
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')

  // Apply modal state
  const [showApplyModal, setShowApplyModal] = useState(false)
  const [selectedVacancy, setSelectedVacancy] = useState<Vacancy | null>(null)
  
  // Detail modal state
  const [showDetailModal, setShowDetailModal] = useState(false)
  const [detailVacancy, setDetailVacancy] = useState<Vacancy | null>(null)
  const [clubName, setClubName] = useState<string>('')
  const [clubLogo, setClubLogo] = useState<string | null>(null)
  
  // Publish confirmation modal state
  const [showPublishModal, setShowPublishModal] = useState(false)
  const [vacancyToPublish, setVacancyToPublish] = useState<Vacancy | null>(null)
  const [vacancyToClose, setVacancyToClose] = useState<Vacancy | null>(null)
  // Delete confirmation modal state
  const [showDeleteModal, setShowDeleteModal] = useState(false)
  const [vacancyToDelete, setVacancyToDelete] = useState<Vacancy | null>(null)

  const fetchVacancies = useCallback(async () => {
    if (!targetUserId) return

    setIsLoading(true)
    try {
      // ANONYMOUS public view (club portfolio share links): the counts RPC
      // is auth-fenced — its hidden-profile guard reads `profiles`, which
      // anon has no grant for, so it 42501s and the visitor saw "0 live
      // roles" even when open roles exist. Open opportunities themselves
      // are anon-readable under the same RLS the public /opportunities
      // list uses, so fall back to a plain select (no applicant counts —
      // anon never sees those anyway).
      if (readOnly && !user) {
        const { data, error } = await supabase
          .from('opportunities')
          .select('*')
          .eq('club_id', targetUserId)
          .eq('status', 'open')
          .order('created_at', { ascending: false })
          .limit(200)
        if (error) throw error
        setVacancies((data ?? []) as Vacancy[])
        setApplicantCounts({})
        return
      }

      const { data, error } = await supabase
        .rpc('fetch_club_opportunities_with_counts', {
          p_club_id: targetUserId,
          p_include_closed: !readOnly,
          p_limit: 200
        })
        .returns<VacancyWithCount[]>()

      if (error) throw error

      // The function's column list has no work_visa_ok: read it from the table (lib/vacancyVisaAnswer).
      const rows = withVisaAnswers(data ?? [], await readVisaAnswers((data ?? []).map((row) => row.id)))
      const normalized = rows.map((row) => {
        const { applicant_count, ...vacancyFields } = row
        return {
          vacancy: vacancyFields as Vacancy,
          applicantCount: applicant_count ?? 0
        }
      })

      setVacancies(normalized.map((entry) => entry.vacancy))

      if (!readOnly && user?.id === targetUserId) {
        const counts: Record<string, number> = {}
        normalized.forEach((entry) => {
          counts[entry.vacancy.id] = entry.applicantCount
        })
        setApplicantCounts(counts)
        const deletable = normalized
          .filter((entry) => entry.vacancy.status === 'closed' || entry.vacancy.status === 'draft')
          .map((entry) => entry.vacancy.id)
        setRolesWithSigning(await fetchRolesWithSigning(deletable))
      } else {
        setApplicantCounts({})
        setRolesWithSigning(new Set())
      }
    } catch (error) {
      logger.error('Error fetching vacancies:', error)
      reportSupabaseError('fetch_club_opportunities_with_counts', error)
      if (!readOnly) {
        addToast(tOpportunities('manage.toasts.loadFailed'), 'error')
      }
    } finally {
      setIsLoading(false)
    }
  }, [targetUserId, readOnly, user, addToast])

  // Fetch user's applications to check which vacancies they've applied to
  const fetchUserApplications = useCallback(async () => {
    if (!user || !readOnly) return // Only fetch when in readOnly mode (public view)

    try {
      const { data, error } = await supabase
        .from('opportunity_applications')
        .select('opportunity_id')
        .eq('applicant_id', user.id)

      if (error) throw error
      
      const appliedVacancyIds = new Set(data?.map(app => app.opportunity_id) || [])
      setUserApplications(appliedVacancyIds)
    } catch (error) {
      logger.error('Error fetching user applications:', error)
    }
  }, [user, readOnly])

  useEffect(() => {
    if (targetUserId) {
      fetchVacancies()
      fetchUserApplications()
    }
  }, [targetUserId, fetchVacancies, fetchUserApplications])

  // Clubs and coaches post and edit in the three-step flow on every width
  // (PostRoleScreen; it also turns on a coach's recruiter flag before saving).
  const isPublisher = !readOnly && (profile?.role === 'club' || profile?.role === 'coach')

  // Handle external trigger to create vacancy
  useEffect(() => {
    if (triggerCreate) {
      onCreateTriggered?.()
      if (isPublisher) { startCreate('opportunity', navigate); return }
      setShowModal(true)
      setEditingVacancy(null)
    }
  }, [triggerCreate, onCreateTriggered, isPublisher, navigate])

  const handleApply = (vacancy: Vacancy) => {
    if (!user) {
      // Sign in with a return URL. /signin (AuthScreen) reads ?next= and
      // restores it post-auth; /signup?redirect= was a dead param (nothing
      // read it, so the user never returned to the opportunity).
      const returnUrl = window.location.pathname
      navigate(`/signin?next=${encodeURIComponent(returnUrl)}`)
      return
    }

    setSelectedVacancy(vacancy)
    setShowApplyModal(true)
    // Applying straight from a card skips the detail view that loads the
    // club's name — load it so the sheet never reads "Apply to the club".
    if (!clubName) void loadClubIdentity(vacancy.club_id)
  }

  const canUserApply = (vacancy: Vacancy): boolean => {
    if (!user || !profile) return false

    // Self-apply guard — a publisher must never be offered Apply on
    // their own opportunity. This surface (Manage Opportunities) shows
    // the coach their *own* listings, so without this the detail sheet
    // rendered a live "Apply Now" on every row.
    if (vacancy.club_id === user.id) return false

    // Check if user role matches vacancy type
    if (vacancy.opportunity_type === 'player' && profile.role !== 'player') return false
    if (vacancy.opportunity_type === 'coach' && profile.role !== 'coach') return false

    // Clubs cannot apply
    if (profile.role === 'club') return false

    return true
  }

  // The publisher's name + crest for the detail view and the Apply sheet.
  const loadClubIdentity = async (clubId: string) => {
    try {
      Sentry.addBreadcrumb({
        category: 'supabase',
        message: 'vacancies.fetch_club_profile',
        data: { clubId },
        level: 'info'
      })
      const { data: clubData, error } = await supabase
        .from('profiles')
        .select('full_name, avatar_url')
        .eq('id', clubId)
        .single()

      if (error) {
        throw error
      }

      if (clubData) {
        setClubName(clubData.full_name || tOpportunities('manage.unknownClub'))
        setClubLogo(clubData.avatar_url)
      }
    } catch (error) {
      logger.error('Error fetching club details:', error)
      reportSupabaseError('vacancies.fetch_club_profile', error, {
        clubId
      }, {
        feature: 'vacancies',
        operation: 'load_club_profile'
      })
      setClubName(tOpportunities('manage.unknownClub'))
    }
  }

  const handleViewDetails = async (vacancy: Vacancy) => {
    // The club's own role (the only place a CLOSED role opens on desktop):
    // its name and logo are already in memory — use them at once instead of
    // painting the grey placeholder until a profile fetch lands (round 5).
    if (profile && vacancy.club_id === profile.id) {
      setClubName(profile.full_name || tOpportunities('manage.unknownClub'))
      setClubLogo(profile.avatar_url ?? null)
      setDetailVacancy(vacancy)
      setShowDetailModal(true)
      return
    }
    // Someone else's role: never show the previous club's identity meanwhile.
    setClubName('')
    setClubLogo(null)
    setDetailVacancy(vacancy)
    setShowDetailModal(true)

    await loadClubIdentity(vacancy.club_id)
  }

  const handleCreateNew = async () => {
    if (isPublisher) { startCreate('opportunity', navigate); return }
    setEditingVacancy(null)
    setShowModal(true)
  }

  const handleEdit = (vacancy: Vacancy) => {
    if (isPublisher) { navigate(`/dashboard/opportunities/${vacancy.id}/edit`); return }
    setEditingVacancy(vacancy)
    setShowModal(true)
  }

  const handleDuplicate = async (vacancy: Vacancy) => {
    if (!user || actionLoading) return

    setActionLoading({ id: vacancy.id, action: 'duplicate' })
    try {
      // The copy must carry the passport answer. If the list could not read it,
      // read it now, and stop rather than make a copy that silently says "Any".
      let source = vacancy
      if ((vacancy as { work_visa_ok?: boolean }).work_visa_ok === undefined) {
        const answers = await readVisaAnswers([vacancy.id])
        if (!answers?.has(vacancy.id)) throw new Error('the passport answer could not be read')
        source = withVisaAnswers([vacancy], answers)[0]
      }
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { id, created_at, updated_at, published_at, closed_at, applicant_count, pending_count, ...duplicateData } = source as Vacancy & { applicant_count?: number; pending_count?: number }
      
      const newVacancy = {
        ...duplicateData,
        club_id: user.id,
        title: tOpportunities('manage.copyTitle', { title: vacancy.title }),
        status: 'draft' as const,
      }

      Sentry.addBreadcrumb({
        category: 'supabase',
        message: 'vacancies.duplicate',
        data: { vacancyId: vacancy.id },
        level: 'info'
      })
      const { error } = await supabase
        .from('opportunities')
        .insert(newVacancy as never)

      if (error) throw error
      
      await fetchVacancies()
      addToast(tOpportunities('manage.toasts.duplicated'), 'success')
    } catch (error) {
      logger.error('Error duplicating vacancy:', error)
      reportSupabaseError('vacancies.duplicate', error, {
        vacancyId: vacancy.id
      }, {
        feature: 'vacancies',
        operation: 'duplicate_vacancy'
      })
      addToast(tOpportunities('manage.toasts.duplicateFailed'), 'error')
    } finally {
      setActionLoading(null)
    }
  }

  // Close opens a confirmation dialog. QA-flagged that close fired with
  // no confirmation AND swept the row out of the visible filter ("Open"),
  // which read as a navigation away. The dialog gives the user a chance
  // to cancel; after a successful close we flip the status filter to
  // 'closed' so the just-closed row stays visible (mirrors the post-
  // create flow that flips to 'draft').
  const handleCloseClick = (vacancy: Vacancy) => {
    setVacancyToClose(vacancy)
  }

  // Reopen — flips a closed opportunity back to 'open' so the publisher
  // doesn't have to Duplicate (and lose the applicant history). Uses
  // the same publish breadcrumb category for telemetry grouping.
  const handleReopen = async (vacancy: Vacancy) => {
    if (actionLoading) return
    setActionLoading({ id: vacancy.id, action: 'publish' })
    try {
      Sentry.addBreadcrumb({
        category: 'supabase',
        message: 'vacancies.reopen',
        data: { vacancyId: vacancy.id },
        level: 'info'
      })
      // Reopening restores publisher intent. Clear the hygiene auto-close
      // marker: apply_renewal_action treats auto_closed_at IS NULL as "the
      // publisher wants this open", so leaving it set means a still-valid
      // renewal-email token could reopen a role the club later closed as
      // filled. Also clear closed_at, and if the deadline has already passed
      // extend it 30 days (mirrors apply_renewal_action) so the daily sweep
      // doesn't re-close the role next morning and fire another renewal email.
      const reopenUpdate = reopenRolePatch(vacancy.application_deadline)
      const { error } = await supabase
        .from('opportunities')
        .update(reopenUpdate as never)
        .eq('id', vacancy.id)

      if (error) throw error
      void useRecruitingContextStore.getState().roleStatusChanged(vacancy.id, 'open')
      await fetchVacancies()
      setStatusFilter('open')
      addToast(reopenRoleToast(), 'success')
    } catch (error) {
      // Taken down by Hockia: an expected refusal with its own words, not a fault.
      if (isRoleTakenDownError(error)) {
        addToast(roleTakenDownMessage(), 'error')
        return
      }
      logger.error('Error reopening vacancy:', error)
      reportSupabaseError('vacancies.reopen', error, {
        vacancyId: vacancy.id
      }, {
        feature: 'vacancies',
        operation: 'reopen_vacancy'
      })
      addToast(tOpportunities('manage.toasts.reopenFailed'), 'error')
    } finally {
      setActionLoading(null)
    }
  }

  const handlePublishClick = (vacancy: Vacancy) => {
    setVacancyToPublish(vacancy)
    setShowPublishModal(true)
  }

  const handlePublish = async () => {
  if (actionLoading || !vacancyToPublish) return
    
  setActionLoading({ id: vacancyToPublish.id, action: 'publish' })
    try {
      Sentry.addBreadcrumb({
        category: 'supabase',
        message: 'vacancies.publish',
        data: { vacancyId: vacancyToPublish.id },
        level: 'info'
      })
      const { error } = await supabase
        .from('opportunities')
        .update({ status: 'open', published_at: new Date().toISOString() } as never)
        .eq('id', vacancyToPublish.id)

      if (error) throw error
      
      await fetchVacancies()
      
      // Close modal and show success toast
      setShowPublishModal(false)
      setVacancyToPublish(null)
      addToast(tOpportunities('manage.toasts.published'), 'success')
    } catch (error) {
      logger.error('Error publishing vacancy:', error)
      reportSupabaseError('vacancies.publish', error, {
        vacancyId: vacancyToPublish.id
      }, {
        feature: 'vacancies',
        operation: 'publish_vacancy'
      })
      addToast(tOpportunities('manage.toasts.publishFailed'), 'error')
    } finally {
      setActionLoading(null)
    }
  }

  const handleDeleteClick = (vacancy: Vacancy) => {
    setVacancyToDelete(vacancy)
    setShowDeleteModal(true)
  }

  const handleDelete = async () => {
  if (actionLoading || !vacancyToDelete) return
    
  setActionLoading({ id: vacancyToDelete.id, action: 'delete' })
    try {
      // Delete the vacancy (cascade will handle applications)
      Sentry.addBreadcrumb({
        category: 'supabase',
        message: 'vacancies.delete',
        data: { vacancyId: vacancyToDelete.id },
        level: 'warning'
      })
      const { error } = await supabase
        .from('opportunities')
        .delete()
        .eq('id', vacancyToDelete.id)

      if (error) throw error
      
      // Refresh vacancies list
      await fetchVacancies()
      
      // Close modal
      setShowDeleteModal(false)
      setVacancyToDelete(null)
      addToast(tOpportunities('manage.toasts.deleted'), 'success')
    } catch (error) {
      if (isRoleHasSigningError(error)) {
        // Refused by the server: the role has a signing. Keep it, say why.
        const refusedId = vacancyToDelete.id
        setRolesWithSigning((prev) => new Set(prev).add(refusedId))
        setShowDeleteModal(false)
        setVacancyToDelete(null)
        addToast(roleHasSigningMessage(), 'info')
        return
      }
      logger.error('Error deleting vacancy:', error)
      reportSupabaseError('vacancies.delete', error, {
        vacancyId: vacancyToDelete?.id
      }, {
        feature: 'vacancies',
        operation: 'delete_vacancy'
      })
      addToast(tOpportunities('manage.toasts.deleteFailed'), 'error')
    } finally {
      setActionLoading(null)
    }
  }

  const getStatusBadge = (status: Vacancy['status']) => {
    if (!status) return null

    const config: Record<string, { style: string; icon: React.ComponentType<{ className?: string }>; label: string }> = {
      draft: { style: 'bg-surface-grouped text-ink-2 border border-line', icon: AlertCircle, label: t('manage.status.draft') },
      open: { style: 'bg-hockia-primary/5 text-hockia-primary border border-hockia-primary/15', icon: CheckCircle, label: t('manage.status.published') },
      closed: { style: 'bg-gray-100 text-gray-600 border border-gray-200', icon: XCircle, label: t('manage.status.closed') },
    }

    const { style, icon: Icon, label } = config[status] || config.draft

    return (
      <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold ${style}`}>
        <Icon className="w-3.5 h-3.5" />
        {label}
      </span>
    )
  }

  // "10 Oct 2026" — day first (lib/dayFirst).
  const formatDate = (dateString: string | null) => dayFirst(dateString, { year: 'always' }) ?? t('manage.dateTbd')

  if (isLoading) {
    return (
      <div className="space-y-8">
        <div className="flex items-center justify-between rounded-2xl border border-gray-100 bg-white/80 px-4 py-4">
          <div className="space-y-2">
            <Skeleton width={120} height={16} />
            <Skeleton width={200} height={28} />
            <Skeleton width={160} height={14} />
          </div>
          {!readOnly && <Skeleton width={90} height={36} className="rounded-full" />}
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {Array.from({ length: 2 }).map((_, index) => (
            <OpportunityCardSkeleton key={index} />
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-8">
      {/* Section Header */}
      <div className="rounded-xl border border-gray-200 bg-white px-4 py-4 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-xl font-bold text-gray-900">
              {readOnly ? t('manage.titleReadOnly') : t('manage.title')}
            </h2>
            <p className="text-sm text-gray-500">
              {readOnly
                ? t('manage.liveCount', { count: vacancies.length })
                : t('manage.totalCount', { count: vacancies.length })}
            </p>
          </div>
          {!readOnly && (
            <button
              type="button"
              onClick={handleCreateNew}
              className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-hockia-primary to-hockia-secondary px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:opacity-90"
            >
              <Plus className="w-4 h-4" />
              {t('manage.add')}
            </button>
          )}
        </div>

        {/* Status Filter Tabs (owner only) */}
        {!readOnly && vacancies.length > 0 && (
          <div className="flex gap-1 border-t border-gray-100 pt-3">
            {([
              { key: 'all' as StatusFilter, label: t('manage.filter.all') },
              { key: 'draft' as StatusFilter, label: t('manage.filter.drafts') },
              { key: 'open' as StatusFilter, label: t('manage.filter.published') },
              { key: 'closed' as StatusFilter, label: t('manage.filter.closed') },
            ]).map(({ key, label }) => {
              const count = key === 'all' ? vacancies.length : vacancies.filter(v => v.status === key).length
              if (key !== 'all' && count === 0) return null
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStatusFilter(key)}
                  className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                    statusFilter === key
                      ? 'bg-hockia-primary/10 text-hockia-primary'
                      : 'text-gray-500 hover:text-gray-700 hover:bg-gray-50'
                  }`}
                >
                  {label}
                  <span className={`ml-1.5 text-xs ${statusFilter === key ? 'text-hockia-primary/60' : 'text-gray-400'}`}>
                    {count}
                  </span>
                </button>
              )
            })}
          </div>
        )}
      </div>

      {/* Empty State */}
      {vacancies.length === 0 && !readOnly && (
        <div className="rounded-xl border-2 border-dashed border-gray-300 p-12 text-center">
          <div className="mb-4 flex justify-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-hockia-primary/10">
              <Briefcase className="w-8 h-8 text-hockia-primary" />
            </div>
          </div>
          <h3 className="mb-2 text-lg font-semibold text-gray-900">{t('manage.emptyTitle')}</h3>
          <p className="mb-6 text-gray-600">
            {profile?.role === 'coach'
              ? t('manage.emptyBodyCoach')
              : t('manage.emptyBodyClub')}
          </p>
          <Button
            onClick={handleCreateNew}
            className="mx-auto flex items-center gap-2 bg-gradient-to-r from-hockia-primary to-hockia-secondary hover:opacity-90"
          >
            <Plus className="h-4 w-4" />
            {t('manage.createFirst')}
          </Button>
        </div>
      )}

      {vacancies.length === 0 && readOnly && (
        <div className="rounded-xl border border-gray-200 bg-white p-10 text-center">
          <div className="mb-4 flex justify-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-gray-100">
              <span className="text-2xl">👀</span>
            </div>
          </div>
          <h3 className="mb-2 text-lg font-semibold text-gray-900">{t('manage.emptyReadOnlyTitle')}</h3>
          <p className="text-sm text-gray-600">
            {t('manage.emptyReadOnlyBody')}
          </p>
        </div>
      )}

      {/* Vacancies Grid */}
      {vacancies.length > 0 && (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {vacancies.filter(v => statusFilter === 'all' || v.status === statusFilter).map((vacancy) => {
            const locationLabel = [vacancy.location_city, countryLabel(vacancy.location_country)].filter(Boolean).join(', ')

            // Compound badge: "Player · Men's · Forward" / "Coach · Girls · Head Coach".
            // The team shows on coach roles too.
            const badgeParts: string[] = []
            badgeParts.push(vacancy.opportunity_type === 'player' ? t('manage.playerBadge') : t('manage.coachBadge'))
            const teamLabel = roleTeamLabel(vacancy.gender)
            if (teamLabel) badgeParts.push(teamLabel)
            if (vacancy.position) {
              const titleCased = vacancy.position.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())
              badgeParts.push(isEnglish() ? titleCased : positionLabel(vacancy.position) ?? titleCased)
            }
            const roleBadgeStyle = vacancy.opportunity_type === 'player'
              ? 'bg-[#EFF6FF] text-[#2563EB]'
              : 'bg-[#F0FDFA] text-[#0f766e]'

            return (
              <div
                key={vacancy.id}
                onClick={() => handleViewDetails(vacancy)}
                className="rounded-xl border border-gray-200 bg-white p-5 cursor-pointer transition-all duration-200 hover:shadow-lg hover:-translate-y-0.5 group"
              >
                {/* Card Header */}
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-2 min-w-0 flex-1">
                    <h3 className="text-lg font-semibold text-gray-900 group-hover:text-hockia-primary transition-colors">{vacancy.title}</h3>
                    <span className={`inline-flex h-6 items-center rounded-full px-2.5 text-[11px] font-semibold ${roleBadgeStyle}`}>
                      {badgeParts.join(', ')}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0" onClick={(e) => e.stopPropagation()}>
                    {getStatusBadge(vacancy.status)}
                    {!readOnly && (
                      <VacancyActionMenu
                        vacancy={vacancy}
                        disabled={Boolean(actionLoading)}
                        hasSigning={rolesWithSigning.has(vacancy.id)}
                        onEdit={handleEdit}
                        onDuplicate={handleDuplicate}
                        onPublish={handlePublishClick}
                        onClose={handleCloseClick}
                        onReopen={handleReopen}
                        onDelete={handleDeleteClick}
                      />
                    )}
                  </div>
                </div>

                {/* Details - single location + date row */}
                <div className="mt-3 flex items-center flex-wrap gap-x-3 gap-y-1 text-[13px] text-gray-500">
                  <div className="flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 flex-shrink-0" />
                    <span>{locationLabel || t('manage.locationTbd')}</span>
                  </div>
                  {' '}
                  <div className="flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5" />
                    <span>{vacancy.start_date ? formatDate(vacancy.start_date) : t('manage.startTbd')}</span>
                  </div>
                </div>

                {/* Applicants pill */}
                {!readOnly && (vacancy.status === 'open' || vacancy.status === 'closed') && (
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); navigate(`/dashboard/opportunities/${vacancy.id}/applicants`) }}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 transition-colors"
                  >
                    <Users className="w-3.5 h-3.5" />
                    {t('manage.applicants', { count: applicantCounts[vacancy.id] || 0 })}
                  </button>
                )}

                {/* Draft hint */}
                {!readOnly && vacancy.status === 'draft' && (
                  <p className="mt-3 rounded-lg bg-surface-grouped px-3 py-2 text-xs font-medium text-ink-2">
                    {t('manage.draftHint')}
                  </p>
                )}

                {/* Public actions */}
                {readOnly && (
                  <div className="mt-5 flex items-center gap-3 border-t border-gray-100 pt-4">
                    {!user ? (
                      <button
                        type="button"
                        onClick={() => handleApply(vacancy)}
                        className="flex-1 rounded-2xl bg-gradient-to-r from-hockia-primary to-hockia-secondary px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-purple-500/30"
                      >
                        {t('manage.signInToApply')}
                      </button>
                    ) : userApplications.has(vacancy.id) ? (
                      <button
                        type="button"
                        disabled
                        className="flex-1 rounded-2xl border border-[#e3d6ff] bg-gradient-to-r from-[#ede8ff] via-[#f6edff] to-[#fbf2ff] px-4 py-3 text-sm font-semibold text-[#7c3aed] shadow-[0_12px_30px_rgba(124,58,237,0.18)]"
                      >
                        {t('manage.applied')}
                      </button>
                    ) : canUserApply(vacancy) ? (
                      <button
                        type="button"
                        onClick={() => handleApply(vacancy)}
                        className="flex-1 rounded-2xl bg-gradient-to-r from-hockia-primary to-hockia-secondary px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-purple-500/30"
                      >
                        {t('manage.applyNow')}
                      </button>
                    ) : (
                      <div className="flex-1 rounded-2xl border border-dashed border-gray-200 px-4 py-3 text-center text-xs font-medium text-gray-500">
                        {vacancy.opportunity_type === 'player'
                          ? t('manage.playersOnly')
                          : t('manage.coachesOnly')}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => handleViewDetails(vacancy)}
                      className="rounded-2xl border border-gray-200 p-3 text-gray-500 transition hover:bg-gray-50"
                      aria-label={t('manage.viewDetailsAria')}
                    >
                      <Eye className="w-5 h-5" />
                    </button>
                  </div>
                )}

                {/* Loading indicators for menu-triggered actions */}
                {!readOnly && actionLoading?.id === vacancy.id && (
                  <div className="mt-4 flex items-center gap-2 text-xs font-medium text-gray-500">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {actionLoading.action === 'publish' && t('manage.loading.publish')}
                    {actionLoading.action === 'close' && t('manage.loading.close')}
                    {actionLoading.action === 'delete' && t('manage.loading.delete')}
                    {actionLoading.action === 'duplicate' && t('manage.loading.duplicate')}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* Create/Edit Modal */}
      <CreateOpportunityModal
        isOpen={showModal}
        onClose={() => {
          setShowModal(false)
          setEditingVacancy(null)
        }}
        onSuccess={(status) => {
          fetchVacancies()
          // Sync the status filter to whatever was just created so the
          // new card is visible — publishing produces an 'open' row, and
          // a hard-coded 'draft' filter would hide it.
          if (!editingVacancy && status) setStatusFilter(status)
        }}
        editingVacancy={editingVacancy}
        initialOpportunityType={initialOpportunityType}
      />

      {/* Apply Modal */}
      {selectedVacancy && (
        <ApplyToOpportunityModal
          isOpen={showApplyModal}
          onClose={() => {
            setShowApplyModal(false)
            setSelectedVacancy(null)
          }}
          vacancy={selectedVacancy}
          clubName={clubName || null}
          clubLogo={clubLogo}
          onSuccess={(vacancyId) => {
            setUserApplications(prev => new Set([...prev, vacancyId]))
          }}
          onError={(vacancyId) => {
            setUserApplications(prev => {
              const next = new Set(prev)
              next.delete(vacancyId)
              return next
            })
          }}
        />
      )}

      {/* Vacancy Detail Modal */}
      {detailVacancy && showDetailModal && (
        <OpportunityDetailView
          vacancy={detailVacancy}
          clubName={clubName}
          clubLogo={clubLogo}
          clubId={detailVacancy.club_id}
          onClose={() => {
            setShowDetailModal(false)
            setDetailVacancy(null)
          }}
          onApply={
            user && (profile?.role === 'player' || profile?.role === 'coach') && canUserApply(detailVacancy)
              ? () => {
                  setShowDetailModal(false)
                  setSelectedVacancy(detailVacancy)
                  setShowApplyModal(true)
                }
              : undefined
          }
          hasApplied={userApplications.has(detailVacancy.id)}
          hideClubProfileButton={true}
          onMessage={
            // Closed role + applicant only (OpportunityDetailView decides); never the publisher.
            user && detailVacancy.club_id !== user.id
              ? () => {
                  const clubId = detailVacancy.club_id
                  setShowDetailModal(false)
                  setDetailVacancy(null)
                  navigate(`/messages?new=${clubId}`, { state: { from: location.pathname } })
                }
              : undefined
          }
        />
      )}

      {/* Publish Confirmation Modal */}
      {vacancyToPublish && (
        <PublishConfirmationModal
          isOpen={showPublishModal}
          onClose={() => {
            setShowPublishModal(false)
            setVacancyToPublish(null)
          }}
          onConfirm={handlePublish}
          vacancyTitle={vacancyToPublish.title}
          isLoading={actionLoading?.id === vacancyToPublish.id && actionLoading.action === 'publish'}
        />
      )}

      {/* Close (Club speed CS6): the shared sheet — Filled or Not filled, and tell everyone still waiting.
          "Filled" feeds the role_filled market-moves card, so the club says it; it's never guessed. */}
      {vacancyToClose && (
        <CloseRoleSheet
          open
          role={vacancyToClose}
          onCancel={() => setVacancyToClose(null)}
          onClosed={() => {
            setVacancyToClose(null)
            void fetchVacancies()
            // Keep the just-closed row visible (the user is usually on "Open").
            setStatusFilter('closed')
          }}
        />
      )}

      {/* Delete Confirmation Modal */}
      {vacancyToDelete && (
        <DeleteOpportunityModal
          isOpen={showDeleteModal}
          onClose={() => {
            setShowDeleteModal(false)
            setVacancyToDelete(null)
          }}
          onConfirm={handleDelete}
          vacancyTitle={vacancyToDelete.title}
          isLoading={actionLoading?.id === vacancyToDelete.id && actionLoading.action === 'delete'}
          isDraft={vacancyToDelete.status === 'draft'}
        />
      )}
    </div>
  )
}
