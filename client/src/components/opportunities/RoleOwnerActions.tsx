import { useLocation, useNavigate } from 'react-router-dom'
import type { Vacancy } from '@/lib/supabase'
import { buttonClassName } from '@/components/ui/buttonClasses'
import { useOpportunitiesT } from '@/i18n/ns/opportunities'

/**
 * The owner's next steps on their own opportunity (UX 2026-12-16): the applicants, and
 * editing. A draft has nobody to review, so finishing it is its one action. The phone shows
 * them in the fixed bar, the desktop page under the cover.
 */
export function RoleOwnerActions({ vacancy }: { vacancy: Pick<Vacancy, 'id' | 'status'> }) {
  const t = useOpportunitiesT()
  const navigate = useNavigate()
  const location = useLocation()
  const draft = vacancy.status === 'draft'
  return (
    <div className="flex items-center gap-2.5">
      <button type="button" onClick={() => navigate(`/dashboard/opportunities/${vacancy.id}/edit`)} className={buttonClassName({ variant: draft ? 'primary' : 'secondary', size: 'large', radius: 'rounded-full', className: draft ? 'flex-1' : 'shrink-0' })} data-testid="role-owner-edit">
        {draft ? t('detail.ownerContinue') : t('detail.ownerEdit')}
      </button>
      {!draft && (
        <button type="button" onClick={() => navigate(`/dashboard/opportunities/${vacancy.id}/applicants`, { state: { from: location.pathname } })} className={buttonClassName({ variant: 'primary', size: 'large', radius: 'rounded-full', className: 'flex-1' })} data-testid="role-owner-applicants">
          {t('detail.ownerViewApplicants')}
        </button>
      )}
    </div>
  )
}
