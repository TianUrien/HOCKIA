import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { SECTIONS, answersCard, sectionOf, type TodayData } from '@/features/admin/lib/portal'
import {
  answersNote, goalsSummary, publishersGoal, publishersNote, rateBars, returnNote, signingsGoal, signingsNote,
  answersGoal, type GoalsData, type MonthRate,
} from '@/features/admin/lib/goals'

const getToday = vi.fn()
const getGoals = vi.fn()
vi.mock('@/features/admin/api/portalApi', () => ({ getToday: () => getToday(), getGoals: () => getGoals() }))
vi.mock('@/features/admin/api/costsApi', () => ({ getCosts: () => Promise.resolve({ today: '2026-12-24', costs: [], limits: [], moves: null, emails: null, active: null, confirmed_on: null }) }))
vi.mock('@/features/admin/api/campaignsApi', () => ({ getCampaignAlert: () => Promise.resolve({ read_at: '2026-12-24T20:00:00Z', waiting: 0, oldest: null }) }))
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
import { AdminGoals } from '@/features/admin/pages/AdminGoals'
import { AdminOverview } from '@/features/admin/pages/AdminOverview'

const TODAY: TodayData = {
  read_at: '2026-12-24T20:00:00Z', today: '2026-12-24', attention: null, growth: null, numbers: null,
  answers: { goal: 60, sent: 191, answered: 79, applicants_30d: 0, applicants_30d_unanswered: 0, waiting: 654, top_publishers: { publishers: 8, waiting: 453 } },
  signings: { goal: 10, confirmed: 0, accepted_unconfirmed: 3 },
  return: { goal: 40, month: '2026-11-01', measurable: 64, returned: 24, month_complete: false, pending_month: '2026-12-01', pending_joined: 513, pending_from: '2027-01-28', members: 940 },
}
const m = (month: string, hits: number, cases: number, complete = true): MonthRate => ({ month: `2026-${month}-01`, hits, cases, complete })
const GOALS: GoalsData = {
  today: '2026-12-24',
  path: { applications: 1192, shortlisted: 115, offers_accepted: 3, signed: 0, countries: 0 },
  answers: [m('07', 5, 23), m('08', 7, 27), m('09', 6, 44), m('10', 31, 55), m('11', 64, 162), m('12', 23, 46, false)],
  return: [m('07', 10, 39), m('08', 14, 28), m('09', 20, 28), m('10', 21, 49), m('11', 26, 68, false)],
  publishers: { goal: 20, twice: 7, once: 37, months: [['07', 4], ['08', 6], ['09', 2], ['10', 2], ['11', 6], ['12', 24]].map(([k, v]) => ({ month: `2026-${k}-01`, n: v as number })) },
}
const page = () => render(<MemoryRouter><AdminGoals /></MemoryRouter>)
beforeEach(() => { getToday.mockReset().mockResolvedValue(TODAY); getGoals.mockReset().mockResolvedValue(GOALS) })

