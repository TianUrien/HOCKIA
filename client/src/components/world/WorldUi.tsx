import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, Shield } from 'lucide-react'
import { Header } from '@/components'
import { VisitorBar } from '@/components/public/VisitorBar'
import { PageSurface } from '@/components/nav/PageSurface'
import { BackGlyph } from '@/components/ui/BackGlyph'
import { Button } from '@/components/ui/Button'
import { DetailNavBar } from '@/components/ui/DetailNavBar'
import { OrgLogo } from '@/components/ui/OrgLogo'
import { openedInApp } from '@/components/world/worldNav'
import { useScrolled } from '@/hooks/useScrolled'
import { useCommonT } from '@/i18n/ns/common'
import { useWorldT } from '@/i18n/ns/world'
import { cn } from '@/lib/utils'
import { worldClubPath, type WorldClub } from '@/lib/worldDirectory'

interface WorldScreenProps {
  /** Large title; it moves to the bar once it has scrolled away. Empty while loading. */
  title?: string
  flag?: ReactNode
  /** One line, or several: where a league is, then its teams. */
  subtitle?: string | string[] | null
  /** Search results: the bar carries the title and the large one steps aside. */
  compact?: boolean
  /** The screen draws its own heading (a club). */
  ownHeading?: boolean
  backLabel?: string
  onBack: () => void
  children: ReactNode
}

/** The frame every World screen shares (Figma 34 World · redesign). Desktop keeps the content in one column, 720 wide. */
export function WorldScreen({ title = '', flag, subtitle, compact = false, ownHeading = false, backLabel, onBack, children }: WorldScreenProps) {
  const t = useCommonT()
  const heading = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState(48)
  useLayoutEffect(() => { if (heading.current) setHeight(heading.current.offsetHeight) }, [title, compact])
  const scrolled = useScrolled(height)
  return (
    <div className="flex-1 bg-surface-muted pb-8">
      <PageSurface tone="muted" />
      <Header mobileHidden />
      <VisitorBar />
      <DetailNavBar pinned="muted" parent={backLabel} title={title && (compact || scrolled) ? title : undefined} onBack={onBack} backTo={() => (openedInApp() ? -1 : null)} />
      <main className="mx-auto w-full max-w-[752px] px-4 lg:pt-24">
        <button type="button" onClick={onBack} className="mb-1 hidden min-h-[44px] items-center gap-1 text-[15px] text-brand-text lg:inline-flex">
          <BackGlyph className="h-5 w-5 text-ink-1" strokeWidth={1.75} /> {backLabel ?? t('detailNav.back')}
        </button>
        {!ownHeading && title && (
          <div className={cn('px-1 pb-3 pt-0.5', compact && 'hidden lg:block')}>
            <div ref={heading} className="flex items-start gap-3">
              {flag && <span className="flex h-12 shrink-0 items-center">{flag}</span>}
              <h1 className="min-w-0 break-words text-large-title text-ink-1">{title}</h1>
            </div>
            {subtitle && [subtitle].flat().map((line, i) => <p key={line} className={cn('text-[15px] leading-[22px] text-ink-2', i === 0 && 'pt-1')}>{line}</p>)}
          </div>
        )}
        {children}
      </main>
    </div>
  )
}

/** One rounded white list with a label. Rows are the children. */
export function WorldGroup({ label, note, id, columns = false, children }: { label?: string | null; note?: string; id?: string; columns?: boolean; children: ReactNode }) {
  return (
    <section id={id} aria-label={label ?? undefined} className={cn('scroll-mt-[calc(env(safe-area-inset-top)+52px)] lg:scroll-mt-20', label ? 'first:-mt-4' : 'mt-4 first:mt-0')}>
      {label && <h2 className="px-4 pb-2 pt-5 text-[13px] font-semibold leading-[16px] text-ink-2">{label}</h2>}
      <ul className={cn('grid gap-px overflow-hidden rounded-[24px]', columns && 'lg:grid-cols-2 lg:[&>li:last-child:nth-child(odd)]:col-span-2')}>{children}</ul>
      {note && <p className="px-4 pt-2 text-secondary text-ink-2">{note}</p>}
    </section>
  )
}

