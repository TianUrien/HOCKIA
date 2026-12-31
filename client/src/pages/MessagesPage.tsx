import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { SearchClearButton } from '@/components/ui/SearchClearButton'
import { Search, MessageCircle, Plus, Pencil, Bell, UserPlus } from 'lucide-react'
import * as Sentry from '@sentry/react'
import { useAuthStore } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js'
import ConversationList from '@/components/ConversationList'
import ChatWindowV2 from '@/features/chat-v2/ChatWindowV2'
import type { ChatMessageEvent, ConversationOrigin } from '@/types/chat'
import Header from '@/components/Header'
import { ConversationSkeleton } from '@/components/Skeleton'
import { NewMessageModal } from '@/components'
import { queryClient } from '@/lib/queryClient'
import { entryBehind } from '@/lib/returnTo'
import { hasEarlierScreen } from '@/lib/nativeBack'
import { registerDetailBack } from '@/lib/edgeBack'
import { openedInApp } from '@/components/world/worldNav'
import { qk } from '@/lib/queryKeys'
import { monitor } from '@/lib/monitor'
import { logger } from '@/lib/logger'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useBodyScrollLock } from '@/hooks/useBodyScrollLock'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { reportSupabaseError } from '@/lib/sentryHelpers'
import { useClubApplicationWith, useClubInboxMeta } from '@/hooks/useClubInbox'
import { IconButton } from '@/components/ui/IconButton'
import { InboxActivity } from '@/components/inbox/InboxActivity'
import { InboxRequestsSegment, InboxSegmentControl } from '@/components/inbox/InboxSegments'
import { inboxSegmentFromPath, inboxSegmentPath, useRefreshInboxEdges, type InboxSegment } from '@/lib/inboxSegments'
import { ApplicantChatEmpty, ChatApplicationCard } from '@/components/club/ChatApplicationCard'
import { applicantChatEmpty } from '@/lib/clubInbox'
import { ThreadSkeleton } from '@/components/ScreenSkeletons'
import { readChatSeed, seedConversation } from '@/lib/chatSeed'
import { invalidateConversationCaches, useConversationActions } from '@/lib/conversationActions'
import { ConversationActionsSheet, type ConversationActionTarget } from '@/components/inbox/ConversationActionsSheet'
import { BlockMemberSheet, type BlockTarget } from '@/components/safety/BlockMemberSheet'
import { tInbox, useInboxT } from '@/i18n/ns/inbox'

interface ConversationDBRow {
  id: string
  last_message_at: string | null
  updated_at: string
  [key: string]: unknown
}

interface ConversationRpcRow {
  conversation_id: string
  other_participant_id: string
  other_participant_name: string | null
  other_participant_username: string | null
  other_participant_avatar: string | null
  other_participant_role: string | null
  last_message_content: string | null
  last_message_sent_at: string | null
  last_message_sender_id: string | null
  unread_count: number | null
  conversation_created_at: string
  conversation_updated_at: string
  conversation_last_message_at: string | null
  has_more?: boolean
}

const CONVERSATIONS_PAGE_SIZE = 25

const CONVERSATION_REALTIME_DEBOUNCE_MS = (() => {
  const env = import.meta.env ? (import.meta.env as Record<string, string | undefined>) : {}
  const raw = env.VITE_CONVERSATION_REALTIME_DEBOUNCE_MS
  const parsed = raw ? Number(raw) : NaN
  if (Number.isFinite(parsed) && parsed > 0) {
    return parsed
  }
  return 200
})()

interface Conversation {
  id: string
  participant_one_id: string
  participant_two_id: string
  created_at: string
  updated_at: string
  last_message_at: string | null
  otherParticipant?: {
    id: string
    full_name: string
    username: string | null
    avatar_url: string | null
    role: 'player' | 'coach' | 'club' | 'umpire' | 'brand'
  }
  lastMessage?: {
    content: string
    sent_at: string
    sender_id: string
  }
  unreadCount?: number
  isPending?: boolean
  sortTimestamp?: string | null
  origin?: ConversationOrigin
}

/** The screen the arrow goes to: the one the opener named, else the one right
 *  behind. "Messages" when that is the list, or nothing is behind (Back opens
 *  it). A screen without a name here gives the arrow alone (iPhone review
 *  2026-12-20: a chat opened from Activity said "Messages"). */
function backLabelFor(state: { returnTo?: unknown; from?: unknown; backLabel?: unknown } | null, behind: string | null): string | undefined {
  // The opener names itself (Applicant review → the applicant's first name, D1.21).
  if (typeof state?.backLabel === 'string' && state.backLabel.trim()) return state.backLabel.trim()
  const path = typeof state?.returnTo === 'string' ? state.returnTo : typeof state?.from === 'string' ? state.from : behind
  if (!path) return openedInApp() ? undefined : tInbox('messagesPage.back.inbox')
  if (/^\/(players|coaches|clubs|brands|umpires)\b/.test(path)) return tInbox('messagesPage.back.profile')
  if (/^\/dashboard\/profile\b/.test(path)) return tInbox('messagesPage.back.profile')
  if (/^\/opportunities\/[^/]+/.test(path)) return tInbox('messagesPage.back.opportunity')
  if (/^\/opportunities\b/.test(path)) return tInbox('messagesPage.back.opportunities')
  if (/^\/community\b/.test(path)) return tInbox('messagesPage.back.community')
  // Phone tabs (nav v2): /inbox is Messages, /inbox/activity and /inbox/requests are Activity.
  if (/^\/(inbox\/(activity|requests)|notifications)\b/.test(path)) return tInbox('messagesPage.back.activity')
  if (/^\/(inbox|messages)\b/.test(path)) return tInbox('messagesPage.back.inbox')
  if (/^\/home\b/.test(path)) return tInbox('messagesPage.back.home')
  return undefined
}

