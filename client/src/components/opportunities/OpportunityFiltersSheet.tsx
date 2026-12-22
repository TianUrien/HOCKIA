import { useEffect, useState } from 'react'
import { BottomSheet } from '@/components/ui/BottomSheet'
import { PACKAGE_FILTER_KEYS, PACKAGE_FILTER_LABELS, type PackageFilterKey } from '@/lib/opportunityCopy'
import { EMPTY_ROLE_FILTERS, applyRoleFilters, countryCounts, type RoleFilters } from '@/lib/opportunityFilters'
import type { Vacancy } from '@/lib/supabase'
import { countryLabel } from '@/i18n/countryNames'
import { Chip } from '@/components/ui/Chip'
import { SwitchCardRow } from '@/components/ui/SwitchCardRow'
import { buttonClassName } from '@/components/ui/buttonClasses'
import { useOpportunitiesT } from '@/i18n/ns/opportunities'

interface OpportunityFiltersSheetProps {
  open: boolean
  onClose: () => void
  value: RoleFilters
  onApply: (next: RoleFilters) => void
  /** Live count for the draft filters — the button says "Show N roles". */
  countFor: (draft: RoleFilters) => number
  /** "Argentine — 4 of 14 open roles" under the passport toggle; null hides the toggle. */
  passportHint: ((eligible: number, total: number) => string) | null
  /** The open list the filters run on: gives Country its options and counts. Without it Country is hidden. */
  base?: Vacancy[]
  viewerIsEuEligible?: boolean
  /** The viewing player's own team: with it selected, Mixed opportunities count too. */
  ownTeam?: string | null
  /** Flag of each country by its lower-case name, as the chip row outside shows them. */
  flags?: Record<string, string>
  /** The member's role already fixes the type (a player sees player opportunities): hide Type. */
  hideType?: boolean
}

// Labels are read from the catalog where the chips render (filters.position.*, filters.category.*).
const POSITIONS = [
  { value: '', labelKey: 'filters.position.any' },
  { value: 'goalkeeper', labelKey: 'filters.position.goalkeeper' },
  { value: 'defender', labelKey: 'filters.position.defender' },
  { value: 'midfielder', labelKey: 'filters.position.midfielder' },
  { value: 'forward', labelKey: 'filters.position.forward' },
] as const
// No Girls/Boys: player roles are adult-only (founder ruling 2026-09-25).
const CATEGORIES = [
  { value: 'Women', labelKey: 'filters.category.women' },
  { value: 'Men', labelKey: 'filters.category.men' },
  { value: 'Mixed', labelKey: 'filters.category.mixed' },
] as const

/**
 * Filters sheet (Figma Opportunities — Filters): Country (the ones with
 * results, with counts; founder 2026-12-11), Type, Position, Team, Package
 * (nine benefits), and the passport toggle (List item / Switch). Every
 * option is the shared Chip (selected = soft purple); live count on the button.
 */