/** A row opens as a whole. Without `to` it is plain text: no chevron, nothing to tap. */
export function WorldRow({ to, fromLabel, leading, title, meta }: { to?: string; fromLabel?: string; leading?: ReactNode; title: string; meta?: string | null }) {
  const cls = 'flex h-full min-h-[60px] w-full items-center gap-3 px-4 py-2.5 text-left'
  const body = (
    <>
      {leading}
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 break-words text-[16px] font-semibold leading-[19px] text-ink-1">{title}</span>
        {meta && <span className="mt-0.5 block text-secondary text-ink-2">{meta}</span>}
      </span>
      {to && <ChevronRight className="h-[18px] w-[18px] shrink-0 text-ink-3" strokeWidth={1.75} aria-hidden="true" />}
    </>
  )
  return (
    <li className="bg-white">
      {to
        ? <Link to={to} state={fromLabel ? { fromLabel } : undefined} className={cn(cls, 'transition-colors hover:bg-surface-subtle active:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring')}>{body}</Link>
        : <div className={cls}>{body}</div>}
    </li>
  )
}

/** 40 x 28 in rows and titles, 24 x 17 beside a line of text. The name is always next to it. */
export function WorldFlag({ code, emoji, small = false }: { code: string; emoji?: string | null; small?: boolean }) {
  const [failed, setFailed] = useState(false)
  const size = small ? 'h-[17px] w-6 rounded-[4px]' : 'h-7 w-10 rounded-[6px]'
  if (failed) return <span aria-hidden="true" className={cn('flex shrink-0 items-center justify-center', size, small ? 'text-[16px]' : 'text-[26px]')}>{emoji || '🏳️'}</span>
  return (
    <span className={cn('relative block shrink-0 overflow-hidden bg-surface-muted', size)}>
      <img src={`https://flagcdn.com/w160/${code.toLowerCase()}.png`} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} className="h-full w-full object-cover" />
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-inset ring-black/10" />
    </span>
  )
}

/** The club's crest, or the neutral shield: most clubs have none. Never initials or a coloured tile. */
export function WorldCrest({ src, large = false, medium = false, plain = false }: { src: string | null; large?: boolean; medium?: boolean; plain?: boolean }) {
  const [failed, setFailed] = useState(false)
  const size = large ? 'h-20 w-20' : medium ? 'h-14 w-14' : 'h-10 w-10'
  if (src && !failed) return <OrgLogo src={src} imageSize={large ? 'avatar-md' : 'card-thumb'} eager={large} onError={() => setFailed(true)} className={size} />
  return (
    <span aria-hidden="true" data-testid="world-crest-shield" className={cn('flex shrink-0 items-center justify-center text-ink-2', size, large ? 'rounded-[20px] bg-white' : plain ? '' : medium ? 'rounded-[14px] bg-surface-muted' : 'rounded-[10px] bg-surface-muted')}>
      <Shield className={large ? 'h-10 w-10' : medium || plain ? 'h-6 w-6' : 'h-5 w-5'} strokeWidth={1.5} />
    </span>
  )
}

export function WorldClubRow({ club, meta, fromLabel }: { club: WorldClub; meta?: string; fromLabel?: string }) {
  const t = useWorldT()
  const line = meta ?? (club.openOpportunities > 0 ? t('worldPage.openOpportunities', { count: club.openOpportunities }) : null)
  return <WorldRow to={worldClubPath(club)} fromLabel={fromLabel} leading={<WorldCrest src={club.crest} />} title={club.name} meta={line} />
}

export function WorldMessage({ title, body, children }: { title: string; body?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-4 pb-4 pt-10 text-center" role="status">
      <p className="font-display text-[19px] font-bold leading-6 tracking-[-0.02em] text-ink-1">{title}</p>
      {body && <p className="mt-2 text-[15px] leading-[22px] text-ink-2">{body}</p>}
      {children && <div className="mt-6">{children}</div>}
    </div>
  )
}

export function WorldLoadError({ onRetry }: { onRetry: () => void }) {
  const t = useWorldT()
  return (
    <WorldMessage title={t('worldPage.loadFailed')} body={t('worldPage.loadFailedHint')}>
      <Button variant="ink" onClick={onRetry}>{t('worldPage.tryAgain')}</Button>
    </WorldMessage>
  )
}

/** Grey rows in the shape of the list to come. `heading` stands in for a title not known yet. */
export function WorldSkeleton({ rows = 7, heading = false }: { rows?: number; heading?: boolean }) {
  const t = useWorldT()
  return (
    <div role="status" aria-label={t('worldPage.loading')} className="animate-pulse motion-reduce:animate-none">
      {heading && <div className="mb-5 ml-1 mt-2 h-9 w-48 rounded-[10px] bg-surface-muted-pressed" />}
      <div className="grid gap-px overflow-hidden rounded-[24px]">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex h-[60px] items-center gap-3 bg-white px-4">
            <span className="h-7 w-10 rounded-[6px] bg-surface-muted" />
            <span className="flex-1">
              <span className="block h-4 w-1/3 rounded bg-surface-muted" />
              <span className="mt-1.5 block h-3 w-1/2 rounded bg-surface-muted" />
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}
