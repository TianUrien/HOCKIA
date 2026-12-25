import { useCallback, useEffect, useMemo, useRef, useState, useId, type ReactNode } from 'react'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useChat } from '@/hooks/useChat'
import { isNativeIOSKeyboard, watchNativeKeyboard } from '@/hooks/useKeyboardInset'
import { useSafeArea } from '@/hooks/useSafeArea'
import { useChatScrollController } from '@/hooks/useChatScrollController'
import { ThreadBubblesSkeleton } from '@/components/ScreenSkeletons'
import { buildPublicProfilePath, ANCHOR_HIGHLIGHT_MS, findOfferAnchor, offerRingTarget } from './utils'
import { ChatHeader } from './components/ChatHeader'
import { MessageList } from './components/MessageList'
import { NewMessagesToast } from './components/NewMessagesToast'
import { Composer } from './components/Composer'
import { EmptyState } from './components/EmptyState'
import { RemovedAccountNotice } from './components/RemovedAccountNotice'
import type { Conversation, ChatMessageEvent } from '@/types/chat'
import { invalidateConversationCaches, setConversationMarkedUnread } from '@/lib/conversationActions'
import { useInboxT } from '@/i18n/ns/inbox'

const NEW_MESSAGE_DISTANCE_THRESHOLD = 120
const MAX_PENDING_BADGE = 9

interface ChatWindowV2Props {
  conversation: Conversation
  currentUserId: string
  onBack: () => void
  onMessageSent?: (event: ChatMessageEvent) => void
  onConversationCreated: (conversation: Conversation) => void
  onConversationRead?: (conversationId: string) => void
  isImmersiveMobile?: boolean
  /** Phone back-label beside the chevron ("Inbox", or where the chat was opened from). */
  backLabel?: string
  /** Pinned above the messages (club v2: the application card, DEV NOTE 355:919). */
  topSlot?: ReactNode
  /** Replaces the default empty state for a new conversation (DEV NOTE 355:923). */
  emptyState?: ReactNode
  /** Club v2: no read receipts. */
  hideReceipts?: boolean
  /** D4 "See the offer": open scrolled to an offer card, briefly ringed. */
  anchor?: 'offer'
  /**
   * The application whose offer to anchor (the newest card for THAT role —
   * edits post a new card). Without it: the newest offer card in the thread.
   */
  anchorApplicationId?: string | null
  /** Header "…" → Mark as unread (founder 2026-11-10). */
  onMarkUnread?: () => void
  /** Header "…" → Delete conversation (asks first). */
  onDeleteConversation?: () => void
  /** Header "…" → Block the other person (asks first). */
  onBlockMember?: () => void
}

const ANCHOR_HIGHLIGHT = ['ring-2', 'ring-hockia-primary', 'ring-offset-2', 'rounded-[20px]', 'transition-shadow', 'duration-700']