export default function MessagesPage() {
  const t = useInboxT()
  const { user, profile: viewerProfile } = useAuthStore()
  const location = useLocation()
  const navigate = useNavigate()
  const [behind] = useState(entryBehind)
  const { conversationId: conversationIdParam } = useParams<{ conversationId?: string }>()
  const searchParams = useMemo(() => new URLSearchParams(location.search), [location.search])
  const conversationIdFromQuery = searchParams.get('conversation')
  const newConversationTargetId = searchParams.get('new')
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [pendingConversation, setPendingConversation] = useState<Conversation | null>(null)
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(() => {
    if (conversationIdParam) return conversationIdParam
    if (conversationIdFromQuery) return conversationIdFromQuery
    if (newConversationTargetId) return `pending-${newConversationTargetId}`
    return null
  })
  const [searchQuery, setSearchQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [hasMoreConversations, setHasMoreConversations] = useState(true)
  const [isFetchingMoreConversations, setIsFetchingMoreConversations] = useState(false)
  const [conversationCursor, setConversationCursor] = useState<{ lastMessageAt: string | null; conversationId: string | null } | null>(null)
  const isMobile = useMediaQuery('(max-width: 767px)')
  // Under 1024px the tab bar is on screen and Inbox owns the conversation
  // list; the legacy list here is retired on phones (walkthrough #3).
  const isPhone = useMediaQuery('(max-width: 1023px)')
  const realtimeRefreshTimeoutRef = useRef<number | null>(null)
  const [isNewMessageModalOpen, setIsNewMessageModalOpen] = useState(false)

  // Set selected conversation from URL parameter
  useEffect(() => {
    if (conversationIdParam) {
      setSelectedConversationId(conversationIdParam)
      return
    }

    if (conversationIdFromQuery) {
      setSelectedConversationId(conversationIdFromQuery)
      return
    }

    if (!newConversationTargetId) {
      setSelectedConversationId(null)
    }
  }, [conversationIdParam, conversationIdFromQuery, newConversationTargetId])

  const getConversationSortValue = useCallback((conversation: Conversation) => {
    return (
      conversation.sortTimestamp ||
      conversation.last_message_at ||
      conversation.created_at ||
      conversation.updated_at ||
      null
    )
  }, [])

  const mergeConversationLists = useCallback((existing: Conversation[], incoming: Conversation[]) => {
    const map = new Map<string, Conversation>()
    existing.forEach(conv => map.set(conv.id, conv))
    incoming.forEach(conv => map.set(conv.id, conv))

    return Array.from(map.values()).sort((a, b) => {
      const aValue = getConversationSortValue(a)
      const bValue = getConversationSortValue(b)

      if (!aValue && !bValue) return 0
      if (!aValue) return 1
      if (!bValue) return -1
      if (aValue === bValue) {
        return a.id < b.id ? 1 : -1
      }
      return aValue > bValue ? -1 : 1
    })
  }, [getConversationSortValue])

  const fetchConversations = useCallback(async (options?: {
    force?: boolean
    append?: boolean
    cursor?: { lastMessageAt: string | null; conversationId: string | null } | null
  }) => {
    if (!user?.id) return

    const safeLimit = CONVERSATIONS_PAGE_SIZE
    const cursor = options?.cursor ?? null
    const queryKey = qk.conversations(
      user.id,
      `${cursor?.lastMessageAt ?? 'root'}-${cursor?.conversationId ?? 'root'}`,
    )

    if (options?.append) {
      setIsFetchingMoreConversations(true)
    } else if (options?.force) {
      setHasMoreConversations(true)
      setConversationCursor(null)
    }

    await monitor.measure('fetch_conversations', async () => {
      if (options?.force) {
        logger.debug('Forcing conversations refresh', { queryKey })
      }

      try {
        setError(null)
        // staleTime 0 on force gives a fresh fetch that still joins any
        // in-flight request; otherwise pages stay warm for 60s.
        const rows = await queryClient.fetchQuery({
          queryKey,
          staleTime: options?.force ? 0 : 60_000,
          retry: false,
          queryFn: async () => {
            let data: ConversationRpcRow[] = []
            let lastError: unknown = null
            const maxAttempts = 3

            for (let attempt = 0; attempt < maxAttempts; attempt++) {
              try {
                Sentry.addBreadcrumb({
                  category: 'supabase',
                  message: 'fetch_conversations.rpc',
                  data: { userId: user.id, cursor },
                  level: 'info'
                })
                const result = await supabase.rpc('get_user_conversations', {
                  p_user_id: user.id,
                  p_limit: safeLimit,
                  p_cursor_last_message_at: cursor?.lastMessageAt ?? undefined,
                  p_cursor_conversation_id: cursor?.conversationId ?? undefined
                })

                if (result.error) throw result.error

                data = result.data ?? []
                lastError = null
                break
              } catch (err) {
                lastError = err
                if (attempt < maxAttempts - 1) {
                  await new Promise(resolve => setTimeout(resolve, 300 * Math.pow(2, attempt)))
                }
              }
            }

            if (lastError) throw lastError

            return data as ConversationRpcRow[] | null
          },
        })

        const safeRows = rows ?? []

        const normalized = safeRows.map((row: ConversationRpcRow) => {
          const sortTimestamp = row.conversation_last_message_at || row.conversation_created_at || row.conversation_updated_at || null
          return {
            id: row.conversation_id,
            participant_one_id: user.id,
            participant_two_id: row.other_participant_id,
            created_at: row.conversation_created_at,
            updated_at: row.conversation_updated_at,
            last_message_at: row.conversation_last_message_at,
            otherParticipant: row.other_participant_name
              ? {
                  id: row.other_participant_id,
                  full_name: row.other_participant_name,
                  username: row.other_participant_username,
                  avatar_url: row.other_participant_avatar,
                  role: row.other_participant_role as 'player' | 'coach' | 'club' | 'umpire' | 'brand'
                }
              : undefined,
            lastMessage: row.last_message_content
              ? {
                  content: row.last_message_content,
                  sent_at: row.last_message_sent_at,
                  sender_id: row.last_message_sender_id
                }
              : undefined,
            unreadCount: Number(row.unread_count ?? 0),
            sortTimestamp,
            _has_more: Boolean(row.has_more)
          } as Conversation & { _has_more: boolean }
        })

        const hasMore = normalized.some(row => row._has_more)
        const sanitized = normalized.map(item => {
          const { _has_more, ...rest } = item
          void _has_more
          return rest
        })
        if (options?.append) {
          setConversations(prev => {
            const merged = mergeConversationLists(prev, sanitized)
            return merged
          })
        } else {
          setConversations(sanitized)
        }

        setHasMoreConversations(hasMore)

        const cursorSource = sanitized[sanitized.length - 1]
        setConversationCursor(
          cursorSource
            ? {
                lastMessageAt: getConversationSortValue(cursorSource),
                conversationId: cursorSource.id
              }
            : null
        )
      } catch (error) {
        logger.error('Error fetching conversations:', error)
        reportSupabaseError('messaging_list.fetch_conversations', error, {
          userId: user?.id ?? null,
          cursor
        }, {
          feature: 'messaging_list',
          operation: 'fetch_conversations'
        })
        setError(tInbox('messagesPage.loadFailed'))
      } finally {
        if (options?.append) {
          setIsFetchingMoreConversations(false)
        }
        setLoading(false)
      }
    }, { userId: user.id })
  }, [getConversationSortValue, mergeConversationLists, user?.id])

  const scheduleRealtimeRefresh = useCallback(() => {
    if (typeof window === 'undefined') {
      void fetchConversations({ force: true })
      return
    }

    if (realtimeRefreshTimeoutRef.current !== null) {
      return
    }

    realtimeRefreshTimeoutRef.current = window.setTimeout(() => {
      realtimeRefreshTimeoutRef.current = null
      void fetchConversations({ force: true })
    }, CONVERSATION_REALTIME_DEBOUNCE_MS)
  }, [fetchConversations])

  useEffect(() => {
    if (user?.id) {
      // Force refresh on mount to ensure we have the latest conversations
      // This prevents stale data if the user received messages while on another page
      fetchConversations({ force: true })
    }
  }, [user?.id, fetchConversations]) // Fixed: Use user?.id instead of user object

  // Remove forced refresh on navigation - rely on real-time updates instead

  useEffect(() => {
    if (!user?.id) return

    const targetUserId = newConversationTargetId

    if (!targetUserId) {
      setPendingConversation(null)
      return
    }

    if (targetUserId === user.id) {
      logger.warn('Ignoring request to start conversation with self', { targetUserId })
      setPendingConversation(null)
      return
    }

    const existingConversation = conversations.find(
      (conv) =>
        (conv.participant_one_id === user.id && conv.participant_two_id === targetUserId) ||
        (conv.participant_two_id === user.id && conv.participant_one_id === targetUserId)
    )

    if (existingConversation) {
      setPendingConversation(null)
      setSelectedConversationId(existingConversation.id)
      const nextParams = new URLSearchParams(searchParams)
      nextParams.set('conversation', existingConversation.id)
      nextParams.delete('new')
      const nextSearch = nextParams.toString()
      navigate(
        {
          pathname: `/messages/${existingConversation.id}`,
          search: nextSearch ? `?${nextSearch}` : ''
        },
        // Preserve location.state across the URL upgrade — otherwise
        // navigation `state: { returnTo }` set by the upstream entry
        // point (profile Message button, etc.) is wiped to null, and
        // the back button falls back to the inbox. Bug surfaced by
        // QA agent on commit b1ddcdc: profile→Message→back returned
        // to /messages instead of the originating profile because
        // this replace dropped the state.
        { replace: true, state: location.state }
      )
      return
    }

    if (
      pendingConversation &&
      ((pendingConversation.participant_one_id === user.id && pendingConversation.participant_two_id === targetUserId) ||
        (pendingConversation.participant_two_id === user.id && pendingConversation.participant_one_id === targetUserId))
    ) {
      setSelectedConversationId(pendingConversation.id)
      return
    }

    let isCancelled = false

    const loadPendingParticipant = async () => {
      try {
        Sentry.addBreadcrumb({
          category: 'supabase',
          message: 'load_pending_participant.profile',
          data: { targetUserId },
          level: 'info'
        })
        const { data, error } = await supabase
          .from('profiles')
          .select('id, full_name, username, avatar_url, role')
          .eq('id', targetUserId)
          .maybeSingle()

        if (isCancelled) return

        if (error || !data) {
          logger.error('Failed to load participant for pending conversation', { error, targetUserId })
          setPendingConversation(null)
          return
        }

        const pendingId = `pending-${targetUserId}`
        // Origin is passed by the entry point via navigation state (preserved
        // across the ?new= → /messages/pending-<id> upgrades below). Sites that
        // pass none fall back to 'Direct' (generic compose).
        const messageOrigin =
          (location.state as { messageOrigin?: ConversationOrigin } | null)?.messageOrigin ?? 'Direct'
        setPendingConversation({
          id: pendingId,
          participant_one_id: user.id,
          participant_two_id: targetUserId,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          last_message_at: null,
          otherParticipant: {
            id: data.id,
            full_name: data.full_name || '',
            username: data.username,
            avatar_url: data.avatar_url,
            role: ((data.role ?? 'player') as 'player' | 'coach' | 'club' | 'umpire' | 'brand')
          },
          unreadCount: 0,
          isPending: true,
          origin: messageOrigin
        })
        setSelectedConversationId(pendingId)
        const nextParams = new URLSearchParams(searchParams)
        nextParams.set('new', targetUserId)
        nextParams.delete('conversation')
        const nextSearch = nextParams.toString()
        navigate(
          {
            pathname: `/messages/${pendingId}`,
            search: nextSearch ? `?${nextSearch}` : ''
          },
          // Preserve location.state — see matching note above on the
          // existing-conversation upgrade. Without this, the
          // `?new=` → `/messages/pending-<id>` upgrade drops the
          // returnTo set by profile/preview/references entry points.
          { replace: true, state: location.state }
        )
      } catch (error) {
        if (isCancelled) return
        logger.error('Unexpected error loading pending conversation', { error, targetUserId })
        reportSupabaseError('messaging_list.load_pending_participant', error, {
          targetUserId
        }, {
          feature: 'messaging_list',
          operation: 'load_pending_participant'
        })
        setPendingConversation(null)
      }
    }

    loadPendingParticipant()

    return () => {
      isCancelled = true
    }
  }, [newConversationTargetId, user?.id, conversations, pendingConversation, navigate, searchParams, location.state])

  // Participant-scoped realtime: refresh whenever any conversation involving the user changes
  useEffect(() => {
    if (!user?.id) {
      return
    }

    const handleConversationChange = (payload: RealtimePostgresChangesPayload<ConversationDBRow>) => {
      if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
        const newRecord = payload.new
        setConversations(prev => {
          const exists = prev.find(c => c.id === newRecord.id)
          if (exists) {
            // Update the conversation and move to front (most recent) — O(n) vs O(n log n) full sort
            const newLastMessageAt = newRecord.last_message_at || exists.last_message_at
            const newSortTimestamp = newLastMessageAt || newRecord.updated_at || exists.sortTimestamp
            const updated = {
              ...exists,
              last_message_at: newLastMessageAt,
              updated_at: newRecord.updated_at || exists.updated_at,
              sortTimestamp: newSortTimestamp,
            }
            return [updated, ...prev.filter(c => c.id !== newRecord.id)]
          }
          return prev
        })

        scheduleRealtimeRefresh()
      }
    }

    const channel = supabase
      .channel(`conversation-events:${user.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'conversations',
          filter: `participant_one_id=eq.${user.id}`
        },
        handleConversationChange
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'conversations',
          filter: `participant_two_id=eq.${user.id}`
        },
        handleConversationChange
      )
      .subscribe()

    return () => {
      if (typeof window !== 'undefined' && realtimeRefreshTimeoutRef.current !== null) {
        window.clearTimeout(realtimeRefreshTimeoutRef.current)
        realtimeRefreshTimeoutRef.current = null
      }
      supabase.removeChannel(channel)
    }
  }, [fetchConversations, scheduleRealtimeRefresh, user?.id])

  const combinedConversations = useMemo(() => {
    if (!pendingConversation) return conversations

    const duplicateExists = conversations.some(
      (conv) =>
        (conv.participant_one_id === pendingConversation.participant_one_id &&
          conv.participant_two_id === pendingConversation.participant_two_id) ||
        (conv.participant_one_id === pendingConversation.participant_two_id &&
          conv.participant_two_id === pendingConversation.participant_one_id)
    )

    if (duplicateExists) {
      return conversations
    }

    return [pendingConversation, ...conversations]
  }, [conversations, pendingConversation])

  const normalizedQuery = searchQuery.trim().toLowerCase()

  const filteredConversations = normalizedQuery
    ? combinedConversations.filter((conv) => {
        const name = conv.otherParticipant?.full_name?.toLowerCase() ?? ''
        return name.includes(normalizedQuery)
      })
    : combinedConversations

  // Opened from a list row: until this page's own list has loaded, the row's
  // data stands in, so the chat's header is there at once (never a grey one).
  const chatSeed = useMemo(() => readChatSeed(location.state, selectedConversationId), [location.state, selectedConversationId])
  const selectedConversation = useMemo(
    () => {
      const found = combinedConversations.find((conv) => conv.id === selectedConversationId)
      if (found) return found
      // Fault 81: the list arrived and already has a chat with the person of
      // the pending one. The pending row is gone from the list, and the effect
      // that selects the real chat runs after this render. Without this, no
      // chat was selected for one render: the window closed and reopened, and
      // what the member was typing was lost.
      if (selectedConversationId?.startsWith('pending-') && user?.id) {
        const otherId = selectedConversationId.slice('pending-'.length)
        const real = combinedConversations.find(
          (conv) =>
            !conv.isPending &&
            ((conv.participant_one_id === user.id && conv.participant_two_id === otherId) ||
              (conv.participant_two_id === user.id && conv.participant_one_id === otherId)),
        )
        if (real) return real
      }
      return loading && chatSeed && user?.id ? seedConversation(chatSeed, user.id) : undefined
    },
    [combinedConversations, selectedConversationId, loading, chatSeed, user?.id],
  )
  // Club v2 Chat (Figma D1.20 / D1.21): the application card on top, a useful
  // empty line for a new chat with an applicant, no read receipts. Phones only.
  const clubV2Chat = isPhone && viewerProfile?.role === 'club'
  const { data: chatApplication = null } = useClubApplicationWith(user?.id ?? null, selectedConversation?.otherParticipant?.id ?? null, clubV2Chat)
  const hasActiveConversation = Boolean(selectedConversationId)

  // Desktop: one master-detail inbox (design audit 2026-10-21, B4). /inbox,
  // /inbox/:segment, /messages and /messages/:id all render this page; the
  // segment comes from the path and a thread always belongs to Messages.
  const segment: InboxSegment = isPhone ? 'messages' : inboxSegmentFromPath(location.pathname)
  const setSegment = useCallback((next: InboxSegment) => {
    navigate(inboxSegmentPath(next))
  }, [navigate])
  useRefreshInboxEdges(!isPhone)
  // Clubs: the applicant context line ("Player · Midfielder · Applied") and the
  // amber "owes a first reply" dot, as in the phone Inbox.
  const clubMetaRows = useMemo(
    () => combinedConversations
      .filter((c) => !c.isPending && c.otherParticipant?.id)
      .map((c) => ({ conversation_id: c.id, other_participant_id: c.otherParticipant!.id, last_message_sender_id: c.lastMessage?.sender_id ?? null })),
    [combinedConversations],
  )
  const { data: clubMeta } = useClubInboxMeta(user?.id ?? null, clubMetaRows, !isPhone && viewerProfile?.role === 'club')

  // Title: chat thread shows the other participant's name when known so
  // the browser tab + history reflects which conversation is open.
  // Falls back to "Messages" for the list view or while a thread is
  // resolving its participant data.
  useDocumentTitle(
    selectedConversation?.otherParticipant?.full_name
      ? t('messagesPage.documentTitleThread', { name: selectedConversation.otherParticipant.full_name })
      : isPhone || !location.pathname.startsWith('/inbox') ? t('messagesPage.documentTitleMessages') : t('messagesPage.documentTitleInbox'),
  )
  const shouldHideGlobalHeader = Boolean(isMobile && hasActiveConversation)
  const conversationListKey = shouldHideGlobalHeader ? 'immersive-hidden' : 'list-visible'
  const shouldLockBodyScroll = shouldHideGlobalHeader
  useBodyScrollLock(shouldLockBodyScroll)

  const handleSelectConversation = useCallback(
    (conversationId: string) => {
      const selected = combinedConversations.find((conv) => conv.id === conversationId)

      setSelectedConversationId(conversationId)
      setConversations(prev =>
        prev.map(conv =>
          conv.id === conversationId
            ? {
                ...conv,
                unreadCount: 0
              }
            : conv
        )
      )

      const nextParams = new URLSearchParams(searchParams)

      if (selected?.isPending) {
        const targetId =
          selected.participant_one_id === user?.id
            ? selected.participant_two_id
            : selected.participant_one_id

        if (targetId) {
          nextParams.set('new', targetId)
        }
        nextParams.delete('conversation')
      } else {
        nextParams.set('conversation', conversationId)
        nextParams.delete('new')
      }

      const nextSearch = nextParams.toString()
      navigate({
        pathname: `/messages/${conversationId}`,
        search: nextSearch ? `?${nextSearch}` : ''
      })
    },
    [combinedConversations, navigate, searchParams, user?.id]
  )

  const handleBackToList = useCallback(() => {
    // Context-aware back: if the caller passed a returnTo via
    // location.state (e.g. profile Message button stores the profile
    // path before navigating here), the user lands back on the surface
    // they came from. Its history entry is right behind this one (every
    // URL change of the chat replaces), so a real Back brings its scroll
    // and state with it; opening returnTo made a second copy at the top
    // (UX lead 2026-12-19). Only a chat with nothing behind it opens
    // returnTo, replacing itself so browser-back doesn't loop.
    //
    // Fall back to the inbox-style behavior (clear conversation
    // selection, stay on /messages) when no returnTo is present —
    // matches the "opened from inbox" + "opened via deep link" cases.
    const state = location.state as { returnTo?: unknown; from?: unknown } | null
    const returnTo = typeof state?.returnTo === 'string' ? state.returnTo : typeof state?.from === 'string' ? state.from : null
    if (returnTo) {
      if (((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0) navigate(-1)
      else navigate(returnTo, { replace: true })
      return
    }
    if (isPhone) {
      // Back must return to where you came from: Inbox (its segment and scroll
      // come back with the history entry), a profile, the Apply sheet… A deep
      // link with no history falls back to Inbox › Messages.
      if (location.key !== 'default' && window.history.length > 1) navigate(-1)
      else navigate('/inbox', { replace: true })
      return
    }
    setSelectedConversationId(null)
    setPendingConversation(null)
    const nextParams = new URLSearchParams(searchParams)
    nextParams.delete('conversation')
    nextParams.delete('new')
    const nextSearch = nextParams.toString()
    navigate({
      pathname: '/messages',
      search: nextSearch ? `?${nextSearch}` : ''
    })
  }, [navigate, searchParams, location.state, location.key, isPhone])

  // The iPhone edge swipe leaves an open chat the same way as its arrow.
  const backToListRef = useRef(handleBackToList)
  backToListRef.current = handleBackToList
  const chatOpenOnPhone = isPhone && Boolean(selectedConversationId)
  useEffect(() => {
    if (!chatOpenOnPhone) return
    return registerDetailBack(() => backToListRef.current(), () => (hasEarlierScreen(false) ? -1 : null))
  }, [chatOpenOnPhone])

  const handleConversationCreated = useCallback(
    (createdConversation: Conversation) => {
      setPendingConversation(null)
      setSelectedConversationId(createdConversation.id)

      // Optimistically add/update conversation in local state
      setConversations((prev) => {
        const existingIndex = prev.findIndex((conv) => conv.id === createdConversation.id)
        const normalizedConversation: Conversation = {
          ...createdConversation,
          last_message_at: createdConversation.last_message_at ?? createdConversation.updated_at,
          unreadCount: createdConversation.unreadCount ?? 0
        }

        if (existingIndex >= 0) {
          const next = [...prev]
          next[existingIndex] = {
            ...next[existingIndex],
            ...normalizedConversation
          }
          return next
        }

        return [normalizedConversation, ...prev]
      })

      const nextParams = new URLSearchParams(searchParams)
      nextParams.set('conversation', createdConversation.id)
      nextParams.delete('new')
      const nextSearch = nextParams.toString()
      navigate(
        {
          pathname: `/messages/${createdConversation.id}`,
          search: nextSearch ? `?${nextSearch}` : ''
        },
        // Preserve returnTo across the pending → real-conversation
        // URL transition. Replace so the user doesn't navigate-back
        // into the pending URL.
        { replace: true, state: location.state }
      )
      // Don't force refresh - real-time subscription will handle updates
    },
    [navigate, searchParams, location.state]
  )

  const handleConversationRead = useCallback(
    (conversationId: string) => {
      setConversations(prev =>
        prev.map(conv =>
          conv.id === conversationId
            ? {
                ...conv,
                unreadCount: 0
              }
            : conv
        )
      )

      if (user?.id) {
        // Prefix invalidation covers every cursor page. (The old
        // requestCache.invalidate('conversations-<uid>') was an
        // exact-string delete that never matched the cursor-suffixed
        // keys — a silent no-op this migration fixes.)
        void queryClient.invalidateQueries({ queryKey: ['conversations', 'page', user.id] })
      }
    },
    [user?.id]
  )

  // Row and thread actions (founder 2026-11-10): mark unread/read, delete for me.
  const { setUnread, deleteConversation } = useConversationActions(user?.id ?? null)
  const [actionTarget, setActionTarget] = useState<{ target: ConversationActionTarget; deleteOnly: boolean } | null>(null)

  const handleToggleUnread = useCallback(async (conversationId: string, unread: boolean) => {
    setConversations(prev => prev.map(conv => (
      conv.id === conversationId ? { ...conv, unreadCount: unread ? Math.max(1, conv.unreadCount ?? 0) : 0 } : conv
    )))
    const ok = await setUnread(conversationId, unread)
    // From an open thread, "Mark as unread" means "come back to it later".
    if (ok && unread && selectedConversationId === conversationId) handleBackToList()
    return ok
  }, [handleBackToList, selectedConversationId, setUnread])

  const handleDeleteConversation = useCallback(async (conversationId: string) => {
    const ok = await deleteConversation(conversationId)
    if (ok) {
      setConversations(prev => prev.filter(conv => conv.id !== conversationId))
      if (selectedConversationId === conversationId) handleBackToList()
    }
    return ok
  }, [deleteConversation, handleBackToList, selectedConversationId])

  // Block from the chat "…" or a row's menu: the conversation leaves the list
  // (the server hides blocked pairs) and an open thread closes.
  const [blockTarget, setBlockTarget] = useState<BlockTarget | null>(null)
  const handleBlocked = useCallback((target: BlockTarget) => {
    const gone = conversations.find(conv => conv.otherParticipant?.id === target.id)
    setConversations(prev => prev.filter(conv => conv.otherParticipant?.id !== target.id))
    invalidateConversationCaches(user?.id ?? null)
    if (gone ? selectedConversationId === gone.id : Boolean(selectedConversationId)) handleBackToList()
  }, [conversations, handleBackToList, selectedConversationId, user?.id])

  const handleRequestActions = useCallback((target: ConversationActionTarget, deleteOnly: boolean) => {
    setActionTarget({ target, deleteOnly })
  }, [])

  const handleConversationMessageEvent = useCallback(
    (event: ChatMessageEvent) => {
      if (event.type === 'sent' || event.type === 'received') {
        setConversations(prev => {
          const existing = prev.find(conv => conv.id === event.conversationId)
          if (!existing) {
            return prev
          }

          const isActiveConversation = selectedConversationId === event.conversationId
          const updatedConversation: Conversation = {
            ...existing,
            lastMessage: {
              content: event.message.content,
              sent_at: event.message.sent_at,
              sender_id: event.message.sender_id
            },
            last_message_at: event.message.sent_at,
            unreadCount:
              event.type === 'received'
                ? isActiveConversation
                  ? 0
                  : (existing.unreadCount ?? 0) + 1
                : existing.unreadCount ?? 0
          }

          const others = prev.filter(conv => conv.id !== event.conversationId)
          return [updatedConversation, ...others]
        })
      } else if (event.type === 'read') {
        setConversations(prev =>
          prev.map(conv =>
            conv.id === event.conversationId
              ? { ...conv, unreadCount: 0 }
              : conv
          )
        )
      }
    },
    [selectedConversationId]
  )

  const handleLoadMoreConversations = useCallback(() => {
    if (!hasMoreConversations || isFetchingMoreConversations) {
      return
    }

    fetchConversations({ append: true, cursor: conversationCursor })
  }, [hasMoreConversations, isFetchingMoreConversations, fetchConversations, conversationCursor])

  const isPendingConversation = selectedConversationId?.startsWith('pending-') ?? false
  const isValidConversationId = selectedConversationId
    ? /^[0-9a-fA-F-]{36}$/.test(selectedConversationId)
    : false

  // Self-heal when the URL carries a non-UUID conversation id (stale
  // link, typo, copy-paste mishap). Without this, the loading branch
  // below renders an infinite "Loading conversation…" spinner because
  // the hydration useEffect early-returns on invalid IDs and never
  // sets the not-found path. App Store reviewer flag — fixed
  // 2026-05-29 from the readiness QA pass. Pending IDs are valid
  // even though they don't match the UUID regex, so exclude those.
  useEffect(() => {
    if (!selectedConversationId) return
    if (isPendingConversation) return
    if (isValidConversationId) return
    // Malformed id — clear it + drop the conversation param from the
    // URL so the user lands cleanly on the inbox.
    logger.warn('Invalid conversation id in URL', { selectedConversationId })
    setSelectedConversationId(null)
    const nextParams = new URLSearchParams(searchParams)
    nextParams.delete('conversation')
    nextParams.delete('new')
    const nextSearch = nextParams.toString()
    navigate(
      {
        pathname: '/messages',
        search: nextSearch ? `?${nextSearch}` : '',
      },
      { replace: true },
    )
  }, [selectedConversationId, isPendingConversation, isValidConversationId, navigate, searchParams])

  useEffect(() => {
    if (!user?.id || !selectedConversationId || isPendingConversation || !isValidConversationId) {
      return
    }

    const alreadyLoaded = combinedConversations.some(conv => conv.id === selectedConversationId)
    if (alreadyLoaded) {
      return
    }

    let cancelled = false

    const hydrateConversation = async () => {
      try {
        Sentry.addBreadcrumb({
          category: 'supabase',
          message: 'hydrate_conversation.lookup',
          data: { selectedConversationId },
          level: 'info'
        })
        const { data: conversationRow, error } = await supabase
          .from('conversations')
          .select('*')
          .eq('id', selectedConversationId)
          .maybeSingle()

        if (cancelled) return

        if (error || !conversationRow) {
          logger.warn('Conversation id from URL not found', { selectedConversationId, error })
          setSelectedConversationId(null)
          const nextParams = new URLSearchParams(searchParams)
          nextParams.delete('conversation')
          const nextSearch = nextParams.toString()
          navigate(
            {
              pathname: '/messages',
              search: nextSearch ? `?${nextSearch}` : ''
            },
            { replace: true }
          )
          return
        }

        if (conversationRow.participant_one_id !== user.id && conversationRow.participant_two_id !== user.id) {
          logger.warn('Conversation does not belong to current user', { selectedConversationId })
          setSelectedConversationId(null)
          const nextParams = new URLSearchParams(searchParams)
          nextParams.delete('conversation')
          const nextSearch = nextParams.toString()
          navigate(
            {
              pathname: '/messages',
              search: nextSearch ? `?${nextSearch}` : ''
            },
            { replace: true }
          )
          return
        }

        const otherParticipantId =
          conversationRow.participant_one_id === user.id
            ? conversationRow.participant_two_id
            : conversationRow.participant_one_id

        // allSettled — a single failing query (last-message returns no rows,
        // unread-count throws on a transient network blip, etc.) used to take
        // the whole conversation hydration down with `Promise.all`, dropping
        // the conversation card from the inbox view silently. Each branch
        // now degrades to a safe default and the card still renders.
        const [profileResult, lastMessageResult, unreadCountResult] = await Promise.allSettled([
          (async () => {
            Sentry.addBreadcrumb({
              category: 'supabase',
              message: 'hydrate_conversation.profile',
              data: { otherParticipantId },
              level: 'info'
            })
            return supabase
              .from('profiles')
              .select('id, full_name, username, avatar_url, role')
              .eq('id', otherParticipantId)
              .maybeSingle()
          })(),
          (async () => {
            Sentry.addBreadcrumb({
              category: 'supabase',
              message: 'hydrate_conversation.last_message',
              data: { selectedConversationId },
              level: 'info'
            })
            return supabase
              .from('messages')
              .select('content, sent_at, sender_id')
              .eq('conversation_id', conversationRow.id)
              .order('sent_at', { ascending: false })
              .limit(1)
          })(),
          (async () => {
            Sentry.addBreadcrumb({
              category: 'supabase',
              message: 'hydrate_conversation.unread_count',
              data: { selectedConversationId },
              level: 'info'
            })
            return supabase
              .from('messages')
              .select('id', { count: 'exact', head: true })
              .eq('conversation_id', conversationRow.id)
              .neq('sender_id', user.id)
              .is('read_at', null)
          })()
        ])

        if (cancelled) return

        // Profile: a failed lookup leaves otherParticipant undefined, which
        // the JSX below already handles. Log + continue.
        const profileData = profileResult.status === 'fulfilled'
          ? profileResult.value.data
          : (Sentry.captureException(profileResult.reason, { tags: { phase: 'hydrate_conversation.profile' } }), null)

        // Last message: missing data → no preview. Common (brand-new
        // conversation with no messages yet).
        const lastMessageRows = lastMessageResult.status === 'fulfilled'
          ? lastMessageResult.value.data
          : (Sentry.captureException(lastMessageResult.reason, { tags: { phase: 'hydrate_conversation.last_message' } }), null)
        const lastMessageData = (lastMessageRows && lastMessageRows[0]) || null

        // Unread count: failure → assume 0 unread (don't bubble red dot
        // based on noisy data). Worst case: user opens the conversation
        // and the count updates on the realtime refetch.
        const unreadCount = unreadCountResult.status === 'fulfilled'
          ? (unreadCountResult.value.count ?? 0)
          : (Sentry.captureException(unreadCountResult.reason, { tags: { phase: 'hydrate_conversation.unread_count' } }), 0)

        const hydratedConversation: Conversation = {
          id: conversationRow.id,
          participant_one_id: conversationRow.participant_one_id,
          participant_two_id: conversationRow.participant_two_id,
          created_at: conversationRow.created_at,
          updated_at: conversationRow.updated_at,
          last_message_at: conversationRow.last_message_at,
          otherParticipant: profileData
            ? {
                id: profileData.id,
                full_name: profileData.full_name || '',
                username: profileData.username,
                avatar_url: profileData.avatar_url,
                role: (profileData.role ?? 'player') as 'player' | 'coach' | 'club' | 'umpire' | 'brand'
              }
            : undefined,
          lastMessage: lastMessageData
            ? {
                content: lastMessageData.content,
                sent_at: lastMessageData.sent_at,
                sender_id: lastMessageData.sender_id
              }
            : undefined,
          unreadCount
        }

        setConversations(prev => {
          const withoutCurrent = prev.filter(conv => conv.id !== hydratedConversation.id)
          return [hydratedConversation, ...withoutCurrent]
        })
      } catch (error) {
        if (cancelled) return
        logger.error('Failed to hydrate conversation from URL', { error, selectedConversationId })
        reportSupabaseError('messaging_list.hydrate_conversation', error, {
          selectedConversationId,
          isPendingConversation,
          isValidConversationId
        }, {
          feature: 'messaging_list',
          operation: 'hydrate_conversation'
        })
      }
    }

    hydrateConversation()

    return () => {
      cancelled = true
    }
  }, [combinedConversations, navigate, searchParams, selectedConversationId, user?.id, isPendingConversation, isValidConversationId])

  // Desktop pins the page to exactly viewport height so the conversation
  // list scrolls inside its sidebar (overflow-y-auto on the inner list)
  // instead of growing the whole page. Without h-[100dvh], a long
  // conversation list extends the page taller than viewport — Layout's
  // `min-h-screen-dvh` is only a minimum, so the chain has no fixed
  // height to constrain `flex-1 min-h-0` against, and the composer at
  // the bottom of ChatWindowV2 ends up below the fold.
  const rootContainerClasses = isMobile
    ? 'flex flex-1 min-h-0 flex-col bg-white pt-[var(--app-header-offset)]'
    : 'flex h-[100dvh] flex-col bg-surface-muted pt-[var(--app-header-offset)]'

  const mainPaddingClasses = isMobile
    ? shouldHideGlobalHeader
      ? 'mx-auto w-full max-w-7xl px-0'
      : 'mx-auto w-full max-w-7xl px-4 pb-4 pt-4'
    : 'mx-auto w-full max-w-[1248px] flex-1 min-h-0 px-4 py-6 lg:px-6 flex flex-col'

  const containerClasses = shouldHideGlobalHeader
    ? 'flex min-h-0 flex-1 flex-col bg-white md:flex-row'
    : isMobile
      ? 'flex min-h-0 flex-1 flex-col bg-white md:flex-row'
      : 'flex flex-1 min-h-0 flex-row overflow-hidden rounded-[20px] border border-line bg-white shadow-sm'

  if (isPhone && !selectedConversationId && !newConversationTargetId) {
    return <Navigate to="/inbox" replace />
  }

  const threadBackLabel = backLabelFor(location.state as { returnTo?: unknown; from?: unknown; backLabel?: unknown } | null, behind)
  if (loading && shouldHideGlobalHeader && !selectedConversation) return <ThreadSkeleton onBack={handleBackToList} backLabel={threadBackLabel} fullScreen />

  if (loading && !(shouldHideGlobalHeader && selectedConversation)) {
    return (
      <div className={rootContainerClasses}>
        {!shouldHideGlobalHeader && <Header />}
        <main className={mainPaddingClasses}>
          <div className={containerClasses}>
            {/* Left: Conversations list skeleton */}
            <div
              className={`flex w-full flex-shrink-0 flex-col border-r border-gray-200 md:w-80 lg:w-[380px] ${
                hasActiveConversation ? 'hidden md:flex' : 'flex'
              }`}
            >
              <div className="p-4 border-b border-gray-200">
                <div className="h-7 w-28 bg-gray-200 rounded animate-pulse mb-3"></div>
                <div className="h-10 bg-gray-100 rounded-full animate-pulse"></div>
              </div>
              <div className="flex-1 overflow-y-auto">
                {[...Array(8)].map((_, i) => (
                  <ConversationSkeleton key={i} />
                ))}
              </div>
            </div>
            {/* Right: Empty state skeleton */}
            <div className="hidden md:flex flex-1 items-center justify-center bg-gray-50">
              <div className="text-center">
                <div className="w-14 h-14 bg-gray-200 rounded-full animate-pulse mx-auto mb-3"></div>
                <div className="h-5 w-44 bg-gray-200 rounded animate-pulse mx-auto"></div>
              </div>
            </div>
          </div>
        </main>
      </div>
    )
  }

  return (
    <div className={rootContainerClasses}>
      {!shouldHideGlobalHeader && <Header />}

      <main className={mainPaddingClasses}>
        <div className={containerClasses}>
          {/* Left Column - Conversations List */}
          <div
            className={`flex w-full flex-shrink-0 flex-col overflow-hidden border-r border-line md:w-80 lg:w-[380px] ${
              hasActiveConversation ? 'hidden md:flex' : 'flex'
            }`}
          >
            {/* Header: title, New message (an icon, never a second Primary,
                audit B6), the segments on desktop, then search for Messages. */}
            <div className="flex-shrink-0 border-b border-line px-4 pb-3 pt-4">
              <div className="mb-3 flex items-center justify-between">
                <h1 className="text-[22px] font-bold leading-7 text-ink-1">{isPhone ? t('messagesPage.titleMessages') : t('messagesPage.titleInbox')}</h1>
                <IconButton label={t('messagesPage.newMessage')} onClick={() => setIsNewMessageModalOpen(true)}>
                  <Pencil className="h-[22px] w-[22px]" strokeWidth={1.8} />
                </IconButton>
              </div>
              {!isPhone && (
                <div className={segment === 'messages' ? 'mb-3' : undefined} data-testid="inbox-desktop-segments">
                  <InboxSegmentControl value={segment} onChange={setSegment} />
                </div>
              )}

              {/* Search Bar */}
              {segment === 'messages' && (
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-ink-3" strokeWidth={2} aria-hidden="true" />
                <input
                  type="search"
                  data-keyboard-shortcut="search"
                  placeholder={t('messagesPage.searchPlaceholder')}
                  aria-label={t('messagesPage.searchLabel')}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="h-10 w-full rounded-[12px] bg-surface-muted pl-10 pr-11 placeholder-shown:pr-3 text-[16px] leading-[22px] text-ink-1 placeholder:text-ink-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-hockia-primary/40 [&::-webkit-search-cancel-button]:hidden"
                  autoComplete="off"
                  enterKeyHint="search"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                />
                <SearchClearButton value={searchQuery} onClear={() => setSearchQuery('')} />
              </div>
              )}
            </div>

            {/* Conversations List (or the Requests / Activity segment on desktop) */}
            <div className="flex-1 min-h-0 overflow-y-auto">
              {segment === 'requests' ? (
                <div className="pt-2"><InboxRequestsSegment /></div>
              ) : segment === 'activity' ? (
                <div className="pt-2"><InboxActivity /></div>
              ) : error ? (
                <div className="flex flex-col items-center justify-center h-full p-6 text-center">
                  <div className="w-14 h-14 bg-red-50 rounded-full flex items-center justify-center mb-3">
                    <MessageCircle className="w-7 h-7 text-red-400" />
                  </div>
                  <h3 className="text-base font-semibold text-gray-900 mb-1">{t('messagesPage.errorTitle')}</h3>
                  <p className="text-sm text-gray-500 mb-4">{error}</p>
                  <button
                    onClick={() => fetchConversations({ force: true })}
                    className="inline-flex items-center gap-2 rounded-lg bg-white px-3 py-1.5 text-sm font-medium text-gray-700 shadow-sm ring-1 ring-inset ring-gray-300 hover:bg-gray-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-500"
                  >
                    {t('messagesPage.retry')}
                  </button>
                </div>
              ) : filteredConversations.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full p-6 text-center">
                  <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-brand-soft">
                    <MessageCircle className="w-7 h-7 text-hockia-primary" />
                  </div>
                  <h3 className="text-base font-semibold text-gray-900 mb-1">{t('messagesPage.emptyTitle')}</h3>
                  <p className="text-sm text-gray-500 mb-4">
                    {t('messagesPage.emptyBody')}
                  </p>
                  <button
                    type="button"
                    onClick={() => setIsNewMessageModalOpen(true)}
                    className="inline-flex h-11 items-center gap-2 rounded-full bg-hockia-primary px-5 text-[15px] font-semibold text-white transition-opacity hover:opacity-90"
                  >
                    <Plus className="w-4 h-4" />
                    {t('messagesPage.emptyNewMessage')}
                  </button>
                </div>
              ) : (
                <>
                  <ConversationList
                    key={conversationListKey}
                    conversations={filteredConversations}
                    selectedConversationId={selectedConversationId}
                    onSelectConversation={handleSelectConversation}
                    currentUserId={user?.id || ''}
                    variant={isMobile ? 'compact' : 'default'}
                    clubMeta={clubMeta}
                    onToggleUnread={(id, unread) => void handleToggleUnread(id, unread)}
                    onRequestActions={handleRequestActions}
                  />
                  {hasMoreConversations && !searchQuery && (
                    <div className="border-t border-gray-100 p-3">
                      <button
                        type="button"
                        onClick={handleLoadMoreConversations}
                        disabled={isFetchingMoreConversations}
                        className="w-full rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm font-medium text-gray-600 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:text-gray-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-500"
                      >
                        {isFetchingMoreConversations ? t('messagesPage.loadingMore') : t('messagesPage.loadMore')}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Right Column - Chat Window */}
          <div className={`flex min-h-0 flex-1 flex-col overflow-hidden ${hasActiveConversation ? 'flex' : 'hidden md:flex'}`}>
            {selectedConversation ? (
              <ChatWindowV2
                conversation={selectedConversation}
                currentUserId={user?.id || ''}
                onBack={handleBackToList}
                backLabel={threadBackLabel}
                anchor={(location.state as { anchor?: unknown } | null)?.anchor === 'offer' ? 'offer' : undefined}
                anchorApplicationId={typeof (location.state as { anchorApplicationId?: unknown } | null)?.anchorApplicationId === 'string' ? (location.state as { anchorApplicationId: string }).anchorApplicationId : null}
                topSlot={clubV2Chat && chatApplication ? <ChatApplicationCard app={chatApplication.app} expiryDays={chatApplication.expiryDays} /> : undefined}
                emptyState={clubV2Chat && chatApplication ? <ApplicantChatEmpty {...applicantChatEmpty()} /> : undefined}
                hideReceipts={clubV2Chat}
                onMessageSent={handleConversationMessageEvent}
                onConversationCreated={handleConversationCreated}
                onConversationRead={handleConversationRead}
                isImmersiveMobile={shouldHideGlobalHeader}
                onMarkUnread={selectedConversation.isPending ? undefined : () => void handleToggleUnread(selectedConversation.id, true)}
                onDeleteConversation={selectedConversation.isPending ? undefined : () => handleRequestActions({
                  id: selectedConversation.id,
                  name: selectedConversation.otherParticipant?.full_name || selectedConversation.otherParticipant?.username || t('messagesPage.memberFallback'),
                  unread: false,
                }, true)}
                onBlockMember={selectedConversation.otherParticipant?.id ? () => setBlockTarget({
                  id: selectedConversation.otherParticipant!.id,
                  name: selectedConversation.otherParticipant?.full_name || selectedConversation.otherParticipant?.username || t('messagesPage.thisMember'),
                }) : undefined}
              />
            ) : selectedConversationId ? (
              <ThreadSkeleton onBack={handleBackToList} backLabel={threadBackLabel} fullScreen={shouldHideGlobalHeader} />
            ) : (
              <div className="flex h-full flex-col items-center justify-center bg-surface-subtle p-6 text-center" data-testid="inbox-detail-empty">
                {/* The pane speaks about the segment in view: "Choose a conversation"
                    under Activity or Requests read as a mistake (production check 2026-11-24). */}
                <div className="mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-surface-muted">
                  {segment === 'activity' ? <Bell className="h-8 w-8 text-ink-3" /> : segment === 'requests' ? <UserPlus className="h-8 w-8 text-ink-3" /> : <MessageCircle className="h-8 w-8 text-ink-3" />}
                </div>
                <h3 className="mb-1 text-[17px] font-semibold text-ink-1">
                  {segment === 'activity' ? t('messagesPage.paneActivityTitle') : segment === 'requests' ? t('messagesPage.paneRequestsTitle') : t('messagesPage.selectTitle')}
                </h3>
                <p className="text-secondary text-ink-2">
                  {segment === 'activity' ? t('messagesPage.paneActivityBody') : segment === 'requests' ? t('messagesPage.paneRequestsBody') : t('messagesPage.selectBody')}
                </p>
              </div>
            )}
          </div>
        </div>
      </main>

      <ConversationActionsSheet
        target={actionTarget?.target ?? null}
        confirmDeleteOnly={actionTarget?.deleteOnly ?? false}
        onClose={() => setActionTarget(null)}
        onToggleUnread={handleToggleUnread}
        onDelete={handleDeleteConversation}
        onBlock={(target) => { if (target.otherId) setBlockTarget({ id: target.otherId, name: target.name }) }}
      />
      <BlockMemberSheet target={blockTarget} onClose={() => setBlockTarget(null)} onBlocked={handleBlocked} />

      {/* New Message Modal */}
      <NewMessageModal
        isOpen={isNewMessageModalOpen}
        onClose={() => setIsNewMessageModalOpen(false)}
      />
    </div>
  )
}
