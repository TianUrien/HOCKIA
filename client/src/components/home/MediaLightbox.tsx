import { useState, useEffect, useRef, useCallback, Suspense, type CSSProperties } from 'react'
import { dotWindow } from '@/lib/carouselDots'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { EntityAvatar } from '@/components/ui/EntityAvatar'
import { identityLine } from '@/lib/identity'
import { X, ChevronLeft, ChevronRight, Play, Pause, Volume2, VolumeX, Maximize, Share2, Heart, MessageCircle } from 'lucide-react'
import { isTopFocusTrap, useFocusTrap } from '@/hooks/useFocusTrap'
import { useBodyScrollLock } from '@/hooks/useBodyScrollLock'
import { useSwipeGesture } from '@/hooks/useSwipeGesture'
import { getImageUrl, getLqipUrl } from '@/lib/imageUrl'
import type { PostMediaItem } from '@/types/homeFeed'
import { useHomeT } from '@/i18n/ns/home'
import { lazyWithRetry } from '@/lib/lazyWithRetry'

// Cloudflare-backed video items play through the signed player (token minted at
// render). Legacy Supabase-Storage MP4 items keep the raw <video> slide below.
const NativeVideoPlayer = lazyWithRetry(() => import('@/components/media/NativeVideoPlayer'))

export interface LightboxAuthor {
  id: string
  name: string | null
  avatarUrl: string | null
  role: string | null
  profilePath: string | null
}

export interface LightboxStats {
  likeCount: number
  commentCount: number
  hasLiked: boolean
  onToggleLike?: () => void
  onComment?: () => void
}

interface MediaLightboxProps {
  images: PostMediaItem[]
  initialIndex: number
  onClose: () => void
  /** Figma Video player / Photo viewer chrome: author row, caption, actions. */
  author?: LightboxAuthor
  caption?: string | null
  stats?: LightboxStats
  onShare?: () => void
  /** Top-bar label for a video — "Highlight" / "Full match" / "Reel" on the
   *  profile (Figma Video player). Defaults to "Video". */
  videoLabel?: string
  /** The viewer owns these videos — they always play, whatever the visibility. */
  isOwner?: boolean
}

/** Rubber-band resistance at carousel boundaries (0–1, lower = more resistance) */
const EDGE_RESISTANCE = 0.3

