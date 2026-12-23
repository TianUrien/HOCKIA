import { Suspense, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { BottomSheet } from '@/components/ui/BottomSheet'
import { ownRoleNames } from '@/lib/opportunityCopy'
import { contextPillLabel, type ContextLike } from '@/lib/findPlayers'
import { midSentence } from '@/lib/midSentence'
import { cn } from '@/lib/utils'
import type { ContextKind } from '@/lib/newContext'
import { useRecruitingT } from '@/i18n/ns/recruiting'
import { lazyWithRetry } from '@/lib/lazyWithRetry'

// Own chunk: the Post a role form pieces load only when "New search" is tapped.
const NewContextSheet = lazyWithRetry(() => import('./NewContextSheet'))

/**
 * Ranked for (Figma U2 203:1809, the only context control since 16 Oct 2026;
 * first drawn as D1.23 355:528) — opened by the "Ranked for" pill. Open roles (one context each) and saved
 * searches, plus "Not set". Picking one makes it active and re-ranks
 * Find players; the Shortlist follows the same role. "New search" opens
 * the short criteria form (Post a role step 1) and saves a search,
 * which becomes the active one.
 */
interface Props {
  open: boolean
  contexts: ContextLike[]
  activeId: string | null
  /** Titles and application counts, by opportunity id. No counts = not known here, so nothing is said about them. */
  roles: Map<string, { title: string; toReview?: number; total?: number }>
  onPick: (ctx: ContextLike | null) => void
  onClose: () => void
  /** Which people this screen ranks; a new context is of this kind. */
  kind?: ContextKind
}

export function RankedForSheet({ open, contexts, activeId, roles, onPick, onClose, kind = 'player' }: Props) {
  const t = useRecruitingT()
  const [creating, setCreating] = useState(false)
  // Closed from outside while the form was up: the next open starts on the list.
  if (!open && creating) setCreating(false)
  const first = (a: ContextLike, b: ContextLike) => Number(b.id === activeId) - Number(a.id === activeId)
  const roleContexts = contexts.filter((c) => c.type === 'opportunity').sort(first)
  const saved = contexts.filter((c) => c.type !== 'opportunity').sort(first)
  const option = (key: string, title: string, detail: string | null, selected: boolean, pick: () => void) => (
    <button key={key} type="button" role="radio" aria-checked={selected} onClick={pick} className="flex min-h-[64px] w-full items-center gap-3 rounded-card bg-surface-grouped px-4 py-3 text-left">
      <span className={cn('flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border-2', selected ? 'border-hockia-primary bg-hockia-primary' : 'border-ink-4 bg-white')} aria-hidden="true">
        {selected && <svg viewBox="0 0 12 12" className="h-3 w-3 text-white"><path d="M2.5 6.2 5 8.5l4.5-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[17px] leading-[22px] text-ink-1">{title}</span>
        {detail && <span className="block truncate text-secondary text-ink-2">{detail}</span>}
      </span>
    </button>
  )
  // The owner's title leads here too; the position sits with the count underneath.
  const names = (c: ContextLike, title?: string) => ownRoleNames({ position: c.target_position ?? null, title: title ?? c.label ?? null, opportunity_type: kind === 'coach' ? 'coach' : 'player' })
  const roleTitle = (c: ContextLike) => {
    const r = c.opportunity_id ? roles.get(c.opportunity_id) : undefined
    return names(c, r?.title).title || contextPillLabel(c)
  }
  const roleDetail = (c: ContextLike) => {
    const r = c.opportunity_id ? roles.get(c.opportunity_id) : undefined
    const status = r?.total === undefined ? null
      : r.toReview ? t('rankedForSheet.toReview', { count: r.toReview })
        : r.total > 0 ? t('rankedForSheet.nothingToReview') : t('rankedForSheet.noApplicants')
    const position = names(c, r?.title).detail
    // After the position the count is mid-sentence: "Midfielder, no applicants yet".
    return position && status ? `${position}, ${midSentence(status)}` : position || status
  }
  return (
    <>
    <BottomSheet open={open && !creating} onClose={onClose} ariaLabel={t('rankedForSheet.title')}>
      <div className="relative px-5 pb-2 pt-1">
        <h2 className="pr-10 text-[22px] font-bold leading-7 text-ink-1">{t('rankedForSheet.title')}</h2>
        <p className="pr-10 text-[14px] leading-[19px] text-ink-2">{t('rankedForSheet.intro')}</p>
        <button type="button" onClick={onClose} aria-label={t('rankedForSheet.close')} className="absolute right-2 top-0 flex h-11 w-11 items-center justify-center text-ink-3">
          <X className="h-5 w-5" strokeWidth={2} />
        </button>
      </div>
      <div role="radiogroup" aria-label={t('rankedForSheet.title')} className="flex flex-col gap-2 px-5 pb-4">
        {roleContexts.length > 0 && <p className="pt-2 text-caption font-semibold uppercase tracking-[0.4px] text-ink-2">{t('rankedForSheet.openRoles')}</p>}
        {roleContexts.map((c) => option(c.id, roleTitle(c), roleDetail(c), c.id === activeId, () => onPick(c)))}
        {saved.length > 0 && <p className="pt-3 text-caption font-semibold uppercase tracking-[0.4px] text-ink-2">{t('rankedForSheet.savedContexts')}</p>}
        {saved.map((c) => option(c.id, contextPillLabel(c), c.region?.trim() ? t('rankedForSheet.savedSearchRegion', { region: c.region.trim() }) : t('rankedForSheet.savedSearch'), c.id === activeId, () => onPick(c)))}
        {option('none', t('rankedForSheet.noContext'), t('rankedForSheet.noContextDetail'), activeId === null, () => onPick(null))}
        {/* Tonal, never Primary: tapping a row applies it at once (Figma U2). */}
        <button type="button" onClick={() => setCreating(true)} className="mt-2 flex h-[50px] w-full items-center justify-center gap-1.5 rounded-full bg-brand-soft text-body font-semibold text-brand-primary" data-testid="new-context-button">
          <Plus className="h-5 w-5" strokeWidth={2.2} aria-hidden="true" />
          {t('rankedForSheet.newContext')}
        </button>
      </div>
    </BottomSheet>
    {open && creating && (
      <Suspense fallback={null}>
        <NewContextSheet open kind={kind} onClose={() => setCreating(false)} onSaved={() => { setCreating(false); onClose() }} />
      </Suspense>
    )}
    </>
  )
}
