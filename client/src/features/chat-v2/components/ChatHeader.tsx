import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, Ban, Mail, Trash2, UserRound } from 'lucide-react'
import Avatar from '@/components/Avatar'
import RoleBadge from '@/components/RoleBadge'
import { EntityAvatar } from '@/components/ui/EntityAvatar'
import { supabase } from '@/lib/supabase'
import { getImageUrl } from '@/lib/imageUrl'
import { coachSpecialtyLabel, humanizeToken, identityLine } from '@/lib/identity'
import type { ConversationParticipant } from '@/types/chat'
import { cn } from '@/lib/utils'
import { clubLeadLeague } from '@/lib/clubProfileCopy'
import { MENU_ICON_CLASS } from '@/lib/report'
import { MoreMenu, type MoreMenuItem } from '@/components/safety/MoreMenu'
import { useReportAction } from '@/components/safety/useReportAction'
import { BackGlyph } from '@/components/ui/BackGlyph'
import { ANDROID_CHROME } from '@/lib/platformChrome'
import { useInboxT } from '@/i18n/ns/inbox'
import { umpireLevelLabel } from '@/lib/umpireLabels'

interface ChatHeaderProps {
  participant?: ConversationParticipant
  onBack: () => void
  /** Label beside the chevron on phones — "Inbox", or where the chat was opened from. */
  backLabel?: string
  profilePath: string | null
  isMobile: boolean
  /** The conversation, so a Report from the "…" says which chat it was. */
  conversationId?: string
  /** "Mark as unread" (a reminder; leaves the thread). */
  onMarkUnread?: () => void
  /** "Delete conversation" (asks first; for this member only). */
  onDeleteConversation?: () => void
  /** "Block <name>" (asks first). Also offered after a report from this menu. */
  onBlock?: () => void
}

/** `line` is the full role line; `short` is what stays when "active today" shares the row. */
type Detail = { line: string; short: string; active: boolean }
const detailCache = new Map<string, Detail>()

/** "Club · Serie A1 · active today" — the role line as everywhere else in the
 *  app; "active today" only when the member shows their activity
 *  (show_last_active). One small read per participant per session. */
function useParticipantDetail(participant: ConversationParticipant | undefined): Detail | null {
  const id = participant?.id ?? null
  const [detail, setDetail] = useState<Detail | null>(() => (id ? detailCache.get(id) ?? null : null))
  useEffect(() => {
    if (!id) return
    const hit = detailCache.get(id)
    if (hit) { setDetail(hit); return }
    let cancelled = false
    void supabase
      .from('profiles')
      .select('role, position, coach_specialization, coach_specialization_custom, mens_league_division, womens_league_division, umpire_level, last_active_at, show_last_active')
      .eq('id', id)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled || !data) return
        const role = data.role
        const extra =
          role === 'player' ? humanizeToken(data.position) :
          role === 'coach' ? (data.coach_specialization ? coachSpecialtyLabel(data.coach_specialization, data.coach_specialization_custom) : null) :
          role === 'club' ? clubLeadLeague(data.mens_league_division, data.womens_league_division) :
          role === 'umpire' ? umpireLevelLabel(data.umpire_level) : null
        const active = Boolean(data.show_last_active && data.last_active_at && Date.now() - new Date(data.last_active_at).getTime() < 86_400_000)
        // Beside "active today" the full line was cut mid-word ("Player, Midfi...",
        // iPhone review 2026-12-22). A person keeps what tells them apart (position,
        // specialisation, level); a club keeps "Club" and its league gives way whole.
        const short = role !== 'club' && extra ? extra : identityLine(role)
        const next = { line: identityLine(role, extra), short, active }
        detailCache.set(id, next)
        setDetail(next)
      })
    return () => { cancelled = true }
  }, [id])
  return detail
}

