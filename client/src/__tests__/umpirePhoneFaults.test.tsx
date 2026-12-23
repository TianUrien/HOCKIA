/**
 * Umpire faults from the iPhone check of 1.3.30 (31, 33, 34, 35).
 */
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ role: 'player', viewers: { viewers: [] as unknown[], loading: false, failed: false } }))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/components', () => ({ EditProfileModal: () => null }))
vi.mock('@/lib/auth', () => ({ useAuthStore: (pick: (s: unknown) => unknown) => pick({ profile: { id: 'me', role: h.role } }) }))
vi.mock('@/components/home/v1/useNextStep', () => ({
  useNextStep: () => ({ steps: [], loading: false, run: vi.fn(), dismiss: vi.fn(), markDone: vi.fn() }),
}))
vi.mock('@/hooks/useWeeklyVisibility', () => ({ useWeeklyVisibility: () => ({ visibility: { views_7d: 10, by_role: {} } }) }))
vi.mock('@/hooks/useYourWeek', () => ({ useWeekViewers: () => h.viewers }))
vi.mock('@/hooks/useTrustedReferences', () => ({ useTrustedReferences: () => ({ acceptedReferences: [] }) }))
vi.mock('@/lib/pulseWeek', () => ({ referenceArrivedThisWeek: () => null }))
vi.mock('@/lib/trackDbEvent', () => ({ trackDbEvent: vi.fn() }))
vi.mock('@/lib/homeInstrumentation', () => ({ trackNextStepAction: vi.fn() }))

import { ActivityCards } from '@/components/pulse/ActivityCards'
import { useEditProfileScreen } from '@/components/profile/mobile/useEditProfileScreen'
import { ADD_MATCH_ROUTE, NEXT_STEP_COPY } from '@/lib/profileV2'
import enOpp from '@/locales/en/opportunities.json'
import esOpp from '@/locales/es/opportunities.json'
import enClub from '@/locales/en/club.json'
import esClub from '@/locales/es/club.json'

describe('fault 31: the match step opens the editor', () => {
  it('routes to Matches officiated with the editor open', () => {
    expect(ADD_MATCH_ROUTE).toBe('/dashboard/profile?tab=officiating&add=match')
    expect(NEXT_STEP_COPY.appointments.action).toEqual({ kind: 'route', to: ADD_MATCH_ROUTE })
  })
})

describe('fault 33: profile views with no names says so', () => {
  beforeEach(() => { h.role = 'player'; h.viewers = { viewers: [], loading: false, failed: false } })
  const open = async () => {
    render(<MemoryRouter><ActivityCards /></MemoryRouter>)
    await userEvent.click(screen.getByRole('button', { expanded: false }))
  }

  it('player: one line when there are no names', async () => {
    await open()
    expect(screen.getByTestId('activity-views-empty')).toHaveTextContent('No names to show this week.')
    expect(screen.getByText('This week. Names shown when visible')).toBeInTheDocument()
  })

  it('says nothing while the names are still loading', async () => {
    h.viewers = { viewers: [], loading: true, failed: false }
    await open()
    expect(screen.queryByTestId('activity-views-empty')).toBeNull()
  })

  it('says nothing after a failed read: that is not "no names"', async () => {
    h.viewers = { viewers: [], loading: false, failed: true }
    await open()
    expect(screen.queryByTestId('activity-views-empty')).toBeNull()
  })

  it('umpire: names are never read, so the card is plain content with no promise of names', () => {
    h.role = 'umpire'
    render(<MemoryRouter><ActivityCards /></MemoryRouter>)
    const card = screen.getByTestId('activity-views-plain')
    expect(card).toHaveTextContent('10 profile views')
    expect(card).toHaveTextContent('This week')
    expect(screen.queryByText(/Names shown/)).toBeNull()
    expect(screen.queryByRole('button', { expanded: false })).toBeNull()
    expect(screen.queryByTestId('activity-views-empty')).toBeNull()
  })
})

describe('fault 34: the umpire note says what is true today', () => {
  it('has the agreed words in both languages, in the list and on the opportunity', () => {
    expect(enOpp.list.umpireTitle).toBe('For players and coaches')
    expect(enOpp.list.umpireBody).toBe("You can look at these opportunities, but umpires can't apply to them.")
    expect(esOpp.list.umpireTitle).toBe('Para quienes juegan y entrenan')
    expect(esOpp.list.umpireBody).toBe('Puedes ver estas oportunidades, pero con un perfil de arbitraje no puedes postularte.')
    expect(enClub.roleViewerGate.umpireBrowse).toBe(enOpp.list.umpireBody)
    expect(esClub.roleViewerGate.umpireBrowse).toBe(esOpp.list.umpireBody)
  })
})

describe('fault 35: the form opens with the group heading in view', () => {
  const at = (el: Element, top: number) => { el.getBoundingClientRect = () => ({ top } as DOMRect) }
  function layer() {
    const root = document.createElement('div')
    root.innerHTML = `
      <div data-form-bar></div>
      <section id="g"><h2>Umpiring</h2><div>
        <div data-field="level"></div><div data-field="federation"></div><div data-field="category"></div>
      </div></section>`
    Object.defineProperty(root.querySelector('[data-form-bar]'), 'offsetHeight', { value: 56 })
    at(root, 0); at(root.querySelector('#g')!, 300)
    at(root.querySelector('[data-field="level"]')!, 330)
    at(root.querySelector('[data-field="federation"]')!, 420)
    at(root.querySelector('[data-field="category"]')!, 700)
    return root
  }
  function Probe({ field, out }: { field: 'level' | 'federation' | 'category' | null; out: (n: number) => void }) {
    const s = useEditProfileScreen({ open: true, role: 'umpire', field, onClose: () => {} })
    out(s!.openAt!(layer()))
    return null
  }
  const openAt = (field: 'level' | 'federation' | 'category' | null) => {
    let n = -1
    render(<Probe field={field} out={(v) => { n = v }} />)
    return n
  }

  it('level, the first of its group, opens at the heading', () => {
    expect(openAt('level')).toBe(300 - 56 - 16)
  })
  it('federation and category open at their own label', () => {
    expect(openAt('federation')).toBe(420 - 56 - 16)
    expect(openAt('category')).toBe(700 - 56 - 16)
  })
  it('no field opens at the top', () => {
    expect(openAt(null)).toBe(0)
  })
})
