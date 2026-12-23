import { Component, Fragment, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ErrorInfo, ReactNode } from 'react'
import { ArrowUp, Loader2 } from 'lucide-react'
import * as Sentry from '@sentry/react'
import { useHomeFeed } from '@/hooks/useHomeFeed'
import { useMemberAges } from '@/hooks/useMemberAges'
import { useOpportunitiesForYou } from '@/hooks/useOpportunitiesForYou'
import { useAuthStore } from '@/lib/auth'
import { useToastStore } from '@/lib/toast'
import { logger } from '@/lib/logger'
import { FeedAuthorContext, useFeedAuthorContext } from '@/hooks/useFeedAuthorContext'
import { HomeFeedItemCard } from '@/components/home/HomeFeedItemCard'
import { HOME_V1_MODULES, recordCardImpression, recordModuleImpression, recordPostImpression, scrollMilestonesCrossed, trackCardLinkClick, trackFeedScroll, useImpressionOnce } from '@/lib/homeInstrumentation'
import { UserPostCard } from '@/components/home/cards'
import type { Profile } from '@/components/community/PeopleListView'
import type { HomeFeedItem, SigningMetadata } from '@/types/homeFeed'
import { HomeV1Context, type CommentsRequest, type HomeV1ContextValue } from './homeV1Context'
import { fetchProfilesByIds } from './useHomePeople'
import { FeedBand } from './primitives'
import { SigningCard } from './cards/SigningCard'
import { VideoCard } from './cards/VideoCards'
import { PhotosCard } from './cards/PhotosCard'
import { ReferenceCard } from './cards/ReferenceCard'
import { OpportunityCard } from './cards/OpportunityCard'
import { DigestCard, OpenToPlayWeekCard } from './cards/DigestCard'
import { RolesRail } from './RolesRail'
import { EndOfFeed } from './EndOfFeed'
import { FeedOffer } from './FeedOffer'
import { CommentsSheet } from './CommentsSheet'
import { POST_FIELD_BAR, usePostFieldBar } from './postFieldBar'
import { useHomeT } from '@/i18n/ns/home'
import { usePreviewOnReturn } from '@/lib/previewReturn'
import { lazyWithRetry } from '@/lib/lazyWithRetry'

const MemberFullPreview = lazyWithRetry(() => import('@/components/community/photo/MemberFullPreview'))

/** One card crashing (e.g. auto-translate corrupting the DOM) hides only that card. */
class ItemBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error: Error, info: ErrorInfo) {
    Sentry.captureException(error, { extra: { componentStack: info.componentStack, context: 'HomeV1ItemBoundary' } })
  }
  render() { return this.state.failed ? null : this.props.children }
}

/** The rail goes after the 2nd feed item (spec 65:329). */
const RAIL_AFTER = 2
/** How long the first posts wait for the opportunities row, so both paint together. */
const RAIL_HOLD_MS = 300
/** One brand offer, at most, after the 4th post (founder 2026-11-24). */
const OFFER_AFTER = 4

/** Fires once when the card nears the viewport: card impression, post
 *  impression (surface home_v1) and the feed-depth milestones (gaps 1, 3, 4). */
function FeedCardSentinel({ index, onVisible, children }: { index: number; onVisible: (index: number) => void; children: ReactNode }) {
  const ref = useImpressionOnce(() => onVisible(index))
  return <div ref={ref} data-feed-card="">{children}</div>
}

/**
 * Where the opportunities row goes, so it never moves a post the member is
 * looking at (UX lead 2026-12-17). The first posts wait up to RAIL_HOLD_MS for
 * it and then paint with it in its slot. Later than that, it goes below
 * whatever is on screen at that moment, and stays there.
 */
function useRailPlacement(count: number, feedLoading: boolean) {
  const role = useAuthStore((s) => s.profile?.role ?? null)
  const talent = role === 'player' || role === 'coach'
  const { items, loading } = useOpportunitiesForYou(talent, role === 'coach' ? 'coach' : 'player')
  const pending = talent && loading
  // Posts already in the cache paint at once, with no wait.
  const [waited, setWaited] = useState(count > 0)
  const [late, setLate] = useState(false)
  const [lateIndex, setLateIndex] = useState<number | null>(null)

  const hasPosts = !feedLoading && count > 0
  const holding = hasPosts && pending && !waited && !late
  useEffect(() => {
    if (!holding) return
    const timer = window.setTimeout(() => setWaited(true), RAIL_HOLD_MS)
    return () => window.clearTimeout(timer)
  }, [holding])

  // Layout effects: decided before the browser paints.
  useLayoutEffect(() => {
    if (hasPosts && !holding && pending) setLate(true)
    else if (hasPosts && !pending) setWaited(true)
  }, [hasPosts, holding, pending])
  useLayoutEffect(() => {
    if (!late || pending || lateIndex !== null) return
    let last = RAIL_AFTER - 1
    document.querySelectorAll('[data-feed-card]').forEach((el, i) => {
      if (i > last && el.getBoundingClientRect().top < window.innerHeight) last = i
    })
    setLateIndex(last)
  }, [late, pending, lateIndex])

  const index = late ? lateIndex : RAIL_AFTER - 1
  return {
    holding,
    /** Index of the post the row follows; null while there is no row to show. */
    railAfter: talent && !pending && items.length > 0 ? index : null,
  }
}

