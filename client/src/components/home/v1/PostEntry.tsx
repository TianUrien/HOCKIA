import { useRef } from 'react'
import { ImagePlus } from 'lucide-react'
import Avatar from '@/components/Avatar'
import { useAuthStore } from '@/lib/auth'
import { useHomeT } from '@/i18n/ns/home'

/**
 * The post entry at the top of Home (founder 2026-11-24: Home is a feed of
 * posts, so posting is the first thing it offers). Nav v2 decision 7
 * (2026-12-12): no avatar here, since the top bar already shows it. A
 * full-width field opens the composer (desktop keeps its avatar: no top-bar
 * avatar there); the photo icon inside it picks photos
 * first and opens the composer with them attached.
 */
export function PostEntry({ onCompose, onPhotos }: { onCompose: () => void; onPhotos?: (files: File[]) => void }) {
  const t = useHomeT()
  const profile = useAuthStore((s) => s.profile)
  const club = profile?.role === 'club'
  const fileRef = useRef<HTMLInputElement>(null)
  return (
    <div className="flex items-center gap-3 border-b-8 border-surface-subtle px-4 pb-3 pt-2" data-testid="home-post-entry">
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
  )
}
