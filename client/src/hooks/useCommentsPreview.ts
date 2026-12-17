import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'

export type CommentPreviewRow = {
  id: string
  content: string
  created_at: string
  author: { id: string; full_name: string | null; avatar_url: string | null; role: string | null } | null
}

/** The two newest visible comments and how many there are. Read by the profile itself, so it can wait for them with the other sections. */
export function useCommentsPreview(profileId: string | null | undefined) {
  const { data, isLoading, refetch } = useQuery({
    queryKey: ['profile-comments-preview', profileId],
    enabled: Boolean(profileId),
    queryFn: async () => {
      const { data: rows, count } = await supabase
        .from('profile_comments')
        .select('id, content, created_at, author:profiles!profile_comments_author_profile_id_fkey (id, full_name, avatar_url, role)', { count: 'exact' })
        .eq('profile_id', profileId as string)
        .eq('status', 'visible')
        .order('created_at', { ascending: false })
        .limit(2)
      return { rows: (rows ?? []) as unknown as CommentPreviewRow[], count: count ?? 0 }
    },
  })
  return { rows: data?.rows ?? [], count: data?.count ?? 0, loading: isLoading, refresh: () => void refetch() }
}
export type CommentsPreviewData = ReturnType<typeof useCommentsPreview>
