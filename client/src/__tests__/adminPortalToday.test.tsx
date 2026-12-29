import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import {
  answersCard, changeWords, noColour, versusBefore, attentionRows, blockLabels, growthCard, per100, returnCard, sectionOf, signingsCard, verdict, SECTIONS,
  type TodayData,
} from '@/features/admin/lib/portal'

const getToday = vi.fn()
vi.mock('@/features/admin/api/portalApi', () => ({ getToday: () => getToday() }))
const NO_COSTS = { today: '2026-12-24', costs: [], limits: [], moves: null, emails: null, active: null, confirmed_on: null }
const getCosts = vi.fn()
vi.mock('@/features/admin/api/costsApi', () => ({ getCosts: () => getCosts() }))
const getCampaignAlert = vi.fn()
vi.mock('@/features/admin/api/campaignsApi', () => ({ getCampaignAlert: () => getCampaignAlert() }))
vi.mock('@/lib/supabase', () => ({ supabase: {} }))

import { AdminOverview } from '@/features/admin/pages/AdminOverview'
import { AdminSettings } from '@/features/admin/pages/AdminSettings'

const READY: TodayData = {
  read_at: '2026-12-24T20:00:00Z',
  today: '2026-12-24',
  attention: { reports_pending: 3, reports_oldest_at: '2026-12-15T10:00:00Z', expiring: 44, expiring_publishers: 11 },
  answers: { goal: 60, sent: 191, answered: 79, applicants_30d: 208, applicants_30d_unanswered: 100, waiting: 654, top_publishers: { publishers: 8, waiting: 453 } },
  signings: { goal: 10, confirmed: 0, accepted_unconfirmed: 3 },
  return: { goal: 40, month: '2026-11-01', measurable: 64, returned: 24, month_complete: false, pending_month: '2026-12-01', pending_joined: 513, pending_from: '2027-01-28', members: 940 },
  growth: { blocks: [10, 22, 26, 18, 12, 72, 365].map((n, i) => ({ starts: `2026-${i < 4 ? '11' : '12'}-${['05', '12', '19', '26', '03', '10', '17'][i]}`, n })), latest: 365, before: 32, unknown_origin: 231, unknown_origin_ios: 174 },
  numbers: { members: 940, members_new_7d: 365, opened: 584, opened_before: 158, open_opportunities: 69, open_opportunities_before: 29, applications: 559, applications_before: 82 },
}

describe('portal colour rule', () => {
  it('is yellow at exactly three quarters and green at exactly the reference', () => {
    expect(verdict(75, 100)).toBe('yellow')
    expect(verdict(74.9, 100)).toBe('red')
    expect(verdict(100, 100)).toBe('green')
    expect(verdict(99.9, 100)).toBe('yellow')
  })
  it('reads lower-is-better the other way round', () => {
    expect(verdict(100, 100, true)).toBe('green')
    expect(verdict(125, 100, true)).toBe('yellow')
    expect(verdict(126, 100, true)).toBe('red')
  })
  it('gives no verdict without a reference or a value', () => {
    expect(verdict(5, null)).toBeNull()
    expect(verdict(5, 0)).toBeNull()
    expect(verdict(null, 10)).toBeNull()
  })
  it('gives no rate under 30 cases', () => {
    expect(per100(10, 29)).toBeNull()
    expect(per100(10, 30)).toBe(33)
  })
})