/**
 * The Home feed (Figma New Hockia 2 Draft, section HS; founder 2026-11-24):
 * posts by members only, newest first (get_home_feed_v2 with p_posts_only),
 * one row of opportunities after the 2nd post, and an honest end that offers
 * to post. Owns the one comments sheet and the one Community deck.
 */
export function HomeV1Feed({ prependItemRef, header, afterFirst, onCompose }: {
  prependItemRef?: React.RefObject<((item: HomeFeedItem) => void) | null>
  /** Opens the composer: the end of the feed and the empty feed offer to post. */
  onCompose?: () => void
  /** What the member must act on — kept on screen when the feed fails (H12b). */
  header: ReactNode
  /** Goal, gear and people: after the first feed item, so a post is on the
   *  first screen (founder 2026-11-18). Right under the header when the feed
   *  has nothing to show. */
  afterFirst?: ReactNode
}) {
  const t = useHomeT()
  // Home is a feed of posts (founder 2026-11-24): member posts only.
  const feed = useHomeFeed({ v2: true, postsOnly: true })
  const { items, isLoading, isFetchingNextPage, error, refetch, hasMore, loadMore, updateItemLike, removeItem, prependItem, patchItem, newCount, showNewItems } = feed
  const addToast = useToastStore((s) => s.addToast)
  const sentinelRef = useRef<HTMLDivElement>(null)
  const topRef = useRef<HTMLDivElement>(null)
  const [comments, setComments] = useState<CommentsRequest | null>(null)
  const [deck, setDeck] = useState<{ members: Profile[]; start: number; label: string } | null>(null)
  const ages = useMemberAges(useMemo(() => deck?.members.map((m) => m.id) ?? [], [deck]))

  // Impressions read the latest list through refs so the per-card callback stays stable.
  const itemsRef = useRef(items)
  itemsRef.current = items
  const hasMoreRef = useRef(hasMore)
  hasMoreRef.current = hasMore
  const milestonesFired = useRef(new Set<number>())
  const onCardVisible = useCallback((index: number) => {
    const list = itemsRef.current
    const item = list[index]
    if (!item) return
    recordCardImpression(item.feed_item_id, index, item.item_type)
    if (index === 0) recordModuleImpression(HOME_V1_MODULES.feed.id, HOME_V1_MODULES.feed.position)
    const postId = (item as { post_id?: string }).post_id
    if (item.item_type === 'user_post' && postId) recordPostImpression(postId, 'home_v1')
    for (const m of scrollMilestonesCrossed(index, list.length, milestonesFired.current)) {
      milestonesFired.current.add(m)
      trackFeedScroll(m, index, list.length, hasMoreRef.current)
    }
  }, [])

  const authorIds = useMemo(() => {
    const ids: string[] = []
    for (const i of items) {
      const r = i as unknown as Record<string, unknown>
      const id = (r.author_id ?? r.uploader_id ?? r.profile_id ?? r.club_id) as string | undefined
      if (id) ids.push(id)
    }
    return ids
  }, [items])
  const lookupAuthor = useFeedAuthorContext(authorIds)

  useEffect(() => {
    if (prependItemRef) prependItemRef.current = prependItem
  }, [prependItem, prependItemRef])

  const { holding, railAfter } = useRailPlacement(items.length, isLoading && items.length === 0)
  const firstLoad = (isLoading && items.length === 0) || holding
  // Too few posts for its slot, or every post is on screen: after the end of the feed.
  const railAtEnd = railAfter !== null && !hasMore && (items.length < RAIL_AFTER || (railAfter >= RAIL_AFTER && railAfter >= items.length - 1))

  useEffect(() => {
    const el = sentinelRef.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting && hasMore && !isFetchingNextPage) void loadMore()
    }, { rootMargin: '600px' })
    io.observe(el)
    return () => io.disconnect()
  }, [firstLoad, hasMore, isFetchingNextPage, loadMore])

  const openDeckByIds = useCallback((ids: string[], start: number, label: string) => {
    fetchProfilesByIds(ids)
      .then((members) => {
        if (members.length === 0) return
        const startId = ids[start]
        setDeck({ members, start: Math.max(0, members.findIndex((m) => m.id === startId)), label })
      })
      .catch((err) => {
        logger.error('[HomeV1Feed] deck profiles failed', err)
        addToast(t('feedV1.deckFailed'), 'error')
      })
  }, [addToast, t])

  usePreviewOnReturn(({ ids, memberId, label }) => { openDeckByIds(ids, Math.max(0, ids.indexOf(memberId)), label); return true })

  const ctx = useMemo<HomeV1ContextValue>(() => ({
    patchItem,
    removeItem,
    openComments: setComments,
    openDeck: (members, start, label) => setDeck({ members, start, label }),
    openDeckByIds,
  }), [patchItem, removeItem, openDeckByIds])


  return (
    <HomeV1Context.Provider value={ctx}>
      <FeedAuthorContext.Provider value={lookupAuthor}>
        {header}
        <div ref={topRef} />

        {newCount > 0 && (
          <NewPostsSpot>
            <button
              type="button"
              onClick={() => { void showNewItems().then(() => topRef.current?.scrollIntoView({ behavior: 'smooth' })) }}
              className="inline-flex h-9 animate-slideDown items-center gap-1.5 rounded-full bg-hockia-primary px-4 text-secondary font-semibold text-white shadow-lg"
            >
              <ArrowUp className="h-4 w-4" /> {newCount > 99 ? t('feedV1.newPostsOverflow') : t('feedV1.newPosts', { count: newCount })}
            </button>
          </NewPostsSpot>
        )}

        {firstLoad && <PostsSkeleton />}

        {/* No feed item to sit under (empty or failed feed): straight after the header. */}
        {!firstLoad && items.length === 0 && afterFirst}

        {error && items.length === 0 && (
          // H12b: the header + Next step + people stay; the feed says so inline.
          <div className="flex flex-col items-center gap-1 px-8 py-12 text-center" role="alert" data-testid="home-feed-error">
            <h2 className="text-body font-semibold text-ink-1">{t('feedV1.errorTitle')}</h2>
            <p className="text-secondary text-ink-2">{t('feedV1.errorBody')}</p>
            <button type="button" onClick={() => void refetch()} className="mt-4 flex h-11 items-center rounded-full border border-line bg-white px-5 text-[15px] font-semibold text-ink-1 shadow-[0_1px_2px_rgba(15,15,20,0.06)]">
              {t('feedV1.retry')}
            </button>
          </div>
        )}

        {!firstLoad && items.map((item, idx) => (
          <Fragment key={item.feed_item_id}>
            {idx > 0 && <FeedBand />}
            <ItemBoundary>
              <FeedCardSentinel index={idx} onVisible={onCardVisible}>
                {/* Any in-app link inside the card counts as a Home click (cards
                    with their own buttons report themselves). */}
                <div onClickCapture={(e) => trackCardLinkClick(item.feed_item_id, item.item_type, (e.target as HTMLElement).closest?.('a[href]')?.getAttribute('href'))}>
                  <FeedItem item={item} onLikeUpdate={updateItemLike} onDelete={removeItem} />
                </div>
              </FeedCardSentinel>
            </ItemBoundary>
            {idx === 0 && afterFirst && (
              // The band is the top border, so nothing shows when every block is hidden.
              <div className="border-t-8 border-surface-subtle pt-2 empty:hidden" data-testid="home-after-first">{afterFirst}</div>
            )}
            {idx === railAfter && !railAtEnd && (
              <ItemBoundary>
                <RailSlot />
              </ItemBoundary>
            )}
            {idx === OFFER_AFTER - 1 && (
              <ItemBoundary>
                <FeedOffer />
              </ItemBoundary>
            )}
          </Fragment>
        ))}

        {!firstLoad && hasMore && <div ref={sentinelRef} />}
        {!firstLoad && isFetchingNextPage && (
          <div className="flex justify-center py-6"><Loader2 className="h-6 w-6 animate-spin text-hockia-primary" aria-label={t('feedV1.loadingMore')} /></div>
        )}

        {!firstLoad && !hasMore && !error && (
          <>
            {items.length > 0 && <FeedBand />}
            <EndOfFeed empty={items.length === 0} onCompose={onCompose} />
            {/* With fewer posts than the rail's slot, the one row of opportunities still shows. */}
            {railAtEnd && (
              <ItemBoundary>
                <RailSlot />
              </ItemBoundary>
            )}
          </>
        )}

        {comments && (
          <CommentsSheet
            request={comments}
            onClose={() => setComments(null)}
            onCount={(count) => patchItem(comments.feedItemId, { comment_count: count })}
            onEnabled={(enabled) => patchItem(comments.feedItemId, { comments_enabled: enabled })}
          />
        )}

        {deck && deck.members[deck.start] && (
          <Suspense fallback={null}>
            <MemberFullPreview
              member={deck.members[deck.start]}
              age={ages.get(deck.members[deck.start].id) ?? null}
              deck={{ members: deck.members, startIndex: deck.start, contextLabel: deck.label, ageOf: (id) => ages.get(id) ?? null }}
              onClose={() => setDeck(null)}
            />
          </Suspense>
        )}
      </FeedAuthorContext.Provider>
    </HomeV1Context.Provider>
  )
}

