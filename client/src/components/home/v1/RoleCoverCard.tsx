import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useMemberPhotos } from '@/hooks/useMemberPhotos'
import { getImageUrl } from '@/lib/imageUrl'
import { CARD_SCRIM, CLUB_BRAND_GRADIENT, HAIRLINE_ON_PHOTO, PRESS, crestGradient } from '@/lib/communityCard'
import { useClubCrestColors } from '@/hooks/useClubCrestColors'
import pitchHorizontal from '@/assets/community/pitch-full-horizontal.svg'
import { LogoTile } from '@/components/community/photo/LogoTile'
import { cn } from '@/lib/utils'
import { ClubPlaceLine } from '@/components/opportunities/ClubPlaceLine'
import { GlassChip, SquircleBox } from './primitives'
import { MIN_COVER_WIDTH } from '@/lib/coverQuality'
import { useRolePrefetch } from '@/hooks/useRolePrefetch'

/**
 * A role on a photo (Figma 60:300 role card 220×150 r20, 60:381 opportunity
 * card 361×236 r24): the club's best gallery photo (≥600 px, else the brand
 * gradient), an eased 7-stop scrim, the crest, then position and club · flag.
 * Shared by "Roles for you" and the feed's opportunity card.
 *
 * One neutral card until the cover is final, then one 200 ms fade of the
 * whole card (UX lead 2026-12-17): it went violet, then a grey blurred photo,
 * then the club's colours. A photo that turns out too small is never shown,
 * and one that takes longer than COVER_WAIT_MS gives way to the club's colours
 * for this visit, so the text never waits for a slow network.
 */
const COVER_WAIT_MS = 1500

interface RoleCoverCardProps {
  clubId: string | null
  clubName: string
  crestUrl: string | null
  title: string
  subtitle: string
  /** For a role: the place shown after the club name in the subtitle, kept visible when the name is long. */
  place?: string | null
  size: 'rail' | 'feed'
  chip?: string
  cta?: ReactNode
  onOpen: () => void
  /** The role this card opens: warms the role page on press, hover, focus and scroll-in (lib/prefetchRole). */
  roleId?: string | null
}

