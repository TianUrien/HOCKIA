import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Pencil } from 'lucide-react'
import { Header, NewMessageModal } from '@/components'
import { DrawerAvatarButton } from '@/components/nav/NavDrawer'
import { HeaderBell } from '@/components/nav/HeaderBell'
import { StatusBarStrip } from '@/components/nav/StatusBarStrip'
import { LargeTitleBar } from '@/components/ui/LargeTitleBar'
import { IconButton } from '@/components/ui/IconButton'
import { InboxMessages } from '@/components/inbox/InboxMessages'
import { InboxActivity } from '@/components/inbox/InboxActivity'
import { PushNudgeRow } from '@/components/inbox/PushNudgeRow'
import { ActivityRequestsBlock, InboxRequestsSegment } from '@/components/inbox/InboxSegments'
import { useInboxRequests, usePendingRequestIds } from '@/hooks/useInboxRequests'
import { BrandHomeSummary } from '@/components/home/BrandHomeSummary'
import { DetailNavBar } from '@/components/ui/DetailNavBar'
import { HockiaAiButton } from '@/components/hockiaAi/HockiaAiButton'
import { useHockiaAiSheet } from '@/components/hockiaAi/hockiaAiSheetStore'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useScrollRestore } from '@/hooks/useScrollRestore'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { isInboxSegment, inboxSegmentPath, useRefreshInboxEdges, type InboxSegment } from '@/lib/inboxSegments'
import MessagesPage from '@/pages/MessagesPage'
import { useInboxT } from '@/i18n/ns/inbox'
import { useCommonT } from '@/i18n/ns/common'
import { BackGlyph } from '@/components/ui/BackGlyph'
import { campsPageOn } from '@/lib/campsSwitch'
import { registerDetailBack } from '@/lib/edgeBack'
import { hasEarlierScreen } from '@/lib/nativeBack'

/**
 * /inbox — formerly the fourth tab (Figma 03 Player, 00 Architecture decision 2).
 * "Inbox is a tab, not two header icons": it holds the three things a member
 * waits on — messages, friend requests, activity. Club replies to
 * applications land in Messages, which is why the Pulse links here.
 *
 * Desktop (≥ 1024 px, design audit 2026-10-21 B4): one master-detail inbox,
 * the same component /messages renders (segments in the left column, the
 * thread on the right). Phones keep the tab below.
 */
export default function InboxPage() {
  const isPhone = useMediaQuery('(max-width: 1023px)')
  return isPhone ? <PhoneInbox /> : <MessagesPage />
}

/**
 * Phones, nav v2 (founder 2026-12-10, decision 3): the Inbox splits in two
 * roots of the pill bar. /inbox is Messages; /inbox/activity is Activity, one
 * scroll (what needs you, a Requests block, then notifications by day);
 * /inbox/requests is the full Requests list behind Activity's "See all".
 * Both roots keep their bars fixed (decision 10). Desktop keeps the segmented
 * master-detail inbox.
 */
function PhoneInbox() {
  const { segment } = useParams<{ segment?: string }>()
  const active: InboxSegment = isInboxSegment(segment) ? segment : 'messages'
  useScrollRestore()
  useRefreshInboxEdges()
  if (active === 'activity') return <PhoneActivity />
  if (active === 'requests') return <PhoneRequests />
  return <PhoneMessages />
}

function PhoneMessages() {
  const t = useInboxT()
  useDocumentTitle(t('page.messagesTitle'))
  const [composeOpen, setComposeOpen] = useState(false)
  const newMessageButton = (
    <IconButton label={t('page.newMessage')} onClick={() => setComposeOpen(true)}>
      <Pencil className="h-[22px] w-[22px]" strokeWidth={1.8} />
    </IconButton>
  )
  return (
    <div className="flex-1 bg-white">
      <Header mobileHidden />
      <main className="mx-auto max-w-2xl pb-24 pt-[calc(env(safe-area-inset-top)+0.5rem)] lg:pt-24" data-testid="messages-root">
        <LargeTitleBar className="pb-3" title={t('page.messagesTitle')} leading={<DrawerAvatarButton />} trailing={<span className="mr-[4px] flex items-center"><HeaderBell />{newMessageButton}</span>} />
        <PushNudgeRow />
        <InboxMessages onCompose={() => setComposeOpen(true)} />
      </main>
      <NewMessageModal isOpen={composeOpen} onClose={() => setComposeOpen(false)} />
    </div>
  )
}

function PhoneActivity() {
  const t = useInboxT()
  useDocumentTitle(t('page.activityTitle'))
  const navigate = useNavigate()
  const showAi = useHockiaAiSheet((st) => st.show)
  // One read of the requests for the block and for hiding their duplicate notification rows.
  const requests = useInboxRequests()
  const pendingIds = usePendingRequestIds(requests)
  // Camps & brands on: the bell opens this, so it has an arrow back and no menu (founder 2026-12-28).
  const inner = campsPageOn()
  return (
    <div className="flex-1 bg-white">
      <Header mobileHidden />
      <main className="mx-auto max-w-2xl pb-24 pt-[calc(env(safe-area-inset-top)+0.5rem)] lg:pt-24" data-testid="activity-root">
        {inner && <StatusBarStrip />}
        <LargeTitleBar
          className="pb-3"
          title={t('page.activityTitle')}
          leading={inner ? <BackFromActivity /> : <DrawerAvatarButton />}
          trailing={<HockiaAiButton onClick={() => showAi('header')} testId="activity-hockia-ai" className="mr-1" />}
        />
        <PushNudgeRow />
        {/* Brands: replies owed and the last 30 days at the top (decision 8). Renders nothing for other roles. */}
        <div className="pb-3 empty:hidden"><BrandHomeSummary /></div>
        <InboxActivity
          cardCap={2}
          hideIds={pendingIds}
          requestsLoading={requests.loading}
          requestsBlock={<ActivityRequestsBlock data={requests} onSeeAll={() => navigate(inboxSegmentPath('requests'))} />}
        />
      </main>
    </div>
  )
}

/** Back to the page the bell was tapped on; opened from a push or a link, Home. */
function BackFromActivity() {
  const t = useCommonT()
  const navigate = useNavigate()
  const back = () => (hasEarlierScreen(false) ? navigate(-1) : navigate('/home', { replace: true }))
  // The iPhone edge swipe goes back the same way as the arrow.
  const backRef = useRef(back)
  backRef.current = back
  useEffect(() => registerDetailBack(() => backRef.current(), () => (hasEarlierScreen(false) ? -1 : null)), [])
  return (
    <IconButton label={t('detailNav.back')} onClick={back} className="-ml-1" data-testid="activity-back">
      <BackGlyph className="h-6 w-6" strokeWidth={1.75} />
    </IconButton>
  )
}

function PhoneRequests() {
  const t = useInboxT()
  useDocumentTitle(t('page.requestsTitle'))
  return (
    <div className="flex-1 bg-white">
      <Header mobileHidden />
      <main className="mx-auto max-w-2xl pb-24" data-testid="requests-screen">
        <DetailNavBar pinned="white" parent={t('page.activityTitle')} title={t('page.requestsTitle')} fallbackPath={inboxSegmentPath('activity')} />
        <InboxRequestsSegment />
      </main>
    </div>
  )
}