export function ChatHeader({ participant, onBack, backLabel, profilePath, isMobile, conversationId, onMarkUnread, onDeleteConversation, onBlock }: ChatHeaderProps) {
  const t = useInboxT()
  const participantName = participant?.full_name || participant?.username || t('chat.header.memberFallback')
  const initials = participant?.full_name?.charAt(0).toUpperCase() || 'P'
  const detail = useParticipantDetail(participant)
  const navigate = useNavigate()
  // People by first name; a club or brand by its full name ("Block E2E" read wrong).
  const firstName = participant?.role === 'club' || participant?.role === 'brand' ? participantName : participantName.split(' ')[0] || participantName
  const report = useReportAction({
    targetId: participant?.id,
    subject: 'chat',
    contentId: conversationId,
    offerBlock: onBlock ? { name: firstName, onBlock } : undefined,
  })

  // "…" top right (Figma Chat): View profile · Mark as unread · Report ·
  // Block · Delete conversation — same wording and place as every other "…" menu.
  // The other person is never told about any of them.
  const menuItems: MoreMenuItem[] = participant?.id ? [
    ...(profilePath ? [{ key: 'profile', label: t('chat.header.viewProfile'), icon: <UserRound className={MENU_ICON_CLASS} strokeWidth={1.8} />, onSelect: () => navigate(profilePath) }] : []),
    ...(onMarkUnread ? [{ key: 'unread', label: t('chat.header.markUnread'), icon: <Mail className={MENU_ICON_CLASS} strokeWidth={1.8} />, onSelect: onMarkUnread }] : []),
    report.item,
    ...(onBlock ? [{ key: 'block', label: t('chat.header.block', { name: firstName }), icon: <Ban className={MENU_ICON_CLASS} strokeWidth={1.8} />, onSelect: onBlock, destructive: true }] : []),
    ...(onDeleteConversation ? [{ key: 'delete', label: t('chat.header.deleteConversation'), icon: <Trash2 className={MENU_ICON_CLASS} strokeWidth={1.8} />, onSelect: onDeleteConversation, destructive: true }] : []),
  ] : []
  const menu = menuItems.length > 0 ? (
    <>
      <MoreMenu items={menuItems} title={participantName} label={t('chat.header.options')} testId="chat-more-menu" triggerClassName={isMobile ? '-mr-2 flex h-11 w-11 shrink-0 items-center justify-center text-ink-1' : undefined} iconClassName={isMobile ? 'h-6 w-6' : undefined} />
      {report.sheet}
    </>
  ) : null

  if (isMobile) {
    // Figma Chat (100:636): "‹ Inbox" in purple, 32px avatar (clubs squared),
    // 15/semibold name, 12px role line, hairline below.
    const identityText = detail ? (detail.active ? detail.short : detail.line) : identityLine(participant?.role)
    const roleLine = (
      <>
        {identityText ? <span className="min-w-0 truncate">{identityText} </span> : null}
        {/* Never cut: the role and league give way first (UX lead 2026-12-19). */}
        {detail?.active ? <span className={cn('shrink-0 whitespace-nowrap', identityText && 'ml-2 text-ink-3')}>{t('chat.header.activeToday')}</span> : null}
      </>
    )
    const avatar = participant?.avatar_url ? getImageUrl(participant.avatar_url, 'avatar-sm') ?? participant.avatar_url : null
    const identity = (
      <>
        <EntityAvatar src={avatar} name={participantName} role={participant?.role} size={32} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-row font-semibold text-ink-1">{participantName}</span>
          <span className="flex overflow-hidden text-caption text-ink-2">{roleLine}</span>
        </span>
      </>
    )
    return (
      <header className="relative flex h-[52px] flex-shrink-0 items-center gap-2 border-b border-line bg-white pl-2 pr-4" data-testid="chat-header">
        {/* iOS: chevron + where the chat was opened from. Android: the Material arrow alone, in ink. */}
        <button type="button" onClick={onBack} aria-label={backLabel ? t('chat.header.backTo', { label: backLabel }) : t('messagesPage.back.fallback')} className={cn('flex h-11 items-center pr-1 text-body', ANDROID_CHROME ? 'text-ink-1' : 'text-hockia-primary')}>
          <span className="flex h-11 w-9 items-center justify-center"><BackGlyph className="h-6 w-6" strokeWidth={2} /></span>
          {!ANDROID_CHROME && backLabel && <span className="max-w-[96px] truncate">{backLabel}</span>}
        </button>
        {profilePath ? (
          <Link to={profilePath} className="flex min-w-0 flex-1 items-center gap-2.5" aria-label={t('chat.header.viewNamedProfile', { name: participantName })}>{identity}</Link>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-2.5">{identity}</div>
        )}
        {menu}
      </header>
    )
  }

  const headerContents = (
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-2">
        {profilePath ? (
          <Link
            to={profilePath}
            className="max-w-[200px] truncate text-base font-semibold text-ink-1 transition hover:text-brand-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary sm:max-w-[280px]"
          >
            {participantName}
          </Link>
        ) : (
          <h2 className="max-w-[200px] truncate text-base font-semibold text-ink-1 sm:max-w-[280px]">{participantName}</h2>
        )}
        <RoleBadge role={participant?.role ?? 'member'} className="text-xs flex-shrink-0" />
      </div>
    </div>
  )

  return (
    <header className={cn('relative flex h-16 flex-shrink-0 items-center gap-3 border-b border-line bg-white py-3 text-left', 'px-4 md:px-5')}>
      {isMobile && (
        <button type="button" onClick={onBack} className="-ml-1 rounded-full p-2 transition-colors hover:bg-surface-muted" aria-label={t('chat.header.backToConversations')}>
          <ArrowLeft className="h-5 w-5 text-ink-2" />
        </button>
      )}
      {profilePath ? (
        <Link to={profilePath} className="flex-shrink-0 rounded-full" aria-label={t('chat.header.viewNamedProfile', { name: participantName })}>
          <Avatar src={participant?.avatar_url || undefined} alt={participantName} initials={initials} className="h-10 w-10 text-base ring-2 ring-line" enablePreview={false} role={participant?.role} />
        </Link>
      ) : (
        <Avatar src={participant?.avatar_url || undefined} alt={participantName} initials={initials} className="h-10 w-10 text-base ring-2 ring-line" enablePreview={false} role={participant?.role} />
      )}
      {headerContents}
      {menu}
    </header>
  )
}
