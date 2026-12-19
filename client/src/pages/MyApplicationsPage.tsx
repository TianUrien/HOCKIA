import { useNavigate, useLocation, useSearchParams } from 'react-router-dom'
import { PageSurface } from '@/components/nav/PageSurface'
import { Header } from '@/components'
import { DetailNavBar } from '@/components/ui/DetailNavBar'
import { backLabelFrom } from '@/lib/backLabel'
import { MyApplicationsList } from '@/components/opportunities/MyApplicationsList'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useScrollRestore } from '@/hooks/useScrollRestore'
import { useOpportunitiesT } from '@/i18n/ns/opportunities'

/**
 * My applications (rebrand page 20; was Figma 101:353, 115:1382): the
 * standalone screen, still where deep links and the desktop "Applied" tab
 * land. On phones the same list lives in the Applied tab of Opportunities
 * (components/opportunities/MyApplicationsList).
 */
export default function MyApplicationsPage() {
  const t = useOpportunitiesT()
  useScrollRestore()
  useDocumentTitle(t('applications.documentTitle'))
  const navigate = useNavigate()
  const location = useLocation()
  // `?segment=closed` lands on the Archived tab (the Pulse "expired with no reply" row).
  const [searchParams] = useSearchParams()

  return (
    <div className="min-h-screen bg-surface-subtle">
      <PageSurface tone="subtle" />
      <Header mobileHidden />
      <main className="mx-auto max-w-2xl pb-24 lg:pt-24">
        <DetailNavBar pinned="subtle" parent={backLabelFrom(location.state, t('applications.backFallback'))} title={t('applications.title')} fallbackPath="/opportunities" />
        <h1 className="hidden px-5 pb-2 text-title text-ink-1 lg:block">{t('applications.title')}</h1>
        <MyApplicationsList variant="page" initialSegment={searchParams.get('segment') === 'closed' ? 'closed' : 'active'} onBrowse={() => navigate('/opportunities')} />
      </main>
    </div>
  )
}
