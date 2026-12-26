import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const h = vi.hoisted(() => ({ summary: vi.fn(), today: vi.fn(), goals: vi.fn() }))
vi.mock('@/features/admin/api/portalApi', () => ({ getOpportunitiesSummary: h.summary, getToday: h.today, getGoals: h.goals }))

import { AdminOpportunitiesSummary } from '@/features/admin/pages/AdminOpportunitiesSummary'
import { lastVisit, openLine, pathCard, pushCard, supplyCard, waitingCard, waitingTone, type OpportunitiesData, type WaitingRow } from '@/features/admin/lib/opportunitiesPage'
import { sectionOf } from '@/features/admin/lib/portal'

const READ = '2026-12-26T12:00:00Z'
const at = (days: number) => new Date(Date.parse(READ) + days * 86_400_000).toISOString()
const row = (over: Partial<WaitingRow> = {}): WaitingRow => ({ id: 'c1', name: 'Club Ejemplo', waiting: 5, oldest_at: at(-2), expires_at: at(12), last_visit: '2026-12-25', push: false, ...over })
const DATA: OpportunitiesData = {
  read_at: READ, today: '2026-12-26', open: { roles: 68, publishers: 36 },
  path: { viewed: 538, applied: 190, answered: 108, shortlisted: 59, accepted: 2 },
  waiting: { total: 100, rows: [row({ id: 'a', name: 'Club Uno', waiting: 60, oldest_at: at(-11), expires_at: at(3) }), row({ id: 'b', name: 'Club Dos', waiting: 20, oldest_at: at(-6), expires_at: at(8) }), row({ id: 'c', name: 'Club Tres', waiting: 20, last_visit: null })] },
  supply: { roles: 68, applications: 1020, groups: [{ group: 'men', roles: 24, applications: 600 }, { group: 'women', roles: 30, applications: 270 }, { group: 'mixed', roles: 0, applications: 0 }, { group: 'goalkeepers', roles: 8, applications: 40 }] },
  push: { goal: 60, on: { publishers: 11, sent: 100, answered: 72 }, off: { publishers: 34, sent: 200, answered: 44 } },
}
const TODAY = { signings: { goal: 10, confirmed: 0, accepted_unconfirmed: 2 }, answers: { top_publishers: { publishers: 2, waiting: 80 } } }

describe('the path of a person', () => {
  it('says it stops at the club while a third or more got no answer', () => {
    const card = pathCard(DATA.path!)
    expect(card.title).toBe('Interés hay. Todo se frena cuando le toca al club.')
    expect(card.detail).toBe('82 personas siguen sin respuesta. De las 59 preseleccionadas, solo 2 aceptaron una oferta en Hockia.')
    expect(card.unknown).toContain('por fuera de Hockia')
    expect(pathCard({ ...DATA.path!, answered: 126 }).title).toContain('Todo se frena') // 64 of 190 is over a third
    expect(pathCard({ ...DATA.path!, answered: 127 }).title).toBe('190 personas se postularon en 30 días')
  })
  it('leaves out what is not true', () => {
    const card = pathCard({ viewed: 40, applied: 20, answered: 20, shortlisted: 10, accepted: 1 })
    expect(card).toMatchObject({ title: '20 personas se postularon en 30 días', detail: 'De las 10 preseleccionadas, 1 aceptó una oferta en Hockia.', unknown: null })
    expect(pathCard({ viewed: 0, applied: 0, answered: 0, shortlisted: 0, accepted: 0 })).toMatchObject({ title: 'Nadie se postuló en 30 días', detail: null, unknown: null })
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
    expect(card.title).toBe('2 clubes y entrenadores juntan 80 de las 100 postulaciones en espera')
    expect(card.first.map((r) => r.id)).toEqual(['a', 'b'])
    expect(card.rest).toBe(1)
    expect(card.todo).toBe('escribirle primero al que está en rojo. Ninguno de los 2 tiene activadas las notificaciones.')
    expect(waitingCard({ total: 5, rows: [row({ push: true })] }, null, READ)).toMatchObject({ title: '5 postulaciones en espera, de 1 club o entrenador', todo: null, rest: 0 })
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
    expect(card.rows).toEqual([{ label: 'Jugadores de campo', n: 25, tone: 'green' }, { label: 'Jugadoras de campo', n: 9, tone: 'red' }, { label: 'Arqueros y arqueras', n: 5, tone: 'red' }])
    expect(card.title).toBe('Faltan jugadoras y, sobre todo, arqueros y arqueras')
    expect(card.todo).toBe('buscar jugadoras y arqueros y arqueras. Hay 30 oportunidades para jugadoras de campo y 8 para el arco.')
  })
  it('fewer than 2 open: grey, and never called missing', () => {
    const card = supplyCard({ roles: 21, applications: 210, groups: [{ group: 'men', roles: 20, applications: 210 }, { group: 'goalkeepers', roles: 1, applications: 0 }] })
    expect(card.rows[1].tone).toBe('muted')
    expect(card).toMatchObject({ title: 'Todos los grupos reciben postulaciones', todo: null })
    expect(supplyCard({ roles: 0, applications: 0, groups: [] })).toMatchObject({ average: null, title: 'No hay oportunidades abiertas para jugadores' })
  })
})

describe('notifications and answers', () => {
  it('judges against the goal and warns while a side is small', () => {
    const card = pushCard(DATA.push!)
    expect(card.title).toBe('Los que activaron las notificaciones responden mucho más')
    expect(card.rows.map((r) => [r.text, r.tone])).toEqual([['72%', 'green'], ['22%', 'red']])
    expect(card.caution).toBe('son 11 contra 34 clubes y entrenadores. Es una pista, no una prueba.')
    expect(pushCard({ goal: 60, on: { publishers: 30, sent: 100, answered: 50 }, off: { publishers: 30, sent: 100, answered: 48 } })).toMatchObject({ title: 'Con o sin notificaciones, responden casi lo mismo', caution: null })
  })
  it('under 30 cases: no rate and no colour', () => {
    const card = pushCard({ ...DATA.push!, on: { publishers: 3, sent: 12, answered: 9 } })
    expect(card.title).toBe('Todavía son muy pocos casos para comparar')
    expect(card.rows[0]).toMatchObject({ text: '9 de 12', tone: null })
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
    expect(await screen.findByText('Interés hay. Todo se frena cuando le toca al club.')).toBeInTheDocument()
    expect(screen.getByText('Últimos 30 días. Hoy hay 68 abiertas, de 36 clubes y entrenadores.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Lista de oportunidades' })).toHaveAttribute('href', '/admin/opportunities/list')
    expect(screen.getByRole('link', { name: 'Club Uno' })).toHaveAttribute('href', '/admin/directory?profile=a')
    expect(screen.queryByText('Club Tres')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Ver los 3' }))
    expect(within(screen.getByRole('row', { name: /Club Tres/ })).getByText('Sin visitas')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ver menos' })).toHaveAttribute('aria-expanded', 'true')
  })
  it('without Hoy: the signings say so, the rest works', async () => {
    h.today.mockRejectedValue(new Error('x')); h.goals.mockRejectedValue(new Error('x'))
    show()
    expect(await screen.findByText('100 postulaciones en espera, de 3 clubes y entrenadores')).toBeInTheDocument()
    expect(screen.getByText('No se pudo calcular')).toBeInTheDocument()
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