describe('Hoy sentences', () => {
  it('answers: rate, people waiting and who to write to', () => {
    const card = answersCard(READY.answers!)
    expect(card.title).toBe('Los clubes responden el 41% de las postulaciones')
    expect(card.verdict).toBe('red')
    expect(card.detail).toBe('De las 208 personas que se postularon en 30 días, 100 siguen sin respuesta: el 48%.')
    expect(answersCard({ ...READY.answers!, applicants_30d: 187, applicants_30d_unanswered: 80, applicants_30d_unanswered_recent: 42 }).detail)
      .toBe('De las 187 personas que se postularon en 30 días, 80 siguen sin respuesta: el 43%. De esas, 42 se postularon en los últimos 3 días.')
    expect(answersCard({ ...READY.answers!, applicants_30d_unanswered_recent: 0 }).detail).not.toContain('De esas')
    expect(card.note?.text).toBe('escribirles a los 8 clubes y entrenadores que juntan el 69% de las postulaciones en espera: 453 de 654.')
  })
  it('answers: under 30 applications shows counts and no verdict', () => {
    const card = answersCard({ ...READY.answers!, sent: 12, answered: 9, top_publishers: null })
    expect(card.title).toBe('Los clubes respondieron 9 de 12 postulaciones')
    expect(card.value).toBeNull()
    expect(card.verdict).toBeNull()
    expect(card.note).toBeNull()
    const none = answersCard({ ...READY.answers!, sent: 0, answered: 0, top_publishers: null })
    expect(none.title).toBe('Todavía no hay postulaciones para medir')
    expect(none.verdict).toBeNull()
  })
  it('signings: the next step shows only while an accepted offer is unconfirmed', () => {
    expect(signingsCard(READY.signings!).note?.text).toBe('preguntarles a esos 3 jugadores y a sus clubes.')
    expect(signingsCard({ goal: 10, confirmed: 2, accepted_unconfirmed: 0 }).note).toBeNull()
    expect(signingsCard({ goal: 10, confirmed: 10, accepted_unconfirmed: 0 }).verdict).toBe('green')
  })
  it('return: one sign-up month, and the newest month named while it holds most members', () => {
    const card = returnCard(READY.return!)
    expect(card.title).toBe('Vuelve el 38% de las personas nuevas')
    expect(card.verdict).toBe('yellow')
    expect(card.detail).toBe('Volvieron 24 de las 64 que se registraron en noviembre.')
    expect(card.note?.text).toContain('diciembre')
    expect(card.note?.text).toContain('28 de enero')
    expect(returnCard({ ...READY.return!, pending_joined: 100 }).note).toBeNull()
    const none = returnCard({ ...READY.return!, month: null, measurable: null, returned: null })
    expect(none.verdict).toBeNull()
    expect(none.value).toBeNull()
  })
  it('growth: origin line only when a third or more arrived with no origin', () => {
    const card = growthCard(READY.growth!)
    expect(card.verdict).toBe('green')
    expect(card.note?.text).toBe('cómo llegó el 63%. La mayoría se registró en un iPhone.')
    expect(growthCard({ ...READY.growth!, unknown_origin: 100, unknown_origin_ios: 10 }).note).toBeNull()
    expect(growthCard({ ...READY.growth!, before: null }).verdict).toBeNull()
    // Under 30 a week before: no colour, however it moved.
    expect([growthCard({ ...READY.growth!, before: 29 }).verdict, versusBefore(4, 6), versusBefore(20, 30)]).toEqual([null, null, 'red'])
    expect([noColour(null), noColour(6)]).toEqual(['Sin comparación', 'Pocos casos'])
  })
  it('attention: reports turn red from 24 hours; nothing pending gives no rows', () => {
    const rows = attentionRows(READY.attention!, READY.read_at)
    expect(rows.map((r) => r.tone)).toEqual(['red', 'yellow'])
    expect(rows[0].detail).toBe('El más antiguo espera hace 9 días.')
    const fresh = attentionRows({ ...READY.attention!, reports_pending: 1, reports_oldest_at: '2026-12-24T10:00:00Z', expiring: 0 }, READY.read_at)
    expect(fresh).toHaveLength(1)
    expect(fresh[0].tone).toBe('yellow')
    expect(attentionRows({ reports_pending: 0, reports_oldest_at: null, expiring: 0, expiring_publishers: 0 }, READY.read_at)).toEqual([])
  })
  it('says a change in percent, in times from three on, and nothing under 30', () => {
    expect([changeWords(112, 100), changeWords(88, 100), changeWords(100, 100), changeWords(365, 82), changeWords(300, 100), changeWords(20, 12), changeWords(5, null)])
      .toEqual(['12% más que antes', '12% menos que antes', 'Casi igual que antes', 'Más de 4 veces lo de antes', '3 veces lo de antes', null, null])
  })
  it('labels the month under the first bar and at each month change', () => {
    expect(blockLabels(['2026-11-05', '2026-11-12', '2026-12-03'])).toEqual(['5 nov', '12', '3 dic'])
  })
})

describe('the menu sections', () => {
  it('has the nine approved entries in order and places every page of the old portal', () => {
    expect(SECTIONS.map((s) => s.label)).toEqual(['Hoy', 'Objetivos', 'Usuarios', 'Clubes', 'Oportunidades', 'Uso', 'Seguridad', 'Gastos', 'Herramientas'])
    expect(sectionOf('/admin/world', '')).toBe('clubes')
    expect(sectionOf('/admin/settings', '?seccion=gastos')).toBe('gastos')
    expect(sectionOf('/admin/overview', '')).toBe('hoy')
    expect(sectionOf('/admin/reports', '')).toBe('seguridad')
    expect(sectionOf('/admin/opportunities/abc', '')).toBe('oportunidades')
    expect(sectionOf('/admin/settings', '?seccion=uso')).toBe('uso')
    expect(sectionOf('/admin/settings', '')).toBe('herramientas')
    expect(sectionOf('/admin/directory', '')).toBe('herramientas')
  })
})