describe('Objetivos rules', () => {
  it('ten signings are not enough in fewer than three countries', () => {
    const s = { goal: 10, confirmed: 10, accepted_unconfirmed: 0 }
    expect(signingsGoal(s, 2)).toMatchObject({ verdict: 'yellow', left: 'Falta 1 país' })
    expect(signingsGoal(s, 1)).toMatchObject({ verdict: 'yellow', left: 'Faltan 2 países' })
    expect(signingsGoal(s, 3)).toMatchObject({ verdict: 'green', left: 'Meta alcanzada' })
    expect(signingsGoal(s, null)).toMatchObject({ verdict: null, left: null })
    expect(signingsGoal({ ...s, confirmed: 9 }, 3)).toMatchObject({ verdict: 'yellow', left: 'Falta 1' })
  })
  it('exactly three quarters is close; what is left never goes below zero', () => {
    const p = { goal: 20, once: 0, months: [] }
    expect(publishersGoal({ ...p, twice: 15 }).verdict).toBe('yellow')
    expect(publishersGoal({ ...p, twice: 14 }).verdict).toBe('red')
    expect(publishersGoal({ ...p, twice: 23 })).toMatchObject({ verdict: 'green', left: 'Meta alcanzada' })
  })
  it('under 30 cases there is no rate and no verdict', () => {
    expect(answersGoal({ ...TODAY.answers!, sent: 29, answered: 12 })).toMatchObject({ value: null, unit: '12 de 29', verdict: null, left: null })
  })
  it('a chart goes back month by month from the latest with 30 cases and stops at the first with fewer', () => {
    expect(rateBars(GOALS.answers!, 60).map((b) => [b.month.slice(5, 7), b.value, b.tone, b.complete])).toEqual([
      ['09', 14, 'red', true], ['10', 56, 'yellow', true], ['11', 40, 'red', true], ['12', 50, 'yellow', false]])
    expect(rateBars(GOALS.return!, 40).map((b) => b.month.slice(5, 7))).toEqual(['10', '11'])
    // A new month with few cases waits; a missing month ends the run.
    expect(rateBars([m('09', 20, 40), m('11', 20, 40), m('12', 1, 5, false)], 40).map((b) => b.month.slice(5, 7))).toEqual(['11'])
    expect(rateBars([], 40)).toEqual([])
    expect(rateBars([{ month: '2026-12-01', hits: 15, cases: 30, complete: true }, { month: '2027-01-01', hits: 15, cases: 30, complete: true }], 40)).toHaveLength(2)
  })
  it('the notes hide what a live number would make false', () => {
    expect(answersNote(rateBars(GOALS.answers!, 60))).toBe('* Diciembre no está completo.')
    expect(returnNote(rateBars(GOALS.return!, 40), TODAY.return)).toBe('* Noviembre no está completo. Diciembre se podrá medir desde el 28 de enero.')
    const p = GOALS.publishers!
    expect(publishersNote(p)).toContain('Hay 37 que publicaron en un solo mes: si 13 vuelven')
    expect(publishersNote({ ...p, once: 12 })).toBe('* Hasta hoy.')
    expect(publishersNote({ ...p, twice: 20 })).toBe('* Hasta hoy.')
    expect(signingsNote(0)).toBeNull()
  })
  it('says how the goals stand', () => {
    expect(goalsSummary(['red', 'red', 'yellow', 'red'])).toBe('Antes del 31 de marzo. 1 está cerca y 3 están lejos.')
    expect(goalsSummary(['green', null, 'green', 'red'])).toBe('Antes del 31 de marzo. 2 están cumplidos, 1 está lejos y 1 no se puede medir.')
  })
})

describe('Objetivos page', () => {
  it('shows the four goals, with the same number as Hoy', async () => {
    page()
    const card = (await screen.findByRole('heading', { name: 'Postulaciones respondidas en 14 días' })).closest('section')!
    expect(within(card).getByText('41%')).toBeInTheDocument()
    expect(answersCard(TODAY.answers!).value).toBe(41)
    expect(within(card).getByText('Faltan 19 puntos')).toBeInTheDocument()
    expect(within(card).getByText(/octubre/i, { selector: 'li' })).toHaveTextContent('octubre: 56% (31 de 55)')
    // Nobody pays for now (founder, 2026-12-28): no payment goals.
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(4)
    expect(screen.queryByText(/plan pago|pagan una prueba|No empezó/)).toBeNull()
    const line = within(card).getByTestId('bar-detail')
    expect(line).toBeEmptyDOMElement()
    fireEvent.click(within(card).getByText('56%'))
    expect(line).toHaveTextContent('Octubre: 31 de 55')
    fireEvent.click(within(card).getByRole('button', { name: /^Explicación de/ }))
    expect(await screen.findByText('Hoy: 41%. Meta: 60%')).toBeInTheDocument()
    expect(screen.getByText(/8 tienen 453 de las 654 postulaciones en espera/)).toBeInTheDocument()
  })
  it('one failed read leaves the rest working, and is never a zero', async () => {
    getGoals.mockRejectedValue(new Error('down'))
    page()
    const answers = (await screen.findByRole('heading', { name: 'Postulaciones respondidas en 14 días' })).closest('section')!
    expect(within(answers).getByText('41%')).toBeInTheDocument()
    expect(within(answers).getByText(/No se pudo calcular/)).toBeInTheDocument()
    expect(screen.getByText('Clubes y entrenadores que vuelven a publicar').closest('section')).toHaveTextContent('No se pudo calcular')
  })
  it('with nothing read it offers to try again', async () => {
    getToday.mockRejectedValue(new Error('down')); getGoals.mockRejectedValue(new Error('down'))
    page()
    fireEvent.click(await screen.findByRole('button', { name: 'Probar de nuevo' }))
    expect(getGoals).toHaveBeenCalledTimes(2)
  })
  it('Hoy opens the same explanation', async () => {
    render(<MemoryRouter><AdminOverview /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: 'Explicación de Jugadores que ficharon por un club' }))
    expect(await screen.findByText('Que Hockia logra fichajes reales, y no solo visitas o mensajes.')).toBeInTheDocument()
  })
  it('has its own address in the menu', () => {
    expect(SECTIONS.find((s) => s.key === 'objetivos')?.to).toBe('/admin/goals')
    expect(sectionOf('/admin/goals', '')).toBe('objetivos')
  })
})
