import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const h = vi.hoisted(() => ({ summary: vi.fn(), today: vi.fn(), goals: vi.fn() }))
vi.mock('@/features/admin/api/portalApi', () => ({ getOpportunitiesSummary: h.summary, getToday: h.today, getGoals: h.goals }))

import { AdminOpportunitiesSummary } from '@/features/admin/pages/AdminOpportunitiesSummary'
import { answersSection, lastVisit, openLine, pathCard, supplyCard, waitingCard, waitingTone, type OpportunitiesData, type WaitingRow } from '@/features/admin/lib/opportunitiesPage'
import { sectionOf } from '@/features/admin/lib/portal'

const READ = '2026-12-26T12:00:00Z'
const at = (days: number) => new Date(Date.parse(READ) + days * 86_400_000).toISOString()
const row = (over: Partial<WaitingRow> = {}): WaitingRow => ({ id: 'c1', name: 'Club Ejemplo', waiting: 5, oldest_at: at(-2), expires_at: at(12), last_visit: '2026-12-25', push: false, ...over })
const DATA: OpportunitiesData = {
  read_at: READ, today: '2026-12-26', open: { roles: 68, publishers: 36 },
  path: { opened: 790, viewed: 633, applied: 241, answered: 155, shortlisted: 89, accepted: 2 },
  path_before: { opened: 184, viewed: 143, applied: 50, answered: 32, shortlisted: 7, accepted: 1 },
  answers_before: { sent: 69, answered: 40 },
  waiting: { total: 100, rows: [row({ id: 'a', name: 'Club Uno', waiting: 60, oldest_at: at(-11), expires_at: at(3) }), row({ id: 'b', name: 'Club Dos', waiting: 20, oldest_at: at(-6), expires_at: at(8) }), row({ id: 'c', name: 'Club Tres', waiting: 20, last_visit: null })] },
  supply: { roles: 68, applications: 1020, groups: [{ group: 'men', roles: 24, applications: 600 }, { group: 'women', roles: 30, applications: 270 }, { group: 'mixed', roles: 0, applications: 0 }, { group: 'goalkeepers', roles: 8, applications: 40 }] },
  push: { goal: 60, on: { publishers: 11, sent: 100, answered: 72 }, off: { publishers: 34, sent: 200, answered: 44 } },
}
const ANSWERS = { goal: 60, sent: 190, answered: 78, applicants_30d: 241, applicants_30d_unanswered: 86, waiting: 100, top_publishers: null }
const TODAY = { signings: { goal: 10, confirmed: 0, accepted_unconfirmed: 2 }, answers: { ...ANSWERS, top_publishers: { publishers: 2, waiting: 80 } } }

describe('the path of a person', () => {
  it('each step over the one before, against the month before; the club has no colour', () => {
    const card = pathCard(DATA.path!, DATA.path_before)
    expect(card.title).toBe('De 89 personas preseleccionadas, 2 aceptaron una oferta en Hockia')
    expect(card.rows.map((x) => [x.n, x.share.text, x.share.tone, x.share.before])).toEqual([
      [633, '80%', 'green', '78%'], [241, '38%', 'green', '35%'], [155, '64%', null, '64%'], [89, '57%', null, '22%'], [2, '2%', null, '1 de 7']])
    expect(card.unknown).toContain('por fuera de Hockia')
  })
  it('the title is the step where most stay behind, with 30 or more before it', () => {
    expect(pathCard({ ...DATA.path!, shortlisted: 29, accepted: 0 }, null).title).toBe('El 19% de los que reciben respuesta queda preseleccionado')
    expect(pathCard({ opened: 100, viewed: 90, applied: 20, answered: 1, shortlisted: 0, accepted: 0 }, null)).toMatchObject({ title: 'El 22% de los que miran una oportunidad se postula', unknown: null })
    expect(pathCard({ opened: 0, viewed: 0, applied: 0, answered: 0, shortlisted: 0, accepted: 0 }, null)).toMatchObject({ title: 'Todavía son muy pocas personas para medir', few: true })
    expect(pathCard({ ...DATA.path!, accepted: 0 }, null).title).toBe('De 89 personas preseleccionadas, ninguna aceptó una oferta en Hockia')
  })
  it('a month before under 30: shown as it is, no colour', () => {
    expect(pathCard(DATA.path!, { opened: 20, viewed: 14, applied: 0, answered: 0, shortlisted: 0, accepted: 0 }).rows.slice(0, 3).map((x) => [x.share.tone, x.share.before])).toEqual([[null, '14 de 20'], [null, '0 de 14'], [null, null]])
  })
})

