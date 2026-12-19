import { useCallback } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { logger } from '@/lib/logger'
import { reportSupabaseError } from '@/lib/sentryHelpers'
import { withTimeout } from '@/lib/retry'
import { trackDbEvent } from '@/lib/trackDbEvent'
import { currentSurface } from '@/lib/homeInstrumentation'
import type { PostComment } from '@/types/homeFeed'
import { tCommunity } from '@/i18n/ns/community'
import { dropScreenStills } from '@/lib/edgeBack'

interface LikeResult {
  success: boolean
  liked?: boolean
  like_count?: number
  error?: string
}

interface CommentsResult {
  comments: PostComment[]
  total: number
}

interface CommentCreateResult {
  success: boolean
  comment_id?: string
  error?: string
}

interface SimpleResult {
  success: boolean
  error?: string
}

export function usePostInteractions() {
  const queryClient = useQueryClient()

  // Home (`['home-feed', filterKey]`) and Dashboard (`['profile-posts',
  // profileId]`) render user_posts from independent caches. COMMENT mutations
  // refetch both: the card's optimistic `localCommentCount` is local-only and is
  // lost on remount, so the feed cache's `comment_count` must actually change.
  const invalidatePostQueries = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['home-feed'] })
    queryClient.invalidateQueries({ queryKey: ['profile-posts'] })
  }, [queryClient])

  // LIKES are already reconciled into the active cache optimistically by the card's
  // `onLikeUpdate` (updateItemLike → setQueryData: optimistic + server-correct +
  // rollback), so the visible state is correct WITHOUT a refetch. Only mark the
  // caches STALE (`refetchType: 'none'`) so the *other* (inactive) surface refreshes
  // when next opened — never force an immediate refetch. The previous
  // invalidateQueries() re-pulled EVERY loaded feed page on every single like, which
  // was the single biggest needless refetch on Home.
  const markPostQueriesStale = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['home-feed'], refetchType: 'none' })
    queryClient.invalidateQueries({ queryKey: ['profile-posts'], refetchType: 'none' })
  }, [queryClient])

  const toggleLike = useCallback(async (postId: string): Promise<LikeResult> => {
    try {
      const { data, error } = await withTimeout(
         
        async () => await supabase.rpc('toggle_post_like', {
          p_post_id: postId,
        }),
        10_000
      )

      if (error) throw error

      const result = data as unknown as LikeResult
      if (result.success) {
        trackDbEvent('post_like', 'post', postId, { liked: result.liked, surface: currentSurface() })
        dropScreenStills()
        markPostQueriesStale()
      }
      return result
    } catch (err) {
      logger.error('[usePostInteractions] toggleLike error:', err)
      reportSupabaseError('usePostInteractions.toggleLike', err, {}, {
        feature: 'post_interactions', op: 'toggle_like',
      })
      return {
        success: false,
        error: err instanceof Error ? err.message : tCommunity('posts.errors.toggleLike'),
      }
    }
  }, [markPostQueriesStale])

  const fetchComments = useCallback(async (
    postId: string,
    limit = 20,
    offset = 0
  ): Promise<CommentsResult> => {
    try {
      const { data, error } = await withTimeout(
         
        async () => await supabase.rpc('get_post_comments', {
          p_post_id: postId,
          p_limit: limit,
          p_offset: offset,
        }),
        10_000
      )

      if (error) throw error

      const result = data as unknown as CommentsResult
      return {
        comments: Array.isArray(result.comments) ? result.comments : [],
        total: result.total ?? 0,
      }
    } catch (err) {
      logger.error('[usePostInteractions] fetchComments error:', err)
      return { comments: [], total: 0 }
    }
  }, [])

  const createComment = useCallback(async (
    postId: string,
    content: string
  ): Promise<CommentCreateResult> => {
    try {
      const { data, error } = await withTimeout(
         
        async () => await supabase.rpc('create_post_comment', {
          p_post_id: postId,
          p_content: content,
        }),
        15_000
      )

      if (error) throw error

      const result = data as unknown as CommentCreateResult
      if (result.success) {
        trackDbEvent('post_comment_create', 'post', postId, { surface: currentSurface() })
        dropScreenStills()
        invalidatePostQueries()
      }
      return result
    } catch (err) {
      logger.error('[usePostInteractions] createComment error:', err)
      reportSupabaseError('usePostInteractions.createComment', err, {
        contentLength: content.length,
      }, { feature: 'post_interactions', op: 'create_comment' })
      return {
        success: false,
        error: err instanceof Error ? err.message : tCommunity('posts.errors.createComment'),
      }
    }
  }, [invalidatePostQueries])

  const deleteComment = useCallback(async (commentId: string): Promise<SimpleResult> => {
    try {
      const { data, error } = await withTimeout(
         
        async () => await supabase.rpc('delete_post_comment', {
          p_comment_id: commentId,
        }),
        15_000
      )

      if (error) throw error

      const result = data as unknown as SimpleResult
      if (result.success) {
        trackDbEvent('post_comment_delete', 'comment', commentId)
        dropScreenStills()
        invalidatePostQueries()
      }
      return result
    } catch (err) {
      logger.error('[usePostInteractions] deleteComment error:', err)
      reportSupabaseError('usePostInteractions.deleteComment', err, {}, {
        feature: 'post_interactions', op: 'delete_comment',
      })
      return {
        success: false,
        error: err instanceof Error ? err.message : tCommunity('posts.errors.deleteComment'),
      }
    }
  }, [invalidatePostQueries])

  return { toggleLike, fetchComments, createComment, deleteComment }
}
