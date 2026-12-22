/**
 * Player alignment round 1 — Opportunities (Figma 313:1417 / 313:2177):
 * Card / Role Open | Applied, the package items, the quick chips (incl.
 * "No EU passport needed" = eu_passport_required false), and the detail's
 * Muted 48 message button + Primary / Tonal action.
 */
import { fireEvent, render, screen, within } from '@testing-library/react'
import { InfoIcon } from '@/components/icons/HockiaIcons'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import type { Vacancy } from '@/lib/supabase'
import { RoleCard } from '@/components/opportunities/RoleCard'
import { packageNotListed, rolePackageItems } from '@/lib/opportunityCopy'
import { EMPTY_ROLE_FILTERS, applyRoleFilters, isQuickChipOn, toggleQuickChip } from '@/lib/opportunityFilters'

const vac = (p: Partial<Vacancy> = {}) => ({
  id: 'v1', club_id: 'c1', title: 'Forward', opportunity_type: 'player', position: 'forward', gender: 'Women',
  location_city: 'Bologna', location_country: 'Italy', start_date: '2026-09-16', duration_text: '3 months',
  created_at: new Date().toISOString(), application_deadline: null, compensation: null, benefits: ['housing', 'flights'],
  eu_passport_required: false, specialist_skills_wanted: [], status: 'open', ...p,
}) as unknown as Vacancy

const card = (applied: boolean, p: Partial<Vacancy> = {}, onOpen = vi.fn()) =>
  render(<RoleCard vacancy={vac(p)} clubName="Hockey Team Bologna" clubLogo={null} publisherRole="club" countryFlag="🇮🇹" league="Serie A1" applied={applied} onOpen={onOpen} />)

describe('Card / Role', () => {
  it('has no button inside: the whole card is one tap target named by the opportunity title', () => {
    const onOpen = vi.fn()
    card(false, {}, onOpen)
    const buttons = screen.getAllByRole('button')
    expect(buttons).toHaveLength(1)
    expect(buttons[0]).toHaveAccessibleName('Forward at Hockey Team Bologna')
    expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull()
    expect(buttons[0].querySelector('a, button')).toBeNull()
    fireEvent.click(buttons[0])
    expect(onOpen).toHaveBeenCalled()
    expect(screen.queryByTestId('role-card-applied')).toBeNull()
  })
  it('Applied: the footer status reads "Applied", in quiet grey, and there is no Tonal button', () => {
    card(true)
    expect(screen.getByTestId('role-card')).toHaveAttribute('data-status', 'applied')
    expect(screen.queryByRole('button', { name: /^Applied$/ })).toBeNull()
    const status = screen.getByTestId('role-card-applied')
    expect(status).toHaveTextContent('Applied')
    expect(status.className).toContain('text-ink-2')
    expect(status.className).toContain('shrink-0')
    expect(status.className).not.toMatch(/brand|hockia|amber|warning/)
    expect(screen.getAllByRole('button')).toHaveLength(1)
  })
  it('coach roles get the position + the team tag in its category colour too', () => {
    card(false, { opportunity_type: 'coach', position: 'head_coach', gender: 'Men', title: 'Head coach wanted' } as Partial<Vacancy>)
    expect(screen.getByTestId('category-tag')).toHaveTextContent("Men's")
    expect(screen.getByTestId('category-tag').className).toContain('bg-category-men-soft')
    expect(screen.queryByText("Head coach · Men's")).toBeNull()
  })
  it('shows "Club, flag city", the league on its own line, a category-coloured team tag and the closing status', () => {
    // Listed more than 7 days ago: within 7 days the footer says "New" (fault 53, 2026-12-22).
    card(false, { application_deadline: '2027-02-13', created_at: new Date(Date.now() - 10 * 86_400_000).toISOString() })
    expect(screen.getByTestId('role-card-subline')).toHaveTextContent(/^Hockey Team Bologna, 🇮🇹 Bologna$/)
    expect(screen.getByTestId('role-card-league')).toHaveTextContent(/^Serie A1$/)
    expect(screen.getByTestId('category-tag').className).toMatch(/bg-category-(women|men|mixed)-soft/)
    expect(screen.getByTestId('role-card-apply-by').textContent).toBe('Closes 13 Feb')
  })
  it('EU passport never colours the card amber; it is a detail fact, not a card chip', () => {
    card(false, { eu_passport_required: true })
    const cardEl = screen.getByTestId('role-card')
    expect(cardEl.innerHTML).not.toMatch(/b45309|amber|warning/)
    expect(within(cardEl).queryByText('EU passport')).toBeNull()
  })
})

