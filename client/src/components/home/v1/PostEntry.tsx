import { useEffect, useRef } from 'react'
import { ImagePlus } from 'lucide-react'
import Avatar from '@/components/Avatar'
import { useAuthStore } from '@/lib/auth'
import { useHomeT } from '@/i18n/ns/home'
import { useHideOnScroll } from '@/hooks/useHideOnScroll'
import { cn } from '@/lib/utils'
import { POST_FIELD_BAR, usePostFieldBar, useStuckPostField } from './postFieldBar'

/**
 * The post entry at the top of Home (founder 2026-11-24: Home is a feed of
 * posts, so posting is the first thing it offers). Nav v2 decision 7
 * (2026-12-12): no avatar here, since the top bar already shows it. A
 * full-width field opens the composer (desktop keeps its avatar: no top-bar
 * avatar there); the photo icon inside it picks photos
 * first and opens the composer with them attached.
 *
 * Phones (founder 2026-12-19): scrolling up anywhere in the feed brings the
 * field back with the header, as one white block (postFieldBar.ts).
 */
export function PostEntry({ onCompose, onPhotos }: { onCompose: () => void; onPhotos?: (files: File[]) => void }) {
  const t = useHomeT()
  const profile = useAuthStore((s) => s.profile)
  const club = profile?.role === 'club'
  const fileRef = useRef<HTMLInputElement>(null)
  const markRef = useRef<HTMLDivElement>(null)
  const fieldRef = useRef<HTMLDivElement>(null)
  useStuckPostField(markRef, fieldRef)
  const stuck = usePostFieldBar((s) => s.stuck)
  const { hidden } = useHideOnScroll(true)
  const away = stuck && hidden
  useEffect(() => { usePostFieldBar.setState({ showing: stuck && !hidden }) }, [stuck, hidden])
  return (
    <>
    <div ref={markRef} aria-hidden="true" />
    <div
      ref={fieldRef}
      className={cn(
        'flex items-center gap-3 bg-white px-4 pb-2 pt-2',
        'max-lg:sticky max-lg:top-[calc(var(--app-header-height,56px)-4px)] max-lg:z-30 max-lg:transition-transform max-lg:duration-[250ms] max-lg:ease-[cubic-bezier(.2,0,0,1)] lg:!transform-none',
        // The block's one hairline, edge to edge, only while it floats over the feed.
        stuck && "max-lg:after:absolute max-lg:after:left-1/2 max-lg:after:top-full max-lg:after:h-px max-lg:after:w-screen max-lg:after:-translate-x-1/2 max-lg:after:bg-gray-200 max-lg:after:content-['']",
      )}
      style={away ? { transform: `translate3d(0, calc(-1 * var(--app-header-height, 56px) - ${POST_FIELD_BAR}px), 0)` } : undefined}
      data-testid="home-post-entry"
      data-stuck={stuck || undefined}
      data-away={away || undefined}
    >
      <Avatar src={profile?.avatar_url ?? null} alt="" role={profile?.role ?? null} size="sm" className="!hidden !h-9 !w-9 shrink-0 lg:!block" />
      <div className="relative flex h-11 min-w-0 flex-1 items-center rounded-full bg-surface-subtle transition-colors hover:bg-surface-muted">
        <button
          type="button"
          onClick={onCompose}
          className="flex h-11 min-w-0 flex-1 items-center rounded-full pl-4 pr-12 text-left text-secondary text-ink-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-hockia-primary/30"
          data-testid="home-post-entry-button"
        >
          <span className="truncate">{club ? t('postEntry.club') : t('postEntry.member')}</span>
        </button>
        {onPhotos && (
          <>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              aria-label={t('postEntry.addPhoto')}
              className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center rounded-full text-ink-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-hockia-primary/30"
              data-testid="home-post-entry-photo"
            >
              <ImagePlus className="h-[22px] w-[22px]" strokeWidth={1.75} />
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              data-testid="home-post-entry-photo-input"
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []).slice(0, 5)
                e.target.value = ''
                if (files.length) onPhotos(files)
              }}
            />
          </>
        )}
      </div>
    </div>
    {/* The rest of the entry's own space and the grey band: these stay in the page. */}
    <div className="h-3 border-t-4 border-white bg-surface-subtle" aria-hidden="true" />
    </>
  )
}
