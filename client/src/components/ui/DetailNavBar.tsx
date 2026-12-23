import { useEffect, useRef, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { BackGlyph } from '@/components/ui/BackGlyph'
import { ANDROID_CHROME } from '@/lib/platformChrome'
import { useCommonT } from '@/i18n/ns/common'
import { pinnedBar, type PinnedGround } from '@/lib/pinnedBar'
import { registerDetailBack, type BackTarget } from '@/lib/edgeBack'

interface DetailNavBarProps {
  /** Name of the screen the chevron returns to ("Opportunities", "Home"). Omit when it varies: arrow alone, "Back". */
  parent?: string
  /** Centred title. When set, the parent name is not shown next to the chevron. */
  title?: string
  /** Keep the purple parent name beside the chevron even with a title
   *  (Figma References — all: "‹ Valentina   References · 5"). */
  showParent?: boolean
  /** Longer parent label next to a title ("‹ Applicants  Leandro Bica"): the title
   *  centres in the space left between the label and the trailing action. */
  wideParent?: boolean
  /** Where "back" goes when there is no history (deep links). */
  fallbackPath?: string
  onBack?: () => void
  /** With onBack: the path it returns to, or how many entries back, so the iPhone swipe can show that screen. */
  backTo?: BackTarget | (() => BackTarget)
  trailing?: ReactNode
  className?: string
  /** Keep the bar on desktop too (full-screen surfaces such as Hockia AI). */
  alwaysVisible?: boolean
  /** The bar stays at the top while the page scrolls, with its own ground under
   *  the clock, so Back is always there. Its screen must not pad the safe area too. */
  pinned?: PinnedGround
}

/**
 * Detail-screen header (Figma 03 Player): chevron + parent name in brand
 * purple, or chevron + centred 17/semibold title, plus at most one trailing
 * action. Mobile only.
 */
export function DetailNavBar({
  parent,
  title,
  showParent = false,
  wideParent = false,
  fallbackPath = '/home',
  onBack,
  backTo = onBack ? null : -1,
  trailing,
  className,
  alwaysVisible = false,
  pinned,
}: DetailNavBarProps) {
  const navigate = useNavigate()
  const t = useCommonT()
  const back =
    onBack ??
    (() => {
      if (window.history.length > 1) navigate(-1)
      else navigate(fallbackPath)
    })
  // The iOS edge swipe (IosEdgeBack) goes back the same way as the chevron.
  const backRef = useRef(back)
  backRef.current = back
  const targetRef = useRef(backTo)
  targetRef.current = backTo
  useEffect(() => registerDetailBack(() => backRef.current(), () => (typeof targetRef.current === 'function' ? targetRef.current() : targetRef.current)), [])

  const bar = (
    <div className={cn('relative flex h-[52px] items-center justify-between px-2', !alwaysVisible && 'lg:hidden', className)}>
      <button
        type="button"
        onClick={back}
        aria-label={parent ? t('detailNav.backTo', { parent }) : t('detailNav.back')}
        className={cn('flex h-11 shrink-0 items-center pr-2 text-[15px]', ANDROID_CHROME ? 'text-ink-1' : 'text-brand-text')}
      >
        <span className="flex h-11 w-11 items-center justify-center">
          <BackGlyph className="h-6 w-6 text-ink-1" strokeWidth={1.75} />
        </span>
        {/* The parent's name beside the arrow is an iOS convention; Material shows the arrow alone. */}
        {ANDROID_CHROME || !parent || (title && !showParent) ? null : <span className={cn('truncate', wideParent ? 'max-w-[120px]' : title ? 'max-w-[96px]' : 'max-w-[200px]')}>{parent}</span>}
      </button>
      {title && wideParent ? (
        // Long parent label (Figma 327:318 "‹ Applicants  Leandro Bica  •••"):
        // the title is centred in the space between the label and the
        // trailing action, and truncates there, so it never touches the label.
        <h1 className="min-w-0 flex-1 truncate px-2 text-center font-display text-[17px] font-bold leading-[21px] tracking-[-0.02em] text-ink-1">{title}</h1>
      ) : title ? (
        <h1 className={cn('pointer-events-none absolute text-center font-display text-[17px] font-bold leading-[21px] tracking-[-0.02em] text-ink-1 truncate', showParent ? 'inset-x-[120px]' : 'inset-x-16')}>
          {title}
        </h1>
      ) : null}
      {trailing ? <div className="flex items-center">{trailing}</div> : <span className="w-11" />}
    </div>
  )
  return pinned ? <div className={cn(pinnedBar(pinned), !alwaysVisible && 'lg:hidden')} data-testid="pinned-bar">{bar}</div> : bar
}
