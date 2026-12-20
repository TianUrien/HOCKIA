import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation, useParams, useNavigate } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { logger } from '@/lib/logger'
import { useAuthStore } from '@/lib/auth'
import { Header } from '@/components'
import { UserPostCard } from '@/components/home/cards/UserPostCard'
import { DetailNavBar } from '@/components/ui/DetailNavBar'
import { MoreMenu } from '@/components/safety/MoreMenu'
import { useReportAction } from '@/components/safety/useReportAction'
import { canReport } from '@/lib/report'
import { forgetOpenedPost, openedPost } from '@/lib/openedPost'
import { onPostChange, type PostChange } from '@/lib/postChanges'
import { openedInApp } from '@/components/world/worldNav'
import type { UserPostFeedItem, PostMediaItem, PostType, TransferMetadata, SigningMetadata } from '@/types/homeFeed'
import type { Profile } from '@/lib/supabase'
import { useCommunityT, tCommunity } from '@/i18n/ns/community'

/**
 * PostPage — single-post detail view at /post/:postId.
 *
 * Reachable from chat shared-post cards (SharedPostCard) and from the
 * "Copy link" affordance in SharePostSheet. Before this page existed,
 * those navigates dead-ended on a 404.
 *
 * Reuses UserPostCard wholesale — fetches the user_posts row + author +
 * has_liked, manufactures a UserPostFeedItem shape, and renders the
 * exact same card the home feed uses. Visitors get a fully functional
 * post with author header, media, like/comment/share actions, and the
 * comment thread.
 *
 * Public-readable: anon SELECT is allowed on user_posts (deleted_at IS NULL),
 * so unauthenticated link recipients can view. Like/comment actions still
 * require auth (enforced upstream by RLS on post_likes / post_comments).
 */

type PostRow = {
  id: string
  author_id: string
  content: string
  images: PostMediaItem[] | null
  like_count: number
  comment_count: number
  created_at: string
  // Some posts have these via the rich-media migration; tolerate absence.
  post_type?: PostType | null
  metadata?: TransferMetadata | SigningMetadata | null
}

type AuthorRow = Pick<Profile, 'id' | 'full_name' | 'avatar_url' | 'role'>

export default function PostPage() {
  const { postId } = useParams<{ postId: string }>()
  // Another post is another page: nothing of the one before stays on screen.
  return <PostDetail key={postId} postId={postId} />
}