/** Where "New posts" floats: under the header, and under the post field while that is showing (phones). */
function NewPostsSpot({ children }: { children: ReactNode }) {
  const postField = usePostFieldBar((s) => s.showing)
  return (
    <div
      className="sticky top-[calc(var(--app-header-height,56px)+8px)] z-20 flex justify-center transition-transform duration-[250ms] ease-[cubic-bezier(.2,0,0,1)] lg:!transform-none"
      style={postField ? { transform: `translate3d(0, ${POST_FIELD_BAR}px, 0)` } : undefined}
    >
      {children}
    </div>
  )
}

/** The rail slot: a band, then "Opportunities for you". */
function RailSlot() {
  return (
    <>
      <FeedBand />
      <RolesRail module={HOME_V1_MODULES.rolesRail} />
    </>
  )
}

function FeedItem({ item, onLikeUpdate, onDelete }: {
  item: HomeFeedItem
  onLikeUpdate: (postId: string, liked: boolean, likeCount: number) => void
  onDelete: (feedItemId: string) => void
}) {
  switch (item.item_type) {
    case 'user_post': {
      const meta = item.metadata as SigningMetadata | null | undefined
      // A signing whose member removed their tag reads as a plain club post (H16);
      // old-app "transfer" posts render as normal posts (ruling 11 Oct).
      if (item.post_type === 'signing' && meta?.person_profile_id) return <SigningCard item={item} />
      return <UserPostCard item={{ ...item, post_type: item.post_type === 'question' ? 'question' : 'text', metadata: null }} onLikeUpdate={onLikeUpdate} onDelete={onDelete} />
    }
    case 'video_added':
      return <VideoCard item={item} />
    case 'media_added':
      return <PhotosCard item={item} />
    case 'reference_received':
      return <ReferenceCard item={item} />
    case 'opportunity_posted':
      return <OpportunityCard item={item} />
    case 'members_digest':
      return <DigestCard item={item} />
    case 'open_to_play_week':
      return <OpenToPlayWeekCard item={item} />
    default:
      return <HomeFeedItemCard item={item} onLikeUpdate={onLikeUpdate} onDelete={onDelete} />
  }
}