describe('Hoy page', () => {
  // Braces matter: a hook that returns a function gets it called as a cleanup.
  beforeEach(() => { getToday.mockReset(); getCosts.mockReset().mockResolvedValue(NO_COSTS); getCampaignAlert.mockReset().mockResolvedValue({ read_at: READY.read_at, waiting: 0, oldest: null }) })
  const show = () => render(<MemoryRouter initialEntries={['/admin/overview']}><AdminOverview /></MemoryRouter>)

  it('shows the four cards with their words, not only colour', async () => {
    getToday.mockResolvedValue(READY)
    show()
    expect(await screen.findByText('Los clubes responden el 41% de las postulaciones')).toBeInTheDocument()
    expect(screen.getByText('Jueves 24 de diciembre. Lo pendiente es de ahora. Los demás datos llegan hasta ayer.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver oportunidades' })).toHaveAttribute('href', '/admin/opportunities')
    expect(screen.getByText('3 reportes sin revisar')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Revisar' })).toHaveAttribute('href', '/admin/reports')
    expect(screen.getByText('Todavía no hay ningún fichaje confirmado')).toBeInTheDocument()
    expect(screen.getByText('Se sumaron 365 miembros en 7 días')).toBeInTheDocument()
    expect(screen.getAllByText(/Mejor/).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Explicación de Crecimiento' })).toBeInTheDocument()
  })

  it('says it could not calculate a card whose block failed, and never shows a zero for it', async () => {
    getToday.mockResolvedValue({ ...READY, answers: null, numbers: null })
    show()
    await screen.findByText('Todavía no hay ningún fichaje confirmado')
    expect(screen.getAllByText('No se pudo calcular')).toHaveLength(2)
    expect(screen.queryByText(/Los clubes respond/)).not.toBeInTheDocument()
  })

  it('offers to try again when the whole read fails', async () => {
    getToday.mockRejectedValue(new Error('down'))
    show()
    expect(await screen.findByText('No se pudo calcular')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Probar de nuevo' })).toBeInTheDocument()
  })

  it('says there is nothing pending when nothing is', async () => {
    getToday.mockResolvedValue({ ...READY, attention: { reports_pending: 0, reports_oldest_at: null, expiring: 0, expiring_publishers: 0 } })
    show()
    await waitFor(() => expect(screen.getByText('No hay nada pendiente.')).toBeInTheDocument())
  })

  it('puts a plan limit that can stop Hockia with the other red rows, before the yellow ones', async () => {
    getToday.mockResolvedValue({ ...READY, attention: { ...READY.attention!, reports_pending: 0 } })
    getCosts.mockResolvedValue({ ...NO_COSTS, limits: [{ id: 'l', name: 'Servidor', kind: 'usage', used: 95, allowance: 100, passed: 'stops', cycle_start: null, renews_on: null, detail: '', todo: '', reviewed_on: '2026-12-24' }] })
    show()
    const limit = await screen.findByText('Servidor, 95 de 100')
    expect(limit.compareDocumentPosition(screen.getByText(/postulaciones vencen/)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Ver gastos' })).toHaveAttribute('href', '/admin/costs')
  })

  it('puts a campaign that waited over a day with the red rows, and says when they could not be read', async () => {
    getToday.mockResolvedValue(READY)
    getCampaignAlert.mockResolvedValue({ read_at: '2026-12-24T20:00:00Z', waiting: 1, oldest: { title: 'Camp', brand: 'Norte', since: '2026-12-22T20:00:00Z', why: 'new', visible: true } })
    const { unmount } = show()
    const row = await screen.findByText('1 campaña nueva de una marca')
    expect(row.compareDocumentPosition(screen.getByText('44 postulaciones vencen en los próximos 3 días')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    unmount()
    getCampaignAlert.mockRejectedValue(new Error('x'))
    getToday.mockResolvedValue({ ...READY, attention: { reports_pending: 0, reports_oldest_at: null, expiring: 0, expiring_publishers: 0 } })
    show()
    expect(await screen.findByText('No pudimos leer las campañas de marcas.')).toBeInTheDocument()
    expect(screen.queryByText('No hay nada pendiente.')).toBeNull()
  })

  it('says when the costs could not be read, and keeps the rest', async () => {
    getToday.mockResolvedValue(READY); getCosts.mockRejectedValue(new Error('x'))
    show()
    expect(await screen.findByText('No pudimos leer los gastos.')).toBeInTheDocument()
    expect(screen.getByText('3 reportes sin revisar')).toBeInTheDocument()
  })
})

describe('Herramientas page', () => {
  it('lists tools, and the old pages of a section that is not built yet', () => {
    const { unmount } = render(<MemoryRouter initialEntries={['/admin/settings']}><AdminSettings /></MemoryRouter>)
    expect(screen.getByRole('heading', { name: 'Herramientas' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Buscar y editar un perfil/ })).toHaveAttribute('href', '/admin/directory')
    unmount()
    render(<MemoryRouter initialEntries={['/admin/settings?seccion=seguridad']}><AdminSettings /></MemoryRouter>)
    expect(screen.getByRole('heading', { name: 'Seguridad' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Lista anterior de reportes/ })).toHaveAttribute('href', '/admin/reports?vista=anterior')
  })
})