describe('who has people waiting', () => {
  it('red from 3 days left, yellow from 4 days waiting', () => {
    expect(waitingTone(row({ expires_at: at(3) }), READ)).toBe('red')
    expect(waitingTone(row({ expires_at: at(3.01), oldest_at: at(-4) }), READ)).toBe('yellow')
    expect(waitingTone(row({ oldest_at: at(-3.9) }), READ)).toBe('green')
    expect(waitingTone(row({ expires_at: null, oldest_at: at(-20) }), READ)).toBe('yellow')
  })
  it('names the group Hoy names, and only says what holds', () => {
    const card = waitingCard(DATA.waiting!, { publishers: 2, waiting: 80 }, READ)
    expect(card.title).toBe('2 clubes y entrenadores juntan el 80% de las postulaciones en espera')
    expect(card.detail).toBe('80 de 100.')
    expect(waitingCard({ total: 20, rows: DATA.waiting!.rows }, { publishers: 2, waiting: 16 }, READ)).toMatchObject({ title: '2 clubes y entrenadores juntan 16 de las 20 postulaciones en espera', detail: null })
    expect(card.first.map((r) => r.id)).toEqual(['a', 'b'])
    expect(card.rest).toBe(1)
    expect(card.todo).toBe('escribirle primero al que está en rojo. Ninguno de los 2 tiene activadas las notificaciones.')
    expect(waitingCard({ total: 5, rows: [row({ push: true })] }, null, READ)).toMatchObject({ title: 'Hay 5 postulaciones en espera', detail: null, todo: null, rest: 0 })
    expect(waitingCard({ total: 0, rows: [] }, null, READ)).toMatchObject({ title: 'Nadie espera una respuesta', todo: null })
  })
  it('dates a visit', () => {
    expect([lastVisit('2026-12-26', '2026-12-26'), lastVisit('2026-12-25', '2026-12-26'), lastVisit('2026-12-13', '2026-12-26'), lastVisit('2026-03-01', '2026-12-26'), lastVisit(null, '2026-12-26')])
      .toEqual(['Hoy', 'Ayer', 'Hace 13 días', 'El 1 de marzo', 'Sin visitas'])
  })
})

describe('what is missing', () => {
  it('compares each group with the average of all', () => {
    const card = supplyCard(DATA.supply!)
    expect(card.average).toBe(15)
    expect(card.rows.map((x) => [x.label, x.each, x.tone])).toEqual([['Jugadores de campo', 25, 'green'], ['Jugadoras de campo', 9, 'red'], ['Arqueros y arqueras', 5, 'red']])
    expect(card.title).toBe('Las jugadoras de campo tienen el 44% de las oportunidades y reciben el 26% de las postulaciones')
    expect(card.chip).toBe('Faltan jugadoras')
    expect(card.todo).toBe('buscar jugadoras, arqueros y arqueras. Hay 30 oportunidades para jugadoras de campo y 8 para el arco.')
  })
  it('under 30 open: the words without shares; mixed teams are never what is missing', () => {
    expect(supplyCard({ roles: 12, applications: 120, groups: [{ group: 'men', roles: 6, applications: 100 }, { group: 'women', roles: 4, applications: 12 }, { group: 'mixed', roles: 2, applications: 8 }] })).toMatchObject({ title: 'Faltan jugadoras', chip: 'Faltan jugadoras' })
    expect(supplyCard({ roles: 40, applications: 400, groups: [{ group: 'men', roles: 30, applications: 390 }, { group: 'mixed', roles: 10, applications: 10 }] })).toMatchObject({ chip: null, todo: null })
  })
  it('fewer than 2 open: grey, and never called missing', () => {
    const card = supplyCard({ roles: 21, applications: 210, groups: [{ group: 'men', roles: 20, applications: 210 }, { group: 'goalkeepers', roles: 1, applications: 0 }] })
    expect(card.rows[1].tone).toBeNull()
    expect(card).toMatchObject({ title: 'Ningún grupo está muy por debajo del promedio', todo: null })
    expect(supplyCard({ roles: 0, applications: 0, groups: [] })).toMatchObject({ average: null, title: 'No hay oportunidades abiertas para jugadores' })
  })
})