export function MediaLightbox({ images, initialIndex, onClose, author, caption, stats, onShare, videoLabel: videoLabelProp, isOwner = false }: MediaLightboxProps) {
  const t = useHomeT()
  const videoLabel = videoLabelProp ?? t('lightbox.videoLabel')
  const [currentIndex, setCurrentIndex] = useState(initialIndex)
  const dialogRef = useRef<HTMLDivElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const rafRef = useRef<number>(0)

  useFocusTrap({ containerRef: dialogRef, isActive: true })

  const goNext = useCallback(() => {
    setCurrentIndex((i) => Math.min(i + 1, images.length - 1))
  }, [images.length])

  const goPrev = useCallback(() => {
    setCurrentIndex((i) => Math.max(i - 1, 0))
  }, [])

  const { containerRef, dragRef, isDraggingRef } = useSwipeGesture({
    onSwipeLeft: goNext,
    onSwipeRight: goPrev,
    onSwipeDown: onClose,
  })

  // rAF loop: read refs and apply transforms directly to DOM (no React re-renders during drag)
  useEffect(() => {
    const track = trackRef.current
    const dialog = dialogRef.current
    if (!track || !dialog) return

    let lastX = 0
    let lastY = 0
    let lastDragging = false

    function tick() {
      const offset = dragRef.current
      const dragging = isDraggingRef.current

      // Only write to DOM when values change
      if (offset.x !== lastX || offset.y !== lastY || dragging !== lastDragging) {
        lastX = offset.x
        lastY = offset.y
        lastDragging = dragging

        const viewportWidth = track!.parentElement?.clientWidth || window.innerWidth
        let dragPercent = viewportWidth > 0 ? (offset.x / viewportWidth) * 100 : 0

        // Edge resistance: dampen drag at boundaries
        const idx = currentIndex
        if ((idx === 0 && dragPercent > 0) || (idx === images.length - 1 && dragPercent < 0)) {
          dragPercent *= EDGE_RESISTANCE
        }

        const baseTranslate = -(idx * 100)
        const swipeDownY = offset.y
        const swipeDownOpacity = Math.max(0, 1 - offset.y / 300)

        if (dragging) {
          track!.style.transition = 'none'
          track!.style.transform = `translateX(${baseTranslate + dragPercent}%) translateY(${swipeDownY}px)`
          track!.style.opacity = swipeDownY > 0 ? String(swipeDownOpacity) : '1'
          dialog!.style.backgroundColor = `rgba(0, 0, 0, ${swipeDownOpacity})`
        } else {
          // Snap: restore CSS transition
          track!.style.transition = 'transform 300ms cubic-bezier(0.25, 0.46, 0.45, 0.94), opacity 300ms ease-out'
          track!.style.transform = `translateX(${baseTranslate}%)`
          track!.style.opacity = '1'
          dialog!.style.backgroundColor = 'rgba(0, 0, 0, 0.95)'
        }
      }

      rafRef.current = requestAnimationFrame(tick)
    }

    rafRef.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafRef.current)
  }, [currentIndex, images.length, dragRef, isDraggingRef])

  // Keyboard navigation + Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Another trapped overlay is on top: it owns the keyboard.
      if (!isTopFocusTrap(dialogRef.current)) return
      switch (e.key) {
        case 'Escape':
          onClose()
          break
        case 'ArrowRight':
          goNext()
          break
        case 'ArrowLeft':
          goPrev()
          break
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [onClose, goNext, goPrev])

  // Scroll lock — useBodyScrollLock preserves scrollY across iOS WKWebView,
  // so closing the lightbox returns the user to the same place in the feed.
  useBodyScrollLock(true)

  const hasMultiple = images.length > 1

  // Carousel dots sit just under the current photo (Instagram-style), so
  // their offset follows that photo's rendered height. Videos and anything
  // without an image fall back to the bottom of the carousel.
  const [dotsTop, setDotsTop] = useState<number | null>(null)
  useEffect(() => {
    if (!hasMultiple) return
    const container = containerRef.current
    const slide = trackRef.current?.children[currentIndex] as HTMLElement | undefined
    const img = slide?.querySelector('img')
    if (!container || !img) {
      setDotsTop(null)
      return
    }
    const measure = () => {
      const box = container.getBoundingClientRect()
      const rect = img.getBoundingClientRect()
      if (rect.height === 0) return setDotsTop(null)
      // 12 px under the photo, never below the carousel's own edge.
      setDotsTop(Math.min(rect.bottom - box.top + 12, box.height - 18))
    }
    measure()
    img.addEventListener('load', measure)
    window.addEventListener('resize', measure)
    return () => {
      img.removeEventListener('load', measure)
      window.removeEventListener('resize', measure)
    }
  }, [currentIndex, hasMultiple, containerRef])
  const isFirst = currentIndex === 0
  const isLast = currentIndex === images.length - 1

  return createPortal(
    <div
      ref={dialogRef}
      className="fixed inset-0 z-[1000] flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-label={t('lightbox.dialogAria')}
      tabIndex={-1}
      onClick={onClose}
      style={{ backgroundColor: '#000' }}
    >
      {/* Top bar (Figma Video player / Photo viewer): X left, title centre, share right */}
      <div className="relative z-10 flex items-center justify-between px-3 pb-2 pt-[max(env(safe-area-inset-top),0.75rem)]">
        <button
          type="button"
          aria-label={t('lightbox.close')}
          onClick={(e) => {
            e.stopPropagation()
            onClose()
          }}
          className="flex h-9 w-9 items-center justify-center rounded-full bg-white/20 text-white transition-colors hover:bg-white/30"
        >
          <X className="h-[18px] w-[18px]" strokeWidth={1.7} />
        </button>
        <span className="text-row font-semibold text-white" aria-live="polite">
          {(images[currentIndex]?.media_type ?? 'image') === 'video'
            ? videoLabel
            : hasMultiple ? t('lightbox.position', { current: currentIndex + 1, total: images.length }) : t('lightbox.photoLabel')}
        </span>
        {onShare ? (
          <button
            type="button"
            aria-label={t('lightbox.share')}
            onClick={(e) => { e.stopPropagation(); onShare() }}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white/20 text-white transition-colors hover:bg-white/30"
          >
            <Share2 className="h-[18px] w-[18px]" strokeWidth={1.7} />
          </button>
        ) : (
          <span className="w-9" />
        )}
      </div>

      {/* Carousel — touch-action: none prevents browser gesture interference */}
      <div
        ref={containerRef}
        className="flex-1 overflow-hidden relative"
        style={{ touchAction: 'none' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          ref={trackRef}
          className="flex h-full"
          style={{
            transform: `translateX(${-(currentIndex * 100)}%)`,
            transition: 'transform 300ms cubic-bezier(0.25, 0.46, 0.45, 0.94)',
          }}
        >
          {images.map((media, i) => (
            <div
              key={media.video_id ?? media.url}
              // With several photos a 28 px strip stays free at the bottom so
              // the dots never sit on top of a tall photo.
              className={`relative w-full h-full flex-shrink-0 flex items-center justify-center overflow-hidden px-4 ${hasMultiple ? 'pb-7' : ''}`}
            >
              {(media.media_type ?? 'image') === 'video' ? (
                media.video_id ? (
                  // Cloudflare reel — signed, role-gated playback (no public URL).
                  <div className="w-full max-w-3xl" onClick={(e) => e.stopPropagation()}>
                    <Suspense fallback={<div className="aspect-video w-full rounded-xl bg-white/10 animate-pulse" />}>
                      <NativeVideoPlayer
                        videoId={media.video_id}
                        durationSeconds={media.duration ?? null}
                        isOwner={isOwner}
                      />
                    </Suspense>
                  </div>
                ) : media.url ? (
                  <LightboxVideoSlide
                    src={media.url}
                    poster={media.thumb_url}
                    isActive={i === currentIndex}
                  />
                ) : null
              ) : (
                <LightboxImageSlide
                  media={media}
                  alt={hasMultiple ? t('lightbox.mediaAltOfTotal', { number: i + 1, total: images.length }) : t('lightbox.mediaAlt', { number: i + 1 })}
                  eager={Math.abs(i - currentIndex) <= 1}
                />
              )}
            </div>
          ))}
        </div>

        {/* Desktop arrow buttons */}
        {hasMultiple && !isFirst && (
          <button
            type="button"
            aria-label={t('lightbox.previous')}
            onClick={(e) => {
              e.stopPropagation()
              goPrev()
            }}
            className="hidden md:flex absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 items-center justify-center rounded-full bg-black/40 text-white/80 hover:bg-black/60 hover:text-white transition-colors"
          >
            <ChevronLeft className="w-6 h-6" />
          </button>
        )}
        {hasMultiple && !isLast && (
          <button
            type="button"
            aria-label={t('lightbox.next')}
            onClick={(e) => {
              e.stopPropagation()
              goNext()
            }}
            className="hidden md:flex absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 items-center justify-center rounded-full bg-black/40 text-white/80 hover:bg-black/60 hover:text-white transition-colors"
          >
            <ChevronRight className="w-6 h-6" />
          </button>
        )}
        {hasMultiple && (
          <CarouselDots
            count={images.length}
            index={currentIndex}
            style={dotsTop === null ? { bottom: 12 } : { top: dotsTop }}
          />
        )}
      </div>

      {/* Bottom overlay: author + View profile, caption, actions over the media */}
      {(author || caption || stats) && (
        <div
          className="relative z-10 flex flex-col gap-2.5 px-5 pb-[max(env(safe-area-inset-bottom),1.5rem)] pt-3"
          onClick={(e) => e.stopPropagation()}
        >
          {author && (
            <div className="flex items-center gap-2.5">
              <EntityAvatar src={author.avatarUrl} name={author.name} role={author.role} size={36} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-row font-semibold text-white">{author.name ?? t('lightbox.unnamedMember')}</p>
                <p className="truncate text-secondary text-[#d1d1d6]">{identityLine(author.role)}</p>
              </div>
              {author.profilePath && (
                <Link
                  to={author.profilePath}
                  onClick={onClose}
                  className="flex h-8 items-center rounded-full bg-white/20 px-4 text-secondary font-semibold text-white"
                >
                  {t('lightbox.viewProfile')}
                </Link>
              )}
            </div>
          )}
          {caption ? <p className="line-clamp-2 text-[14px] leading-5 text-white">{caption}</p> : null}
          {stats && (
            <div className="flex items-center gap-5 pt-0.5 text-[14px] text-[#d1d1d6]">
              <button
                type="button"
                onClick={stats.onToggleLike}
                disabled={!stats.onToggleLike}
                aria-pressed={stats.hasLiked}
                aria-label={stats.hasLiked ? t('lightbox.unlike') : t('lightbox.like')}
                className={`inline-flex items-center gap-1.5 ${stats.hasLiked ? 'text-hockia-soft' : 'text-white'}`}
              >
                <Heart className={`h-[22px] w-[22px] ${stats.hasLiked ? 'fill-hockia-primary text-hockia-primary' : ''}`} strokeWidth={1.7} />
                {stats.likeCount > 0 && <span className="text-[#d1d1d6]">{stats.likeCount}</span>}
              </button>
              <button type="button" onClick={stats.onComment} aria-label={t('lightbox.comments')} className="inline-flex items-center gap-1.5 text-white">
                <MessageCircle className="h-[22px] w-[22px]" strokeWidth={1.7} />
                {stats.commentCount > 0 && <span className="text-[#d1d1d6]">{stats.commentCount}</span>}
              </button>
              {onShare && (
                <button type="button" onClick={onShare} aria-label={t('lightbox.share')} className="inline-flex items-center text-white">
                  <Share2 className="h-[22px] w-[22px]" strokeWidth={1.7} />
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>,
    document.body
  )
}

// ---------------------------------------------------------------------------
// Carousel dots
// ---------------------------------------------------------------------------
// Instagram-style position dots under the photo: they tell the member there
// is more to swipe. At most 5 show at once; with more photos the window
// follows the current one and the outer dots shrink to hint "keep going".
// Decorative (aria-hidden): the "2 of 19" counter in the top bar is the
// accessible position.
// ---------------------------------------------------------------------------

function CarouselDots({ count, index, style }: { count: number; index: number; style: CSSProperties }) {
  const { start, end } = dotWindow(count, index)
  const dots = []
  for (let i = start; i < end; i++) {
    const edge = (i === start && start > 0) || (i === end - 1 && end < count)
    dots.push(
      <span
        key={i}
        data-active={i === index || undefined}
        className={`rounded-full transition-all duration-200 motion-reduce:transition-none ${
          edge ? 'h-1 w-1' : 'h-1.5 w-1.5'
        } ${i === index ? 'bg-white' : 'bg-white/40'}`}
      />,
    )
  }
  return (
    <div
      aria-hidden="true"
      data-testid="carousel-dots"
      className="pointer-events-none absolute inset-x-0 z-10 flex items-center justify-center gap-1.5"
      style={style}
    >
      {dots}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Lightbox Image Slide
// ---------------------------------------------------------------------------
// Renders the contained image with a LQIP blur-up: a tiny (~24px) cover-fit
// blurred backdrop paints near-instantly (so a cold lightbox is never a black
// screen), then the full image fades in over it on load. The slide wrapper is
// relative + overflow-hidden so the scaled blur halo is clipped. Falls back to
// the original on a transform error (guarded against a loop).
// ---------------------------------------------------------------------------

function LightboxImageSlide({
  media,
  alt,
  eager,
}: {
  media: PostMediaItem
  alt: string
  eager: boolean
}) {
  const [loaded, setLoaded] = useState(false)
  const lqip = getLqipUrl(media.url)

  return (
    <>
      {lqip && !loaded && (
        <div
          aria-hidden="true"
          className="absolute inset-0 scale-110 bg-cover bg-center blur-2xl"
          style={{ backgroundImage: `url("${lqip}")` }}
        />
      )}
      <img
        src={getImageUrl(media.url, 'lightbox') ?? undefined}
        alt={alt}
        className={`relative max-w-full max-h-full object-contain select-none pointer-events-none transition-opacity duration-300 ${lqip && !loaded ? 'opacity-0' : 'opacity-100'}`}
        draggable={false}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={(e) => {
          // Transform failed (cold cache / unsupported source) — fall back to
          // the original full-size file so the lightbox never shows a broken
          // image. Guard prevents an error loop.
          setLoaded(true)
          if (media.url && e.currentTarget.src !== media.url) {
            e.currentTarget.src = media.url
          }
        }}
      />
    </>
  )
}

// ---------------------------------------------------------------------------
// Lightbox Video Slide
// ---------------------------------------------------------------------------
// Lightweight video player designed for the lightbox carousel.
// Key design: pointer-events-none on the <video> element ensures swipe
// gestures pass through to the parent carousel. Play/pause and controls
// are handled by overlay buttons that use stopPropagation to avoid
// interfering with the carousel's swipe detection.
// ---------------------------------------------------------------------------

function LightboxVideoSlide({
  src,
  poster,
  isActive,
}: {
  src: string
  poster?: string | null
  isActive: boolean
}) {
  const t = useHomeT()
  const videoRef = useRef<HTMLVideoElement>(null)
  const wrapperRef = useRef<HTMLDivElement>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [isMuted, setIsMuted] = useState(true)
  const [hasStarted, setHasStarted] = useState(false)
  const [progress, setProgress] = useState(0)
  const [duration, setDuration] = useState(0)
  const [currentTime, setCurrentTime] = useState(0)
  const [showControls, setShowControls] = useState(true)
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const tapStartRef = useRef<{ x: number; y: number; time: number } | null>(null)

  // Pause video when slide becomes inactive
  useEffect(() => {
    if (!isActive && videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause()
    }
  }, [isActive])

  const togglePlay = useCallback(() => {
    const video = videoRef.current
    if (!video) return
    if (video.paused) {
      video.play()
      setHasStarted(true)
    } else {
      video.pause()
    }
  }, [])

  const scheduleHideControls = useCallback(() => {
    if (hideTimer.current) clearTimeout(hideTimer.current)
    setShowControls(true)
    if (isPlaying) {
      hideTimer.current = setTimeout(() => setShowControls(false), 2500)
    }
  }, [isPlaying])

  // Tap detection: distinguish tap (play/pause) from swipe (carousel nav).
  // We track pointerdown → pointerup distance; if < 10px and < 300ms, it's a tap.
  //
  // IMPORTANT: do NOT consult the carousel's isDraggingRef here. On touch
  // devices pointerup fires BEFORE touchend, and useSwipeGesture holds
  // isDragging=true from touchstart until touchend — so at pointerup time the
  // ref reads true for EVERY tap, and a guard on it silently swallows all
  // taps (the Android/iOS "play button does nothing" bug). The distance check
  // below is sufficient on its own: carousel navigation requires ≥10px of
  // movement (the hook's direction-lock threshold), which fails dx/dy < 10.
  const handlePointerDown = useCallback((e: React.PointerEvent) => {
    tapStartRef.current = { x: e.clientX, y: e.clientY, time: Date.now() }
  }, [])

  const handlePointerUp = useCallback((e: React.PointerEvent) => {
    const start = tapStartRef.current
    tapStartRef.current = null
    if (!start) return

    // Taps on the controls overlay belong to its buttons/seek bar. Their
    // click-level stopPropagation can't help here — pointerup has already
    // bubbled by the time click fires — so guard at the source, or every
    // control tap ALSO toggles play/pause (pause looks dead, mute pauses).
    if ((e.target as HTMLElement).closest('[data-video-controls]')) return

    const dx = Math.abs(e.clientX - start.x)
    const dy = Math.abs(e.clientY - start.y)
    const dt = Date.now() - start.time

    if (dx < 10 && dy < 10 && dt < 300) {
      e.stopPropagation()
      togglePlay()
      scheduleHideControls()
    }
  }, [togglePlay, scheduleHideControls])

  const handleTimeUpdate = useCallback(() => {
    const video = videoRef.current
    if (!video || !duration) return
    setCurrentTime(video.currentTime)
    setProgress((video.currentTime / duration) * 100)
  }, [duration])

  const handleProgressClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation()
    const video = videoRef.current
    const bar = (e.currentTarget as HTMLElement)
    if (!video || !duration) return
    const rect = bar.getBoundingClientRect()
    const percent = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
    video.currentTime = percent * duration
  }, [duration])

  const handleFullscreen = useCallback((e: React.MouseEvent) => {
    e.stopPropagation()
    const el = wrapperRef.current
    if (!el) return
    if (document.fullscreenElement) {
      // exitFullscreen returns a promise that can reject; nothing to do then.
      void Promise.resolve(document.exitFullscreen()).catch(() => {})
      return
    }
    // The video's own fullscreen player. The only path on iPhone Safari (no
    // Element fullscreen API on a div), and the way out when the API exists
    // but refuses, so the button never silently dies.
    const nativeVideoFullscreen = () => {
      const video = videoRef.current as
        | (HTMLVideoElement & { webkitEnterFullscreen?: () => void })
        | null
      try {
        video?.webkitEnterFullscreen?.()
      } catch {
        // Not ready or not allowed: nothing else to try.
      }
    }
    if (typeof el.requestFullscreen !== 'function') {
      nativeVideoFullscreen()
      return
    }
    // Some Android WebViews expose requestFullscreen and then reject it
    // ("Fullscreen is not supported", Sentry JAVASCRIPT-REACT-EV, 2026-11-19);
    // older engines throw or return nothing instead of a promise.
    try {
      void Promise.resolve(el.requestFullscreen()).catch(nativeVideoFullscreen)
    } catch {
      nativeVideoFullscreen()
    }
  }, [])

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60)
    const s = Math.floor(seconds % 60)
    return `${m}:${s.toString().padStart(2, '0')}`
  }

  return (
    <div
      ref={wrapperRef}
      className="relative max-w-full max-h-[85vh] w-full flex items-center justify-center"
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onMouseMove={scheduleHideControls}
    >
      {/* Video element — pointer-events-none so swipes pass through to carousel */}
      <video
        ref={videoRef}
        src={src}
        poster={poster || undefined}
        muted={isMuted}
        playsInline
        preload="metadata"
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={() => {
          if (videoRef.current) setDuration(videoRef.current.duration)
        }}
        onEnded={() => {
          setIsPlaying(false)
          setProgress(0)
          setCurrentTime(0)
          setShowControls(true)
        }}
        onPlay={() => setIsPlaying(true)}
        onPause={() => {
          setIsPlaying(false)
          setShowControls(true)
        }}
        className="max-w-full max-h-[85vh] object-contain select-none pointer-events-none"
        draggable={false}
      />

      {/* Large center play button (before first play) */}
      {!hasStarted && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="w-16 h-16 rounded-full bg-black/50 backdrop-blur-sm flex items-center justify-center">
            <Play className="w-8 h-8 text-white ml-1" fill="white" />
          </div>
        </div>
      )}

      {/* Controls overlay — data-video-controls opts its taps out of the
          wrapper's pointerup play/pause toggle (see handlePointerUp). */}
      {hasStarted && (
        <div
          data-video-controls
          className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent pt-8 pb-2 px-3 transition-opacity duration-200 ${
            showControls ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Progress bar */}
          <div
            className="w-full h-1.5 bg-white/30 rounded-full cursor-pointer mb-2 group"
            onClick={handleProgressClick}
          >
            <div
              className="h-full bg-white rounded-full relative transition-all"
              style={{ width: `${progress}%` }}
            >
              <div className="absolute right-0 top-1/2 -translate-y-1/2 w-3 h-3 bg-white rounded-full opacity-0 group-hover:opacity-100 touch:opacity-100 transition-opacity" />
            </div>
          </div>

          {/* Controls row */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); togglePlay() }}
                className="text-white hover:text-white/80 transition-colors"
                aria-label={isPlaying ? t('lightbox.pause') : t('lightbox.play')}
              >
                {isPlaying ? (
                  <Pause className="w-5 h-5" fill="white" />
                ) : (
                  <Play className="w-5 h-5 ml-0.5" fill="white" />
                )}
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  const video = videoRef.current
                  if (!video) return
                  video.muted = !video.muted
                  setIsMuted(video.muted)
                }}
                className="text-white hover:text-white/80 transition-colors"
                aria-label={isMuted ? t('lightbox.unmute') : t('lightbox.mute')}
              >
                {isMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
              </button>

              <span className="text-xs text-white/80 font-mono tabular-nums">
                {formatTime(currentTime)} / {formatTime(duration)}
              </span>
            </div>

            <button
              type="button"
              onClick={handleFullscreen}
              className="text-white hover:text-white/80 transition-colors"
              aria-label={t('lightbox.fullscreen')}
            >
              <Maximize className="w-4.5 h-4.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