describe('rolePackageItems', () => {
  it('pay first, then benefits, skills, requirement; at most six with the requirement kept', () => {
    const items = rolePackageItems({ compensation: 'paid', benefits: ['housing', 'flights', 'job', 'car', 'visa', 'equipment'], eu_passport_required: true, specialist_skills_wanted: ['drag_flicker'] })
    expect(items).toHaveLength(6)
    expect(items[0]).toMatchObject({ key: 'paid', type: 'benefit' })
    expect(items[5]).toMatchObject({ key: 'eu-passport', type: 'requirement' })
  })
  it('skills use the soft brand tile', () => {
    const [skill] = rolePackageItems({ compensation: null, benefits: [], eu_passport_required: false, specialist_skills_wanted: ['drag_flicker'] })
    expect(skill).toMatchObject({ type: 'skill', label: 'Drag flicker', tileClass: 'bg-hockia-soft text-hockia-primary' })
  })
  it('notes use the Hockia Info icon on a surface-muted tile; real items keep their own icon', () => {
    const [note] = rolePackageItems({ compensation: null, benefits: [], eu_passport_required: false })
    expect(note.tileClass).toContain('bg-surface-muted')
    expect(note.icon).toBe(InfoIcon)
    const { container } = render(<note.icon />)
    expect(container.querySelector('svg')).not.toBeNull()
  })
  it('notes: "Paid or unpaid", and "Package not listed · ask the club" when nothing is listed', () => {
    expect(rolePackageItems({ compensation: 'either', benefits: [], eu_passport_required: false })[0]).toMatchObject({ type: 'note', label: 'Paid or unpaid' })
    expect(rolePackageItems({ compensation: null, benefits: [], eu_passport_required: false })).toEqual([expect.objectContaining({ type: 'note', label: packageNotListed() })])
  })
})

describe('quick chips', () => {
  const list = [vac({ id: 'eu', eu_passport_required: true }), vac({ id: 'open', eu_passport_required: false }), vac({ id: 'men', gender: 'Men', eu_passport_required: false })]
  it('"No EU passport needed" keeps only roles with eu_passport_required = false', () => {
    const f = toggleQuickChip(EMPTY_ROLE_FILTERS, 'no-eu-passport')
    expect(isQuickChipOn(f, 'no-eu-passport')).toBe(true)
    expect(applyRoleFilters(list, f, true).map((v) => v.id)).toEqual(['open', 'men'])
  })
  it('All is selected until a chip is on, and clears the chips', () => {
    expect(isQuickChipOn(EMPTY_ROLE_FILTERS, 'all')).toBe(true)
    const f = toggleQuickChip(toggleQuickChip(EMPTY_ROLE_FILTERS, 'women'), 'housing')
    expect(isQuickChipOn(f, 'all')).toBe(false)
    expect(applyRoleFilters(list, f, true).map((v) => v.id)).toEqual(['eu', 'open'])
    const cleared = toggleQuickChip(f, 'all')
    expect(isQuickChipOn(cleared, 'all')).toBe(true)
    expect(cleared.package).toEqual([])
  })
  it("Women's and Men's map onto the sheet's gender filter (one at a time)", () => {
    const f = toggleQuickChip(toggleQuickChip(EMPTY_ROLE_FILTERS, 'women'), 'men')
    expect(f.gender).toBe('Men')
    expect(applyRoleFilters(list, f, true).map((v) => v.id)).toEqual(['men'])
  })
})

vi.mock('@/lib/supabase', () => ({ supabase: { from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) }) }) } }))
vi.mock('@/lib/auth', () => ({ useAuthStore: (sel?: (s: unknown) => unknown) => { const s = { user: { id: 'p1' }, profile: { id: 'p1', role: 'player' } }; return sel ? sel(s) : s } }))
vi.mock('@/hooks/useCountries', () => ({ useCountries: () => ({ countries: [] }) }))
vi.mock('@/components/safety/useReportAction', () => ({ useReportAction: () => ({ item: { key: 'report' }, sheet: null }) }))

import { OpportunityDetailMobile } from '@/components/opportunities/OpportunityDetailMobile'

describe('Opportunity detail bottom bar', () => {
  const detail = (hasApplied: boolean) => render(
    <MemoryRouter>
      <OpportunityDetailMobile vacancy={vac()} clubName="Bologna" clubLogo={null} clubId="c1" publisherRole="club" countryFlag={null} league={null}
        hasApplied={hasApplied} applicationStatus={hasApplied ? 'pending' : null} canApply isPublisher={false} onApply={() => {}} onMessage={() => {}} />
    </MemoryRouter>,
  )
  it('open: 52 pt outlined message button + Primary Apply in a glass bar', () => {
    detail(false)
    const msg = screen.getByRole('button', { name: 'Message club' })
    expect(msg.className).toContain('h-[52px]')
    expect(msg.className).toContain('border-line')
    expect(screen.getByTestId('role-apply').className).toContain('bg-hockia-primary')
    expect(screen.getByTestId('role-action-bar').className).toContain('backdrop-blur')
    expect(screen.getByText('Compensation not stated')).toBeInTheDocument()
    expect(screen.getByText('Ask the club when you apply')).toBeInTheDocument()
  })
  it('applied: Muted message + Tonal Applied with a check', () => {
    detail(true)
    expect(screen.getByRole('button', { name: 'Message club' })).toBeInTheDocument()
    const applied = screen.getByTestId('applied-state')
    expect(applied.className).toContain('bg-hockia-soft')
    expect(applied).toHaveTextContent('Applied')
  })
})