/** H4: the first posts while the feed loads, in the shape of a text post
 *  (most posts are text; a tall media block read as a broken photo). Every
 *  shape sits where UserPostCard puts the real one, so nothing shifts. */
const SKELETON_LINES = [['w-[74%]'], ['w-full', 'w-[62%]'], ['w-[88%]']]
function PostsSkeleton() {
  return (
    <div aria-hidden="true" data-testid="home-feed-skeleton">
      {SKELETON_LINES.map((lines, i) => (
        <Fragment key={i}>
          {i > 0 && <FeedBand />}
          <div className="animate-pulse pb-[19px] pt-4">
            <div className="flex items-center gap-2.5 px-5 pb-3">
              <div className="h-10 w-10 rounded-full bg-surface-muted" />
              <div className="flex flex-col gap-2">
                <div className="h-3 w-[120px] rounded-full bg-surface-muted" />
                <div className="h-2.5 w-[80px] rounded-full bg-surface-muted" />
              </div>
            </div>
            <div className="flex flex-col px-5">
              {lines.map((width) => <div key={width} className={`my-[5px] h-3 rounded-full bg-surface-muted ${width}`} />)}
            </div>
            <div className="flex gap-7 px-5 pt-[23px]">
              {[0, 1, 2].map((n) => <div key={n} className="h-[22px] w-[22px] rounded-full bg-surface-muted" />)}
            </div>
          </div>
        </Fragment>
      ))}
    </div>
  )
}
