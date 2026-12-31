import { useCoverTooSmall } from '@/hooks/useCoverPhotos'
import { useMediaT } from '@/i18n/ns/media'
import { cn } from '@/lib/utils'

/** Why the club's first photo is not its cover. Plain text: the club owes nothing (design 2026-12-25). */
export function CoverTooSmallLine({ urls, className }: { urls: string[]; className?: string }) {
  const t = useMediaT()
  const why = useCoverTooSmall(urls)
  if (!why) return null
  return <p className={cn('text-row text-ink-2', className)} data-testid="cover-too-small">{t(why === 'next' ? 'galleryManager.club.coverTooSmallNext' : 'galleryManager.club.coverTooSmallNone')}</p>
}
