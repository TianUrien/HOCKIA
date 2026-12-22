/**
 * Fault 66: a tab opens with what the member just saw.
 *  - Activity: the cards of the last visit are there at once; on the first
 *    visit they are drawn together, never one by one; forgotten on sign-out.
 *  - A crest already drawn in this session comes back with no fade.
 *  - At most one prompt above the club's list from the first frame.
 * (The club's list itself: clubRolesBack.test.tsx.)
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const src = vi.hoisted(() => ({
  steps: [] as Array<Record<string, unknown>>, stepsLoading: true,
  views: 0, visLoading: true, refsLoading: true,
}))
const step = (key: string) => ({ key, title: `Step ${key}`, subtitle: null, visual: { kind: 'icon', icon: 'user' }, to: '/x' })

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/auth', () => ({ useAuthStore: (pick: (s: unknown) => unknown) => pick({ profile: { id: 'club1', role: 'club' } }) }))
vi.mock('@/components/home/v1/useNextStep', () => ({ useNextStep: () => ({ steps: src.steps, loading: src.stepsLoading, run: vi.fn(), dismiss: vi.fn(), markDone: vi.fn() }) }))
vi.mock('@/hooks/useWeeklyVisibility', () => ({ useWeeklyVisibility: () => ({ loading: src.visLoading, visibility: src.visLoading ? null : { views_7d: src.views, viewers_by_role: {} } }) }))
vi.mock('@/hooks/useYourWeek', () => ({ useWeekViewers: () => ({ viewers: [], loading: false }) }))
vi.mock('@/hooks/useTrustedReferences', () => ({ useTrustedReferences: () => ({ acceptedReferences: [], loading: src.refsLoading }) }))
vi.mock('@/lib/pulseWeek', () => ({ referenceArrivedThisWeek: () => null }))
vi.mock('@/lib/trackDbEvent', () => ({ trackDbEvent: vi.fn() }))
vi.mock('@/lib/homeInstrumentation', () => ({ trackNextStepAction: vi.fn() }))

import { ActivityCards } from '@/components/pulse/ActivityCards'
import { OrgLogo } from '@/components/ui/OrgLogo'
import { forgetSessionMemory } from '@/lib/sessionMemory'

const cards = (onSettled?: () => void, phase?: 'waiting' | 'partial' | 'final') => <MemoryRouter><ActivityCards onSettled={onSettled} phase={phase} /></MemoryRouter>
const texts = () => screen.queryAllByText(/^(Step |\d+ profile view)/).map((n) => n.textContent)

describe('Activity cards', () => {
  beforeEach(() => { forgetSessionMemory(); Object.assign(src, { steps: [], stepsLoading: true, views: 0, visLoading: true, refsLoading: true }) })

  it('first visit: nothing until every source has answered, then all the cards together', () => {
    const settled = vi.fn()
    const view = render(cards(settled))
    expect(screen.queryByTestId('activity-cards')).toBeNull()
    // One source answers: its card must not appear alone and be pushed down later.
    Object.assign(src, { visLoading: false, views: 3 }); view.rerender(cards(settled))
    expect(screen.queryByTestId('activity-cards')).toBeNull()
    Object.assign(src, { stepsLoading: false, steps: [step('applicants')] }); view.rerender(cards(settled))
    expect(screen.queryByTestId('activity-cards')).toBeNull()
    expect(settled).not.toHaveBeenCalled()
    Object.assign(src, { refsLoading: false }); view.rerender(cards(settled))
    expect(texts()).toEqual(['Step applicants', '3 profile views'])
    expect(settled).toHaveBeenCalled()
  })

  it('a later visit opens with the last cards at once, in their order, and swaps them together', () => {
    Object.assign(src, { stepsLoading: false, visLoading: false, refsLoading: false, steps: [step('applicants')], views: 3 })
    render(cards()).unmount()
    // Back on the tab: every source is reading again.
    Object.assign(src, { stepsLoading: true, visLoading: true, refsLoading: true, steps: [], views: 0 })
    const settled = vi.fn()
    const view = render(cards(settled))
    expect(texts()).toEqual(['Step applicants', '3 profile views'])
    expect(settled).toHaveBeenCalled()
    // A source that answers early changes nothing on screen yet.
    Object.assign(src, { stepsLoading: false, steps: [step('available'), step('applicants')] }); view.rerender(cards(settled))
    expect(texts()).toEqual(['Step applicants', '3 profile views'])
    Object.assign(src, { visLoading: false, refsLoading: false, views: 3 }); view.rerender(cards(settled))
    expect(texts()).toEqual(['Step available', 'Step applicants', '3 profile views'])
  })

  it('one slow source does not hold the quick cards: what has answered at 800 ms, then one update', () => {
    // The club's roles have answered ("applicants waiting"); its scoped matches have not.
    Object.assign(src, { steps: [step('applicants')], stepsLoading: true, visLoading: false, views: 3, refsLoading: false })
    const settled = vi.fn()
    const view = render(cards(settled, 'waiting'))
    expect(texts()).toEqual([])
    view.rerender(cards(settled, 'partial'))
    expect(texts()).toEqual(['Step applicants', '3 profile views'])
    // Another card arrives while one source is still out: the picture is held.
    Object.assign(src, { steps: [step('available'), step('applicants')] }); view.rerender(cards(settled, 'partial'))
    expect(texts()).toEqual(['Step applicants', '3 profile views'])
    expect(settled).not.toHaveBeenCalled()
    // The last source answers: the host is told, and only then does the block change, once.
    Object.assign(src, { steps: [step('available'), step('applicants'), step('matches')], stepsLoading: false }); view.rerender(cards(settled, 'partial'))
    expect(settled).toHaveBeenCalled()
    expect(texts()).toEqual(['Step applicants', '3 profile views'])
    view.rerender(cards(settled, 'final'))
    expect(texts()).toEqual(['Step available', 'Step applicants', 'Step matches', '3 profile views'])
  })

  it('nothing had answered at 800 ms: no block, then the cards together', () => {
    const view = render(cards(undefined, 'partial'))
    expect(screen.queryByTestId('activity-cards')).toBeNull()
    Object.assign(src, { steps: [step('applicants')], stepsLoading: false, visLoading: false, refsLoading: false }); view.rerender(cards(undefined, 'final'))
    expect(texts()).toEqual(['Step applicants'])
  })

  it('nothing to show leaves no block, and a sign-out forgets the cards', () => {
    Object.assign(src, { stepsLoading: false, visLoading: false, refsLoading: false, steps: [step('applicants')] })
    render(cards()).unmount()
    forgetSessionMemory()
    Object.assign(src, { stepsLoading: true, visLoading: true, refsLoading: true, steps: [] })
    const view = render(cards())
    expect(screen.queryByTestId('activity-cards')).toBeNull()
    Object.assign(src, { stepsLoading: false, visLoading: false, refsLoading: false }); view.rerender(cards())
    expect(screen.queryByTestId('activity-cards')).toBeNull()
  })
})

describe('a crest already drawn in this session', () => {
  it('fades in the first time and comes back with no placeholder and no fade', () => {
    const first = render(<OrgLogo src="https://cdn.test/crest-a.png" alt="Crest" />)
    const img = screen.getByAltText('Crest')
    expect(first.container.querySelector('[data-org-logo]')!.getAttribute('data-org-logo')).toBe('loading')
    expect(img.className).toContain('transition-opacity')
    expect(img.className).toContain('opacity-0')
    fireEvent.load(img)
    // Still the first time: the fade is what the member sees.
    expect(img.className).toContain('transition-opacity')
    expect(img.className).toContain('opacity-100')
    first.unmount()

    const again = render(<OrgLogo src="https://cdn.test/crest-a.png" alt="Crest" />)
    const back = screen.getByAltText('Crest')
    expect(again.container.querySelector('[data-org-logo]')!.getAttribute('data-org-logo')).toBe('ready')
    expect(back.className).not.toContain('transition-opacity')
    expect(back.className).toContain('opacity-100')
    expect(again.container.querySelector('.animate-pulse')).toBeNull()
  })

  it('another image still starts from its placeholder', () => {
    const view = render(<OrgLogo src="https://cdn.test/crest-b.png" alt="Other" />)
    expect(view.container.querySelector('[data-org-logo]')!.getAttribute('data-org-logo')).toBe('loading')
  })
})

describe('the prompts above the club list', () => {
  it('the first prompt reports itself before the frame is painted, so the next never shows under it', () => {
    const prompt = readFileSync(resolve(__dirname, '../components/club/StillOpenPrompt.tsx'), 'utf8')
    expect(prompt).toContain('useLayoutEffect(() => { onShowing?.(showing) }, [showing, onShowing])')
    expect(prompt).not.toContain('useEffect(() => { onShowing?.(showing) }')
  })
})