export default function ChatWindowV2({
  conversation,
  currentUserId,
  onBack,
  onMessageSent,
  onConversationCreated,
  onConversationRead,
  isImmersiveMobile = false,
  backLabel,
  topSlot,
  emptyState,
  hideReceipts = false,
  anchor,
  anchorApplicationId = null,
  onMarkUnread,
  onDeleteConversation,
  onBlockMember,
}: ChatWindowV2Props) {
  const t = useInboxT()
  const {
    messages,
    loading,
    sending,
    newMessage,
    setNewMessage,
    hasMoreMessages,
    isLoadingMore,
    sendMessage,
    loadOlderMessages,
    retryMessage,
    deleteFailedMessage,
    editMessage,
    deleteMessage,
    hideMessageForMe,
    queueReadReceipt,
    markConversationAsRead,
    instantMessageIds
  } = useChat({
    conversation,
    currentUserId,
    onMessageSent,
    onConversationCreated,
    onConversationRead
  })

  useSafeArea()
  const isMobile = useMediaQuery('(max-width: 767px)')
  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const anchorRef = useRef<number | null>(null)
  const initialScrollDoneRef = useRef(false)
  const textareaId = useId()

  const [pendingNewMessagesCount, setPendingNewMessagesCount] = useState(0)
  const [distanceFromBottom, setDistanceFromBottom] = useState(0)
  const lastMessageIdRef = useRef<string | null>(null)
  // The conversation the offer anchor was already honoured for (once per open).
  const anchorDoneRef = useRef<string | null>(null)
  // The ring's removal timer lives outside the anchor effect so a thread
  // update (new message, read receipt) can't cancel it: fixed 2 s, always.
  const anchorRingRef = useRef<{ node: HTMLElement; timer: number } | null>(null)
  useEffect(() => () => {
    if (anchorRingRef.current) window.clearTimeout(anchorRingRef.current.timer)
  }, [])

  const handleBeforeLoadOlder = useCallback(() => {
    const container = scrollContainerRef.current
    if (!container) return
    anchorRef.current = container.scrollHeight
  }, [])

  const handleReachBottom = useCallback(() => {
    setPendingNewMessagesCount(0)
    markConversationAsRead()
  }, [markConversationAsRead])

  const handleScrollMetrics = useCallback((metrics: { distanceFromBottom: number }) => {
    setDistanceFromBottom(metrics.distanceFromBottom)
  }, [])

  const { scrollToBottom, getDistanceFromBottom } = useChatScrollController({
    hasMore: hasMoreMessages,
    isLoadingMore,
    loadOlderMessages,
    onReachBottom: handleReachBottom,
    onBeforeLoadOlder: handleBeforeLoadOlder,
    scrollContainerRef,
    onScrollMetricsChange: handleScrollMetrics,
    // The container only exists once the skeleton is gone.
    ready: !loading
  })

  const scrollToBottomSmooth = useCallback(() => {
    scrollToBottom('smooth')
  }, [scrollToBottom])

  useEffect(() => {
    if (loading) {
      initialScrollDoneRef.current = false
      return
    }
    if (!initialScrollDoneRef.current && messages.length > 0) {
      scrollToBottom('auto')
      initialScrollDoneRef.current = true
    }
  }, [loading, messages.length, scrollToBottom])

  useEffect(() => {
    // Only adjust scroll position when loading older messages (when anchor is set)
    if (anchorRef.current === null) return
    const container = scrollContainerRef.current
    if (!container) return
    
    const previousHeight = anchorRef.current
    const heightDiff = container.scrollHeight - previousHeight
    
    // Clear anchor before adjusting to prevent re-triggering
    anchorRef.current = null
    
    // Use RAF to batch the scroll adjustment and prevent loops
    requestAnimationFrame(() => {
      if (container) {
        container.scrollTop = Math.max(0, container.scrollTop + heightDiff)
      }
    })
  }, [messages.length])

  useEffect(() => {
    setPendingNewMessagesCount(0)
    setDistanceFromBottom(0)
    initialScrollDoneRef.current = false
    lastMessageIdRef.current = null
  }, [conversation.id])

  // Stay pinned to the newest message when the thread grows in place. Cards
  // that load after the first paint (D3 invite cards: a 260px placeholder,
  // then the real card) pushed the bottom away without a scroll, so the
  // thread opened short of the latest message and the next send had to
  // travel the whole gap. Only follows when the content GREW and the reader
  // was at the bottom (last measured distance), never while older messages
  // are being prepended. A ResizeObserver fires once on observe() and on
  // every shrink too; acting on those scrolled the reader back down after
  // every wheel tick in a short thread (the "can't scroll up" bug, 2026-10-14).
  // Fault 81: the field locks while a chat is not ready, so nothing is typed
  // into a chat that is not there yet. Once it took text for this person
  // (a new chat is ready at once), it stays open while the same person's real
  // chat loads: locking it then took the focus away, and the Enter that should
  // have sent the message went nowhere.
  const composerPersonId = conversation.otherParticipant?.id ?? null
  const [composerOpenFor, setComposerOpenFor] = useState<string | null>(null)
  if (!loading && composerPersonId && composerOpenFor !== composerPersonId) setComposerOpenFor(composerPersonId)
  const composerLocked = loading && (composerPersonId === null || composerOpenFor !== composerPersonId)

  const threadMounted = !loading && messages.length > 0
  // The grey bubbles only after 300 ms of loading (iPhone review 2026-12-22).
  const [slowLoad, setSlowLoad] = useState(false)
  useEffect(() => {
    if (!loading) { setSlowLoad(false); return }
    const timer = window.setTimeout(() => setSlowLoad(true), 300)
    return () => window.clearTimeout(timer)
  }, [loading])
  useEffect(() => {
    if (!threadMounted) return
    const content = scrollContainerRef.current?.firstElementChild
    if (!content || typeof ResizeObserver === 'undefined') return
    let lastHeight = content.getBoundingClientRect().height
    const observer = new ResizeObserver(entries => {
      const height = entries[0]?.contentRect.height ?? content.getBoundingClientRect().height
      const grew = height > lastHeight
      lastHeight = height
      if (!grew) return
      if (!initialScrollDoneRef.current || anchorRef.current !== null) return
      if (getDistanceFromBottom() <= 120) scrollToBottom('auto')
    })
    observer.observe(content)
    return () => observer.disconnect()
  }, [conversation.id, threadMounted, getDistanceFromBottom, scrollToBottom])

  // "See the offer" (D4): after the thread's first paint, bring the offer
  // card into view instead of leaving it off screen above the bottom, and
  // ring it for a moment. The card is the newest one for the application
  // the tap came from (QA 2 Oct: "See the offer" on a role used to land on
  // the newest offer of ANY role in the thread); with no application given,
  // the newest offer card. Once per conversation; a thread without a
  // matching card just opens as usual.
  useEffect(() => {
    if (anchor !== 'offer' || !threadMounted || anchorDoneRef.current === conversation.id) return
    const target = findOfferAnchor(messages, anchorApplicationId)
    if (!target) return
    let tries = 0
    let timer = 0
    const run = () => {
      const row = scrollContainerRef.current?.querySelector<HTMLElement>(`[data-message-id="${target.id}"]`)
      if (!row) {
        if (tries++ < 10) timer = window.setTimeout(run, 50)
        return
      }
      // The row also holds the day/time separator above the card; the ring
      // (and the scroll) wrap the card alone (QA round 7 re-check).
      const node = offerRingTarget(row)
      anchorDoneRef.current = conversation.id
      if (typeof node.scrollIntoView === 'function') node.scrollIntoView({ block: 'center' })
      if (anchorRingRef.current) {
        window.clearTimeout(anchorRingRef.current.timer)
        anchorRingRef.current.node.classList.remove(...ANCHOR_HIGHLIGHT)
      }
      node.classList.add(...ANCHOR_HIGHLIGHT)
      node.setAttribute('data-anchored', 'true')
      anchorRingRef.current = {
        node,
        timer: window.setTimeout(() => {
          node.classList.remove(...ANCHOR_HIGHLIGHT)
          anchorRingRef.current = null
        }, ANCHOR_HIGHLIGHT_MS),
      }
    }
    // After the initial scroll-to-bottom (same render) and the card's placeholder paint.
    timer = window.setTimeout(run, 80)
    return () => window.clearTimeout(timer)
  }, [anchor, anchorApplicationId, threadMounted, messages, conversation.id])

  // The keyboard (native resize on iOS/Android) and the composer growing
  // shrink the message list from below without a scroll event, so the
  // cached distance can't see it: the newest message slid under the
  // composer (simulator check 2026-11-10). Watch the list's own height and,
  // when it shrinks, keep the reader where they were relative to the bottom
  // — pinned to the newest message if they were at the bottom.
  useEffect(() => {
    const container = scrollContainerRef.current
    if (!threadMounted || !container || typeof ResizeObserver === 'undefined') return
    let lastHeight = container.clientHeight
    const observer = new ResizeObserver(() => {
      const height = container.clientHeight
      if (height === lastHeight) return
      const previousHeight = lastHeight
      lastHeight = height
      const distanceBefore = container.scrollHeight - container.scrollTop - previousHeight
      if (height < previousHeight) {
        if (distanceBefore <= NEW_MESSAGE_DISTANCE_THRESHOLD) container.scrollTop = container.scrollHeight
        else container.scrollTop += previousHeight - height
      }
    })
    observer.observe(container)
    return () => observer.disconnect()
  }, [conversation.id, threadMounted])

  // Opening a conversation clears the member's own "Mark as unread" reminder.
  // The list is told once the server has cleared it: the desktop list keeps
  // its own rows and can refetch between the click and this call, which
  // brought the unread dot back on the open conversation until a reload
  // (seen in production, 2026-11-10).
  const onConversationReadRef = useRef(onConversationRead)
  useEffect(() => { onConversationReadRef.current = onConversationRead }, [onConversationRead])
  useEffect(() => {
    if (conversation.isPending || !conversation.id || conversation.id.startsWith('pending-')) return
    const conversationId = conversation.id
    void setConversationMarkedUnread(conversationId, false)
      .then(() => {
        invalidateConversationCaches(currentUserId)
        onConversationReadRef.current?.(conversationId)
      })
      .catch(() => { /* the reminder just stays; opening again retries */ })
  }, [conversation.id, conversation.isPending, currentUserId])

  // Keep the newest messages visible across keyboard open/close. The
  // visual-viewport resize shrinks (or restores) the message list; if the
  // user was already near the bottom, follow the viewport down to the
  // latest message so the keyboard never ends up covering it.
  useEffect(() => {
    const handleViewportResize = () => {
      if (getDistanceFromBottom() <= 120) {
        scrollToBottom('auto')
      }
    }
    // iOS app: the keyboard doesn't resize the viewport; follow its height.
    if (isNativeIOSKeyboard()) return watchNativeKeyboard(handleViewportResize)
    const viewport = window.visualViewport
    if (!viewport) return
    viewport.addEventListener('resize', handleViewportResize)
    return () => viewport.removeEventListener('resize', handleViewportResize)
  }, [getDistanceFromBottom, scrollToBottom])

  useEffect(() => {
    if (!messages.length) return
    
    const latestMessage = messages[messages.length - 1]
    const latestMessageId = latestMessage.id
    
    // Only react to NEW messages, not updates to existing messages
    if (lastMessageIdRef.current === latestMessageId) {
      return
    }
    
    // Store the latest message ID
    const previousMessageId = lastMessageIdRef.current
    lastMessageIdRef.current = latestMessageId
    
    // Skip on initial load (no previous message)
    if (!previousMessageId) {
      return
    }
    
    const distanceFromBottom = getDistanceFromBottom()

    // Always scroll for own messages
    if (latestMessage.sender_id === currentUserId) {
      scrollToBottomSmooth()
      setPendingNewMessagesCount(0)
      return
    }

    // Only auto-scroll for incoming messages if user is near bottom (within 100px)
    if (distanceFromBottom <= 100) {
      scrollToBottomSmooth()
      setPendingNewMessagesCount(0)
      markConversationAsRead()
      return
    }

    // User is reading older messages - don't force scroll
    setPendingNewMessagesCount(count => count + 1)
  }, [messages.length, messages, currentUserId, getDistanceFromBottom, scrollToBottomSmooth, markConversationAsRead])

  const handleSendMessage = useCallback(async () => {
    if (!newMessage.trim()) {
      return
    }
    await sendMessage(newMessage)
  }, [newMessage, sendMessage])

  const handleComposerFocus = useCallback(() => {
    // Only scroll if already at/near bottom to avoid disruptive jumps
    if (getDistanceFromBottom() <= 50) {
      scrollToBottomSmooth()
    }
    setPendingNewMessagesCount(0)
    markConversationAsRead()
  }, [getDistanceFromBottom, markConversationAsRead, scrollToBottomSmooth])

  const profilePath = buildPublicProfilePath(conversation.otherParticipant)

  const unreadMetadata = useMemo(() => {
    let firstUnreadId: string | null = null
    let unreadCount = 0

    messages.forEach(message => {
      if (message.sender_id !== currentUserId && !message.read_at) {
        unreadCount += 1
        if (!firstUnreadId) {
          firstUnreadId = message.id
        }
      }
    })

    return { firstUnreadId, unreadCount }
  }, [messages, currentUserId])

  const shouldShowNewToast = pendingNewMessagesCount > 0 && distanceFromBottom > NEW_MESSAGE_DISTANCE_THRESHOLD
  const pendingLabel = pendingNewMessagesCount > MAX_PENDING_BADGE ? `${MAX_PENDING_BADGE}+` : `${pendingNewMessagesCount}`

  // Immersive mobile: pin the window to the *layout* viewport with
  // `position: fixed; inset: 0`. That frame is rock-stable on iOS even
  // while the keyboard animates. The visible area is then bracketed with
  // padding (kept current by useSafeArea via VisualViewport) so the
  // content box exactly overlays what the user can see:
  //   - padding-top    = max(notch inset, visual-viewport offset-top)
  //     → header clears the notch (PWA) or the Safari URL bar (browser),
  //       so it stays pinned at the top of the visible area
  //   - padding-bottom = --chat-keyboard-inset
  //     → composer rests directly above the keyboard
  // Header, message list and composer stay in normal flex flow; only the
  // padding changes, never the element's position. Desktop keeps the
  // in-parent flex layout.
  const isImmersive = isMobile && isImmersiveMobile

  const containerClasses = isImmersive
    ? 'fixed inset-0 z-50 flex flex-col bg-white overflow-hidden pt-[max(env(safe-area-inset-top),var(--chat-viewport-offset-top,0px))] pb-[var(--chat-keyboard-inset,0px)]'
    : 'flex flex-1 flex-col min-h-0 bg-white overflow-hidden'

  const scrollPaddingClasses = isImmersive ? 'px-4 py-3 md:px-6' : 'px-4 py-4 md:px-5'

  return (
    <div className={containerClasses}>
      <ChatHeader
        participant={conversation.otherParticipant ?? undefined}
        onBack={onBack}
        backLabel={backLabel}
        profilePath={profilePath}
        isMobile={isMobile}
        conversationId={conversation.id}
        onMarkUnread={onMarkUnread}
        onDeleteConversation={onDeleteConversation}
        onBlock={onBlockMember}
      />
      {/* Loading: the header above and the field below are already the real
          ones. The grey bubbles come only when it takes long enough to notice;
          a quick load goes from a plain ground straight to the messages. */}
      {loading ? (slowLoad ? <ThreadBubblesSkeleton /> : <div className="min-h-0 flex-1 bg-surface-subtle" data-testid="thread-loading-ground" />) : <>
      {topSlot}
      <RemovedAccountNotice
        participantId={conversation.otherParticipant?.id}
        conversationId={conversation.id}
        enabled={!conversation.isPending}
      />
      <div className="relative flex-1 min-h-0 overflow-hidden">
        <div
          ref={scrollContainerRef}
          data-testid="chat-message-list"
          className={`chat-scroll-container absolute inset-0 overflow-y-auto overscroll-contain bg-surface-subtle ${scrollPaddingClasses}`}
        >
          {messages.length === 0 ? (
            emptyState ?? <EmptyState />
          ) : (
            <MessageList
              messages={messages}
              currentUserId={currentUserId}
              scrollContainerRef={scrollContainerRef}
              queueReadReceipt={queueReadReceipt}
              retryMessage={retryMessage}
              deleteFailedMessage={deleteFailedMessage}
              editMessage={editMessage}
              deleteMessage={deleteMessage}
              hideMessage={hideMessageForMe}
              isLoadingMore={isLoadingMore}
              unreadMetadata={unreadMetadata}
              hideReceipts={hideReceipts}
              instantIds={instantMessageIds}
              otherParticipantName={conversation.otherParticipant?.full_name ?? null}
            />
          )}
          <NewMessagesToast
            visible={shouldShowNewToast}
            label={t('chat.newMessagesToast', { count: pendingNewMessagesCount, label: pendingLabel })}
            onClick={() => {
              setPendingNewMessagesCount(0)
              scrollToBottomSmooth()
            }}
          />
        </div>
      </div>
      </>}
      <Composer
        value={newMessage}
        sending={sending}
        locked={composerLocked}
        disabled={!newMessage.trim() || sending || newMessage.length > 1000}
        onChange={setNewMessage}
        onSubmit={handleSendMessage}
        onFocus={handleComposerFocus}
        maxLength={1000}
        textareaId={textareaId}
      />
    </div>
  )
}