function PostDetail({ postId }: { postId: string | undefined }) {
  const navigate = useNavigate()
  // "Home" only when Back goes there: opened from Home, or by a link with nothing behind.
  const from = (useLocation().state as { openedFrom?: unknown } | null)?.openedFrom
  const [homeBehind] = useState(() => from === '/home' || !openedInApp())
  const t = useCommunityT()
  const { user } = useAuthStore()

  // Tapped on a card: that post is drawn at once, and the latest replaces it.
  const [item, setItem] = useState<UserPostFeedItem | null>(() => openedPost(postId))
  const [loading, setLoading] = useState(true)
  // A like given before the latest arrived counts more than what was read.
  const liked = useRef(false)
  // So does an edit saved before it arrived.
  const edited = useRef<PostChange>(null)
  // Distinguish "post genuinely doesn't exist / was deleted" (no item)
  // from "we couldn't reach the database" (loadError). Lumping them
  // together meant a transient network failure looked identical to a
  // 404, denying the user any retry signal.
  const [loadError, setLoadError] = useState(false)

  useEffect(() => { forgetOpenedPost() }, [])

  // Saved: the page has the new text and photos at once (a deletion leaves the page, below).
  useEffect(() => onPostChange((id, change) => {
    if (id !== postId || !change) return
    edited.current = change
    setItem((prev) => (prev ? { ...prev, ...change } : prev))
  }), [postId])

  useEffect(() => {
    if (!postId) {
      setLoading(false)
      return
    }

    let cancelled = false

    const load = async () => {
      try {
        const { data: postData, error: postErr } = await supabase
          .from('user_posts')
          .select('id, author_id, content, images, like_count, comment_count, created_at, post_type, metadata')
          .eq('id', postId)
          .is('deleted_at', null)
          .maybeSingle()
          .returns<PostRow | null>()

        if (cancelled) return
        if (postErr) throw postErr
        if (!postData) {
          setItem(null)
          return
        }

        const { data: author, error: authorErr } = await supabase
          .from('profiles')
          .select('id, full_name, avatar_url, role')
          .eq('id', postData.author_id)
          .maybeSingle()
          .returns<AuthorRow | null>()
        if (cancelled) return
        if (authorErr) throw authorErr
        if (!author || !author.role || author.role === 'member') {
          // Author missing or in a role we don't render in the feed UI.
          setItem(null)
          return
        }

        let hasLiked = false
        if (user?.id) {
          const { data: likeRow } = await supabase
            .from('post_likes')
            .select('post_id')
            .eq('post_id', postData.id)
            .eq('user_id', user.id)
            .maybeSingle()
          if (cancelled) return
          hasLiked = Boolean(likeRow)
        }

        const latest: UserPostFeedItem = {
          feed_item_id: postData.id,
          item_type: 'user_post',
          created_at: postData.created_at,
          post_id: postData.id,
          author_id: author.id,
          author_name: author.full_name,
          author_avatar: author.avatar_url,
          author_role: author.role as UserPostFeedItem['author_role'],
          content: postData.content,
          images: postData.images,
          like_count: postData.like_count,
          comment_count: postData.comment_count,
          has_liked: hasLiked,
          post_type: postData.post_type ?? undefined,
          metadata: postData.metadata ?? null,
        }
        const feedItem = { ...latest, ...edited.current }
        setItem((prev) => (prev && liked.current ? { ...feedItem, has_liked: prev.has_liked, like_count: prev.like_count } : feedItem))
        document.title = tCommunity('post.documentTitle', { name: author.full_name ?? tCommunity('post.fallbackAuthor') })
      } catch (err) {
        logger.error('[PostPage] failed to load post', err)
        if (!cancelled) setLoadError(true)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void load()
    return () => { cancelled = true }
  }, [postId, user?.id])

  // The nav bar's "…" (Figma Post detail): Report for someone else's post.
  // The author edits / deletes from the card's own menu.
  const report = useReportAction({ targetId: item?.author_id, subject: 'post', contentId: item?.post_id })

  // Deleted: back to the screen that opened it, at its place (UX lead
  // 2026-12-20). Home only when there is nothing behind.
  const handleDelete = () => { if (openedInApp()) navigate(-1); else navigate('/home', { replace: true }) }

  // Keep the like button live on the standalone post page. UserPostCard fires
  // onLikeUpdate optimistically (then reconciles with the server / rolls back on
  // error), so mirror it into our local item — without this, liking here changed
  // nothing visible (this page has its own state, not the feed cache).
  const handleLikeUpdate = (postId: string, nowLiked: boolean, likeCount: number) => {
    liked.current = true
    setItem((prev) =>
      prev && prev.post_id === postId ? { ...prev, has_liked: nowLiked, like_count: likeCount } : prev,
    )
  }

  let body: ReactNode
  if (item) {
    body = (
      <div className="mx-auto w-full max-w-2xl lg:px-4 lg:py-6">
        <UserPostCard item={item} onLikeUpdate={handleLikeUpdate} onDelete={handleDelete} detail />
      </div>
    )
  } else if (loading) {
    body = (
      <div className="flex flex-1 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-gray-400" aria-label={t('post.loading')} />
      </div>
    )
  } else if (loadError) {
    body = (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
        <p className="text-lg font-semibold text-gray-900">{t('post.loadErrorTitle')}</p>
        <p className="max-w-md text-sm text-gray-500">{t('post.loadErrorBody')}</p>
        <div className="flex gap-3">
          <button type="button" onClick={() => window.location.reload()} className="rounded-lg bg-hockia-primary px-4 py-2 text-sm font-medium text-white hover:bg-[#6B20D4]">
            {t('post.tryAgain')}
          </button>
          <button type="button" onClick={() => navigate('/home')} className="text-sm font-medium text-gray-600 hover:text-gray-900">
            {t('post.backHome')}
          </button>
        </div>
      </div>
    )
  } else {
    body = (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
        <p className="text-lg font-semibold text-gray-900">{t('post.notFoundTitle')}</p>
        <p className="max-w-md text-sm text-gray-500">{t('post.notFoundBody')}</p>
        <button type="button" onClick={() => navigate('/home')} className="text-sm font-medium text-hockia-primary hover:text-[#6B20D4]">
          {t('post.goFeed')}
        </button>
      </div>
    )
  }

  // One bar in every state: it was the app header while the post loaded (UX lead 2026-12-19).
  return (
    <>
      <Header mobileHidden />
      <div className="flex flex-1 flex-col bg-white lg:bg-gray-50 lg:pt-[var(--app-header-offset)]">
        {/* Figma Post detail: chevron + "Home" on the left, more on the right */}
        <DetailNavBar
          pinned="white"
          parent={homeBehind ? t('post.parent') : undefined}
          fallbackPath="/home"
          trailing={item && canReport(user?.id, item.author_id) ? (
            <MoreMenu items={[report.item]} label={t('post.moreOptions')} triggerClassName="flex h-11 w-11 items-center justify-center text-ink-1" iconClassName="h-6 w-6" testId="post-more-menu" />
          ) : undefined}
        />
        {body}
        {report.sheet}
      </div>
    </>
  )
}
