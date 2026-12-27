import { Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Header } from '@/components'
import { FullMatchPrivacyNotice } from '@/components/home/FullMatchPrivacyNotice'
import { SearchOverlay } from '@/components/search/SearchOverlay'
import { PullToRefresh } from '@/components/PullToRefresh'
import { HomeV1Feed } from '@/components/home/v1/HomeV1Feed'
import { PostEntry } from '@/components/home/v1/PostEntry'
import { CountryConfirmCard } from '@/components/home/CountryConfirmCard'
import { NationalityCard } from '@/components/home/NationalityCard'
import { useAskNationalityOnce } from '@/components/home/useAskNationalityOnce'
import { BrandHomeSummary } from '@/components/home/BrandHomeSummary'
import { SigningPromptSheet } from '@/components/home/v1/SigningPromptSheet'
import { useScrollRestore } from '@/hooks/useScrollRestore'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import type { HomeFeedItem } from '@/types/homeFeed'
import { useHomeT } from '@/i18n/ns/home'
import { useAuthStore } from '@/lib/auth'
import { lazyWithRetry } from '@/lib/lazyWithRetry'
import { usePostDraftHandoff } from '@/lib/postDraft'
import { useAiScreen } from '@/components/hockiaAi/useAiScreen'

// Only members Apple signed in without an email load it.
const AddEmailCard = lazyWithRetry(() => import('@/components/home/v1/AddEmailCard'))

// The composer is only needed after a tap on "+" (spec: lazy-loaded).
const PostComposerModal = lazyWithRetry(() => import('@/components/home/PostComposerModal').then((m) => ({ default: m.PostComposerModal })))

/**
 * Home (Figma New Hockia 2 Draft, page 02, section HS; founder 2026-11-24):
 * a feed of posts by members, Instagram or LinkedIn style.
 *   1 Header: wordmark, "+" New post, Search
 *   2 Post entry: your photo and "Share something from your hockey"
 *   3 Posts, newest first (get_home_feed_v2 with p_posts_only)
 *   4 One row of "Opportunities for you" after the 2nd post
 *   5 The end says so and offers to post
 * The Next step card, the rows of people, the goal card and the gear rail
 * left Home; the next step lives in Inbox › Activity, where /pulse redirects.
 */
export default function HomePage() {
  const t = useHomeT()
  useScrollRestore()
  useDocumentTitle(t('page.documentTitle'))
  // Hockia AI opened on Home: "You are on: Home" (slice 5, export 19).
  useAiScreen('home')
  const [params] = useSearchParams()
  const queryClient = useQueryClient()
  // Decided once per visit, when the profile is first there (it can arrive after Home is drawn):
  // after the nationality is saved, the country card waits for a later visit.
  const askNationality = useAskNationalityOnce()
  const noEmail = useAuthStore((st) => Boolean(st.user) && !st.user?.email)
  const prependItemRef = useRef<((item: HomeFeedItem) => void) | null>(null)
  const [composing, setComposing] = useState(false)
  // "Write a post with me" (Hockia AI): the post it wrote opens here, filled; empty for "Write it myself".
  const [writtenPost, setWrittenPost] = useState<string | null>(null)
  // Photos picked from the post entry's photo icon, handed to the composer on open.
  const [seedPhotos, setSeedPhotos] = useState<File[] | undefined>(undefined)
  const handed = usePostDraftHandoff((s) => s.text)
  useEffect(() => {
    if (handed === null) return
    const text = usePostDraftHandoff.getState().take()
    if (text === null) return
    setWrittenPost(text)
    setComposing(true)
  }, [handed])

  const handleRefresh = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['home-feed'] }),
      queryClient.invalidateQueries({ queryKey: ['home-people'] }),
    ])
  }, [queryClient])

  // Links in the wild (and the profile-views / application emails) still
  // point at /home?tab=pulse: that lives in Inbox › Activity now.
  if (params.get('tab') === 'pulse') return <Navigate to="/inbox/activity" replace />

  const openComposer = () => { setWrittenPost(null); setSeedPhotos(undefined); setComposing(true) }
  const composeWithPhotos = (files: File[]) => { setWrittenPost(null); setSeedPhotos(files); setComposing(true) }

  const question = askNationality === null ? null : askNationality ? <NationalityCard /> : <CountryConfirmCard />

  return (
    <div className="min-h-screen bg-white">
      <Header onNewPost={openComposer} hideOnScroll />

      <PullToRefresh onRefresh={handleRefresh}>
        <main className="mx-auto max-w-2xl pt-under-header pb-24 md:pb-10">
          <div className="hidden px-4 pt-3 lg:flex lg:items-center lg:gap-3">
            <SearchOverlay triggerClassName="flex-1" />
            {/* No separate "New post" button here: the post entry right below is the one
                place to post on desktop (production check 2026-11-24). */}
          </div>
          {/* One-time, players only; renders nothing once answered. */}
          <div className="px-4 empty:hidden">
            <FullMatchPrivacyNotice className="mt-3" />
          </div>

          <HomeV1Feed
            prependItemRef={prependItemRef}
            onCompose={openComposer}
            header={
              <>
                {/* Posting is the first thing Home offers (founder 2026-11-24). */}
                <PostEntry onCompose={openComposer} onPhotos={composeWithPhotos} />
                {/* No country on the profile: ask first, everything below picks by place (2026-11-07). */}
                {/* One question at a time: a player's nationality first, the country on a later visit (fault 57). */}
                {noEmail ? <Suspense fallback={null}><AddEmailCard>{question}</AddEmailCard></Suspense> : question}
                {/* Brands: their own results first, the feed below (2026-11-07). Desktop
                    only since nav v2: on phones it opens Activity (decision 7). */}
                <div className="hidden pt-3 lg:block"><BrandHomeSummary /></div>
              </>
            }
          />
        </main>
      </PullToRefresh>

      {/* H14: clubs, after a player confirms a signing. */}
      <SigningPromptSheet />

      {composing && (
        <Suspense fallback={null}>
          <PostComposerModal
            isOpen
            onClose={() => { setComposing(false); setWrittenPost(null); setSeedPhotos(undefined) }}
            onPostCreated={(item) => prependItemRef.current?.(item)}
            initialText={writtenPost}
            initialImageFiles={seedPhotos}
          />
        </Suspense>
      )}
    </div>
  )
}
