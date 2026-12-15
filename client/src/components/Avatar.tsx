import { useState, useMemo } from 'react'
import type { KeyboardEvent, MouseEvent } from 'react'
import { cn } from '@/lib/utils'
import { getImageUrl, AVATAR_SIZE_MAP } from '@/lib/imageUrl'
import { rememberShownAvatar, shownAvatars } from '@/lib/avatarCache'
import { useProfileImagePreview } from './ProfileImagePreviewProvider'
import RolePlaceholder from './RolePlaceholder'
import { tCommon } from '@/i18n/ns/common'
import { isRoleAvatarRole } from '@/lib/roleAvatar'
import { ORG_SHAPE, orgImageClass } from '@/lib/orgImage'

interface AvatarProps {
  src?: string | null
  alt?: string
  initials?: string
  size?: 'sm' | 'md' | 'lg' | 'xl'
  className?: string
  loading?: 'lazy' | 'eager'
  /** Fetch-priority hint. Set 'high' (+ loading="eager") on the single
   *  above-the-fold header avatar of a route so it wins the LCP race.
   *  Leave unset everywhere else — feed/community/menu avatars stay lazy. */
  fetchPriority?: 'high' | 'low' | 'auto'
  enablePreview?: boolean
  previewTitle?: string
  previewInteraction?: 'auto' | 'pointer'
  /** When the user has no avatar uploaded AND we know their role, render a
   *  role-tinted RolePlaceholder instead of the generic initials block.
   *  Purely cosmetic — `profiles.avatar_url` is still NULL and every
   *  profile-strength scorer correctly counts the photo as missing. Pass
   *  the user's `role` when known; omit for contexts where role isn't in
   *  scope (chat counterparts not yet loaded, etc.) and the existing
   *  initials fallback will be used. */
  role?: string | null
}

const sizeClasses = {
  sm: 'w-8 h-8 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-16 h-16 text-xl',
  xl: 'w-24 h-24 text-3xl'
}

export default function Avatar({
  src,
  alt,
  initials,
  size = 'md',
  className,
  loading = 'lazy',
  fetchPriority,
  enablePreview = false,
  previewTitle,
  previewInteraction = 'auto',
  role,
}: AvatarProps) {
  const optimizedSrc = useMemo(
    () => getImageUrl(src, AVATAR_SIZE_MAP[size] ?? 'avatar-sm'),
    [src, size]
  )
  // A photo this session already showed paints at once, with no grey pulse
  // and no fade: tab switches re-mount every header and feed avatar
  // (founder, 2026-12-13: "the photo loads at a different second").
  const [imageLoaded, setImageLoaded] = useState(() => Boolean(optimizedSrc && shownAvatars.has(optimizedSrc)))
  const [instant] = useState(imageLoaded)
  const [imageError, setImageError] = useState(false)
  // When the image path doesn't render AND we know the role, swap the
  // generic purple/initials block for a role-tinted SVG placeholder.
  // Purely cosmetic — `profiles.avatar_url` is still NULL in the DB and
  // every profile-strength scorer correctly counts the photo as missing.
  // Never initials (founder 2026-10-26): no photo → Avatar / Placeholder,
  // Player when the role isn't known.
  const placeholderRole = isRoleAvatarRole(role) ? role : 'player'
  const { openPreview } = useProfileImagePreview()
  const canPreview = Boolean(enablePreview && src)
  // A club crest or brand logo is a rounded square on white, never a circle
  // (same tile as OrgLogo). With no image the placeholder keeps its circle.
  const orgImage = Boolean(src && !imageError && (role === 'club' || role === 'brand'))

  const triggerPreview = () => {
    if (!canPreview || !src) return
    openPreview({ src, alt, title: previewTitle || alt || initials || undefined })
  }

  const handlePreviewClick = (event: MouseEvent<HTMLDivElement>) => {
    if (!canPreview) return
    event.preventDefault()
    event.stopPropagation()
    triggerPreview()
  }

  const handlePreviewKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!canPreview) return
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      event.stopPropagation()
      triggerPreview()
    }
  }

  const previewProps = canPreview
    ? previewInteraction === 'pointer'
      ? {
          onClick: handlePreviewClick,
        }
      : {
          role: 'button' as const,
          tabIndex: 0,
          onClick: handlePreviewClick,
          onKeyDown: handlePreviewKey,
          'aria-label': previewTitle || alt || tCommon('avatar.openPreview'),
        }
    : {}

  return (
    <div
      className={cn(
        'relative aspect-square overflow-hidden font-semibold text-white flex items-center justify-center flex-shrink-0',
        orgImage ? cn(ORG_SHAPE, 'bg-white') : 'rounded-full',
        canPreview &&
          (previewInteraction === 'auto'
            ? 'cursor-zoom-in focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:ring-offset-2 focus-visible:ring-offset-hockia-primary'
            : 'cursor-zoom-in'),
        sizeClasses[size],
        className
      )}
      {...previewProps}
    >
      {src && !imageError ? (
        <>
          {!imageLoaded && (
            <div className="absolute inset-0 bg-gray-200 animate-pulse" />
          )}
          <img
            src={optimizedSrc ?? undefined}
            alt={alt || tCommon('avatar.alt')}
            className={cn(
              orgImage ? orgImageClass(src) : 'absolute inset-0 h-full w-full object-cover',
              !instant && 'transition-opacity duration-200',
              imageLoaded ? "opacity-100" : "opacity-0"
            )}
            // A photo already shown or warmed paints with the element: a lazy
            // image inside a screen that is still sliding in from off-screen
            // waited until it entered the viewport (UX review 2026-12-15).
            loading={instant ? 'eager' : loading}
            fetchPriority={fetchPriority}
            decoding={instant ? 'sync' : 'async'}
            onLoad={() => { if (optimizedSrc) rememberShownAvatar(optimizedSrc); setImageLoaded(true) }}
            onError={() => setImageError(true)}
          />
          {orgImage && <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-inset ring-black/10" />}
        </>
      ) : (
        // The accessible name is provided by the parent (e.g. a card or
        // button labelled with the user's name), so mark the SVG decorative.
        <RolePlaceholder role={placeholderRole} label="" />
      )}
    </div>
  )
}