export function OpportunityFiltersSheet({ open, onClose, value, onApply, countFor, passportHint, base, viewerIsEuEligible = false, ownTeam = null, flags, hideType = false }: OpportunityFiltersSheetProps) {
  const t = useOpportunitiesT()
  const [draft, setDraft] = useState<RoleFilters>(value)
  useEffect(() => { if (open) setDraft(value) }, [open, value])

  const togglePackage = (key: PackageFilterKey) =>
    setDraft((d) => ({ ...d, package: d.package.includes(key) ? d.package.filter((k) => k !== key) : [...d.package, key] }))

  const count = countFor(draft)
  // Countries with results under the other filters of the draft, most first.
  const countryOptions = (() => {
    if (!base) return []
    const list = countryCounts(applyRoleFilters(base, { ...draft, country: '' }, viewerIsEuEligible, ownTeam))
    if (draft.country && !list.some(([n]) => n.toLowerCase() === draft.country!.toLowerCase())) list.unshift([draft.country, 0])
    return list
  })()
  // Mixed is offered only while a mixed team has something open.
  const categories = CATEGORIES.filter((c) => c.value !== 'Mixed' || draft.gender === 'Mixed' || !base || base.some((v) => v.gender === 'Mixed'))

  return (
    <BottomSheet open={open} onClose={onClose} ariaLabel={t('filters.title')} initialFocus="panel">
      <div className="flex flex-col gap-[18px] px-5 pb-2 pt-1">
        <div className="flex items-center justify-between">
          <h2 className="text-title text-ink-1">{t('filters.title')}</h2>
          <button type="button" onClick={() => setDraft(EMPTY_ROLE_FILTERS)} className="-my-2 flex min-h-[44px] items-center text-row font-semibold text-hockia-primary">
            {t('filters.reset')}
          </button>
        </div>

        {countryOptions.length > 0 && (
          <section className="flex flex-col gap-2.5" data-testid="opportunity-filter-country">
            <h3 className="text-row font-semibold text-ink-1">{t('filters.countryHeading')}</h3>
            <div className="flex flex-wrap gap-2">
              <Chip label={t('filters.countryAny')} selected={!draft.country} onClick={() => setDraft((d) => ({ ...d, country: '' }))} />
              {countryOptions.map(([name, n]) => {
                const selected = (draft.country ?? '').toLowerCase() === name.toLowerCase()
                const flag = flags?.[name.trim().toLowerCase()]
                const label = `${flag ? `${flag} ` : ''}${countryLabel(name) || name}`
                return <Chip key={name} label={selected ? label : t('list.chipCount', { label, count: n })} selected={selected} onClick={() => setDraft((d) => ({ ...d, country: selected ? '' : name }))} />
              })}
            </div>
          </section>
        )}

        {!hideType && (
        <section className="flex flex-col gap-2.5">
          <h3 className="text-row font-semibold text-ink-1">{t('filters.type')}</h3>
          <div className="flex flex-wrap gap-2">
            <Chip label={t('filters.playerOpportunities')} selected={draft.type === 'player'} onClick={() => setDraft((d) => ({ ...d, type: d.type === 'player' ? 'all' : 'player' }))} />
            <Chip label={t('filters.coachOpportunities')} selected={draft.type === 'coach'} onClick={() => setDraft((d) => ({ ...d, type: d.type === 'coach' ? 'all' : 'coach', position: '', gender: '' }))} />
          </div>
        </section>
        )}

        {draft.type !== 'coach' && (
          <>
            <section className="flex flex-col gap-2.5">
              <h3 className="text-row font-semibold text-ink-1">{t('filters.positionHeading')}</h3>
              <div className="flex flex-wrap gap-2">
                {POSITIONS.map((p) => (
                  <Chip key={p.value || 'any'} label={t(p.labelKey)} selected={draft.position === p.value} onClick={() => setDraft((d) => ({ ...d, position: p.value }))} />
                ))}
              </div>
            </section>
            <section className="flex flex-col gap-2.5">
              <h3 className="text-row font-semibold text-ink-1">{t('filters.teamHeading')}</h3>
              <div className="flex flex-wrap gap-2">
                {categories.map((c) => (
                  <Chip key={c.value} label={t(c.labelKey)} selected={draft.gender === c.value} onClick={() => setDraft((d) => ({ ...d, gender: d.gender === c.value ? '' : c.value }))} />
                ))}
              </div>
            </section>
          </>
        )}

        <section className="flex flex-col gap-2.5">
          <h3 className="text-row font-semibold text-ink-1">{t('filters.packageHeading')}</h3>
          <div className="flex flex-wrap gap-2">
            {PACKAGE_FILTER_KEYS.map((key) => (
              <Chip key={key} label={PACKAGE_FILTER_LABELS[key]} selected={draft.package.includes(key)} onClick={() => togglePackage(key)} />
            ))}
          </div>
        </section>

        {passportHint && (
          <SwitchCardRow
            title={t('filters.passportsOnly')}
            description={passportHint(countFor({ ...draft, eligibleOnly: true }), countFor({ ...draft, eligibleOnly: false }))}
            checked={draft.eligibleOnly}
            onChange={() => setDraft((d) => ({ ...d, eligibleOnly: !d.eligibleOnly }))}
            testId="opportunity-filter-passports"
          />
        )}

        <div data-sheet-footer="" className="sticky bottom-0 -mx-5 -mb-2 border-t border-line bg-white px-5 pb-1 pt-3">
          <button
            type="button"
            onClick={() => { onApply(draft); onClose() }}
            className={buttonClassName({ variant: 'primary', size: 'large', radius: 'rounded-full', block: true })}
            data-testid="opportunity-filter-show"
          >
            {t('filters.show', { count })}
          </button>
        </div>
      </div>
    </BottomSheet>
  )
}