export function RoleCoverCard({ clubId, clubName, crestUrl, title, subtitle, place = null, size, chip, cta, onOpen, roleId = null }: RoleCoverCardProps) {
  const prefetch = useRolePrefetch(roleId)
  const photos = useMemberPhotos(clubId)
  const [small, setSmall] = useState<ReadonlySet<string>>(new Set())
  // The wait ran out: the card settles on the colour known then (null: brand
  // violet) and keeps it for this visit, even if a better one arrives later.
  const [settled, setSettled] = useState<{ color: string | null } | null>(null)
  const gaveUp = settled !== null
  const cover = gaveUp ? null : (photos.data ?? []).find((u) => !small.has(u)) ?? null
  const feed = size === 'feed'
  // No cover → the Community club-card rule (26:1046): the crest's colour,
  // faint pitch lines, the crest; brand purple only without a crest colour.
  const crestClubs = useMemo(() => (clubId && crestUrl ? [{ id: clubId, avatar_url: crestUrl }] : []), [clubId, crestUrl])
  const crestColors = useClubCrestColors(crestClubs)
  // undefined while the colour is still being read; null when the crest has none.
  const knownColor = crestClubs.length ? crestColors.get(crestClubs[0].id) : null
  const crestColor = settled ? settled.color : knownColor
  const knownColorRef = useRef(knownColor)
  knownColorRef.current = knownColor
  const [loadedCover, setLoadedCover] = useState<string | null>(null)
  const photosKnown = !clubId || !photos.isPending
  const ready = gaveUp || (photosKnown && (cover ? loadedCover === cover : crestColor !== undefined))
  // Known on the first render (a return to Home): shown at once, without the fade.
  const [instant, setInstant] = useState(ready)

  const settle = useCallback((img: HTMLImageElement, url: string) => {
    // Spec (Community 26:1020): a cover is at least 600 px wide.
    if (img.naturalWidth < MIN_COVER_WIDTH) setSmall((p) => new Set(p).add(url))
    else setLoadedCover(url)
  }, [])
  // A photo already in the cache is complete when it mounts.
  const coverRef = useCallback((img: HTMLImageElement | null) => {
    if (!img || !cover || !img.complete || img.naturalWidth === 0) return
    if (img.naturalWidth >= MIN_COVER_WIDTH) setInstant(true)
    settle(img, cover)
  }, [cover, settle])

  // The wait starts when the card is near the screen: photos load lazily.
  const boxRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = boxRef.current
    if (ready || !el) return
    let timer = 0
    const start = () => { timer = window.setTimeout(() => setSettled({ color: knownColorRef.current ?? null }), COVER_WAIT_MS) }
    if (typeof IntersectionObserver === 'undefined') { start(); return () => window.clearTimeout(timer) }
    const io = new IntersectionObserver(([e]) => { if (e?.isIntersecting) { io.disconnect(); start() } }, { rootMargin: '200px' })
    io.observe(el)
    return () => { io.disconnect(); window.clearTimeout(timer) }
  }, [ready])

  return (
    <SquircleBox
      radius={feed ? 24 : 20}
      className={cn('relative shrink-0 overflow-hidden bg-surface-muted', HAIRLINE_ON_PHOTO, PRESS, feed ? 'h-[236px] w-full' : 'h-[150px] w-[220px]')}
    >
      <div
        ref={boxRef}
        data-testid="role-cover"
        data-ready={ready}
        className={cn('absolute inset-0 bg-ink-1', !instant && 'transition-opacity duration-200 ease-out', ready ? 'opacity-100' : 'opacity-0')}
      >
        <button type="button" onClick={onOpen} ref={prefetch.ref} {...prefetch.handlers} aria-label={`${title}, ${clubName}`} className="absolute inset-0 text-left">
          <span
            aria-hidden="true"
            className="absolute inset-0"
            style={!cover ? { backgroundImage: crestColor ? crestGradient(crestColor) : CLUB_BRAND_GRADIENT } : undefined}
          >
            {cover ? (
              <img
                key={cover}
                ref={coverRef}
                src={getImageUrl(cover, 'feed-full') ?? cover}
                alt=""
                loading="lazy"
                decoding="async"
                className="h-full w-full object-cover"
                onLoad={(e) => settle(e.currentTarget, cover)}
                onError={() => setSmall((p) => new Set(p).add(cover))}
              />
            ) : (
              <img src={pitchHorizontal} alt="" className="h-full w-full opacity-60" />
            )}
          </span>
          <span aria-hidden="true" className="absolute inset-0" style={{ backgroundImage: CARD_SCRIM }} />
        </button>
        {chip && <GlassChip className={cn('absolute', feed ? 'left-4 top-4' : 'left-3 top-3')}>{chip}</GlassChip>}
        <div className={cn('pointer-events-none absolute inset-x-0 bottom-0 flex', feed ? 'items-center gap-3 p-4' : 'flex-col items-start gap-1 px-3 pb-3')}>
          {crestUrl ? (
            <LogoTile src={crestUrl} name={clubName} className={cn('shrink-0', feed ? 'h-11 w-11' : 'h-8 w-8')} />
          ) : null}
          {/* In the rail the column is `items-start`: without the full width the text takes its own length and the card cuts it with no ellipsis. */}
          <span className={cn('min-w-0 flex-1', !feed && 'w-full')}>
            <span className="block truncate text-[16px] font-semibold leading-[21px] text-white">{title}</span>
            {place
              ? <ClubPlaceLine club={subtitle} place={place} className={cn('text-white/80', feed ? 'text-secondary' : 'text-caption')} />
              : <span className={cn('block truncate text-white/80', feed ? 'text-secondary' : 'text-caption')}>{subtitle}</span>}
          </span>
          {cta && <span className="pointer-events-auto">{cta}</span>}
        </div>
      </div>
    </SquircleBox>
  )
}