describe('answers in 14 days', () => {
  it('Hoy\'s number, the month before and the two groups', () => {
    const card = answersSection(ANSWERS, DATA.answers_before, { goal: 60, on: { publishers: 3, sent: 17, answered: 17 }, off: { publishers: 15, sent: 173, answered: 61 } })
    expect(card).toEqual({ title: 'Los clubes responden el 41% de las postulaciones', detail: '78 de 190. El mes anterior: 58%.', caution: 'son 3 clubes y entrenadores contra 15. Es una pista, no una prueba.',
      rows: [{ label: 'Con notificaciones activadas', text: '17 de 17' }, { label: 'Sin notificaciones', text: '35%' }] })
  })
  it('few cases, no month before, no groups', () => {
    expect(answersSection({ ...ANSWERS, sent: 24, answered: 10 }, { sent: 0, answered: 0 }, null)).toEqual({ title: 'Los clubes respondieron 10 de 24 postulaciones', detail: null, rows: [], caution: null })
    // Nobody on one side: there is nothing to be careful about.
    expect(answersSection(ANSWERS, null, { goal: 60, on: { publishers: 0, sent: 0, answered: 0 }, off: { publishers: 15, sent: 173, answered: 61 } }).caution).toBeNull()
    expect(answersSection({ ...ANSWERS, sent: 0, answered: 0 }, null, null).title).toBe('Todavía no hay postulaciones para medir')
  })
})

it('one open, one publisher', () => {
  expect(openLine({ roles: 1, publishers: 1 })).toBe('Últimos 30 días. Hoy hay 1 abierta, de 1 club o entrenador.')
  expect(sectionOf('/admin/opportunities/list', '')).toBe('oportunidades')
})

describe('the page', () => {
  beforeEach(() => { h.summary.mockReset().mockResolvedValue(DATA); h.today.mockReset().mockResolvedValue(TODAY); h.goals.mockReset().mockResolvedValue({ path: { countries: 0 } }) })
  const show = () => render(<MemoryRouter><AdminOpportunitiesSummary /></MemoryRouter>)

  it('shows the four cards, and all who wait on request', async () => {
    show()
    expect(await screen.findByText('De 89 personas preseleccionadas, 2 aceptaron una oferta en Hockia')).toBeInTheDocument()
    expect(screen.getByText('Últimos 30 días. Hoy hay 68 abiertas, de 36 clubes y entrenadores.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Lista de oportunidades' })).toHaveAttribute('href', '/admin/opportunities/list')
    expect(screen.getByRole('link', { name: /^Club Uno/ })).toHaveAttribute('href', '/admin/directory?profile=a')
    expect(screen.queryByText('Club Tres')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Ver los 3' }))
    expect(within(screen.getByRole('row', { name: /Club Tres/ })).getAllByText('Sin visitas')[0]).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ver menos' })).toHaveAttribute('aria-expanded', 'true')
  })
  it('without Hoy: the signings say so, the rest works', async () => {
    h.today.mockRejectedValue(new Error('x')); h.goals.mockRejectedValue(new Error('x'))
    show()
    expect(await screen.findByText('Hay 100 postulaciones en espera')).toBeInTheDocument()
    // The signings row (phone and desktop) and the answers card.
    expect(screen.getAllByText('No se pudo calcular')).toHaveLength(3)
  })
  it('a card that could not be read says so', async () => {
    h.summary.mockResolvedValue({ ...DATA, supply: null })
    show()
    expect(await screen.findByText('Club Uno')).toBeInTheDocument()
    expect(screen.getByText('No se pudo calcular')).toBeInTheDocument()
  })
  it('a failed read can be tried again', async () => {
    h.summary.mockRejectedValueOnce(new Error('x'))
    show()
    fireEvent.click(await screen.findByRole('button', { name: 'Probar de nuevo' }))
    expect(await screen.findByText('Club Uno')).toBeInTheDocument()
  })
})
