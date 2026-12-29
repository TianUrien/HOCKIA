import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const h = vi.hoisted(() => ({ retention: vi.fn(), active: vi.fn(), messages: vi.fn(), today: vi.fn() }))
vi.mock('@/features/admin/api/portalApi', () => ({ getUsageRetention: h.retention, getUsageActive: h.active, getUsageMessages: h.messages, getToday: h.today }))

import { AdminUsageRetention } from '@/features/admin/pages/AdminUsageRetention'
import { AdminUsageActive } from '@/features/admin/pages/AdminUsageActive'
import { AdminUsageMessages } from '@/features/admin/pages/AdminUsageMessages'
import { sectionOf } from '@/features/admin/lib/portal'
import { DAYS, activeDid, activeList, answeredTone, daysSection, didLine, everyone, goalNote, join, otherRateNote, pairsSection, playersWritten, quartersSection, returnCountries, rolesSection, senderTone, sendersTitle, wantedSection, type ActivePerson, type ChatPerson, type RetentionData } from '@/features/admin/lib/usageDetails'

type Role = NonNullable<RetentionData['roles']>[number]
const role = (name: Role['role'], base: number, back: number, base_before: number, back_before: number): Role[] => DAYS.map((day) => ({ role: name, day, base, back, base_before, back_before }))
const ROLES = [...role('player', 100, 42, 100, 19), ...role('coach', 40, 20, 12, 3), ...role('club', 20, 9, 10, 1), ...role('other', 4, 1, 2, 0)]
const quarter = (starts: string, rate: number, days: readonly number[] = DAYS) => days.map((day) => ({ starts, day, base: 100, back: rate }))
const QUARTERS = [...quarter('2026-01-01', 20), ...quarter('2026-04-01', 15), ...quarter('2026-07-01', 39), ...quarter('2026-10-01', 46, [7, 15, 30, 45])]
const COUNTRIES = { base: 316, back: 99, rows: [{ country: 'AR', base: 81, back: 33 }, { country: 'GB', base: 29, back: 1 }, { country: 'ZA', base: 23, back: 2 }, { country: 'PK', base: 21, back: 16 }] }
const person = (place: number, r: string, days: number): ActivePerson => ({ id: `p${place}`, name: `Persona ${place}`, role: r, days, place, applied: place === 1 ? 1 : 0, wrote_to: place === 1 ? 8 : 0 })
const chat = (id: string, wrote: number, answered: number): ChatPerson => ({ id, name: `Club ${id}`, role: 'club', wrote, answered })

describe('return', () => {
  it('the sum of the roles is everyone', () => {
    expect(everyone(ROLES)[2]).toEqual({ day: 30, base: 164, back: 72, base_before: 124, back_before: 23 })
  })
  it('by role: the worst if one is worse, else the one that grew most', () => {
    const card = rolesSection(ROLES)
    expect(card.title).toBe('Los jugadores vuelven mucho más: el 42% al mes. Antes, el 19%')
    expect(card.rows.map((r) => [r.label, r.cells[2]?.text, r.cells[2]?.tone ?? null, r.few])).toEqual([
      ['Todos', '44%', 'green', false], ['Jugadores', '42%', 'green', false], ['Entrenadores', '50%', null, false], ['Clubes', '9 de 20', null, false], ['Marcas y árbitros', '1 de 4', null, true]])
    expect(rolesSection([...ROLES.filter((r) => r.role !== 'coach'), ...role('coach', 100, 20, 100, 40)]).title).toBe('Los entrenadores vuelven mucho menos: el 20% al mes. Antes, el 40%')
    expect(rolesSection(role('club', 20, 9, 10, 1)).title).toBe('Todavía son muy pocos para comparar por rol')
  })
  it('by quarter: a run, one step, and nothing to compare', () => {
    const card = quartersSection(QUARTERS, '2026-12-26')
    expect(card.title).toBe('Desde julio, cada grupo nuevo vuelve más que el anterior')
    expect(card.rows.map((r) => r.label)).toEqual(['Enero a marzo', 'Abril a junio', 'Julio a septiembre*', 'Octubre a diciembre*'])
    expect(card.rows[1].cells[2]?.tone).toBe('yellow'); expect(card.rows[3].cells[5]).toBeNull(); expect(card.unfinished).toBe(true)
    expect(quartersSection(QUARTERS.slice(0, 12), '2026-12-26').title).toBe('Los de abril a junio vuelven menos que el grupo anterior: el 15% al mes. Antes, el 20%')
    expect(quartersSection(QUARTERS.slice(0, 6), '2026-12-26').title).toBe('Todavía no hay dos grupos para comparar')
    expect(quartersSection([...quarter('2026-10-01', 40), ...quarter('2027-01-01', 41)], '2027-05-01').rows[1].label).toBe('Enero a marzo de 2027*')
  })
  it('by country: the low ones only when together they are 30', () => {
    const card = returnCountries(COUNTRIES)
    expect(card).toMatchObject({ title: 'De Reino Unido y Sudáfrica casi nadie vuelve: volvió el 6%', detail: 'En todo Hockia vuelve el 31%.', look: 'en Países, cuántos miembros y clubes hay ahí.' })
    expect(card.rows.map((r) => r.tone)).toEqual(['green', 'red', 'red', null])
    const few = returnCountries({ ...COUNTRIES, rows: COUNTRIES.rows.filter((r) => r.country !== 'ZA') })
    expect(few).toMatchObject({ title: 'Ningún país está muy por debajo del promedio', look: null }); expect(few.rows[1].tone).toBeNull()
  })
  it('says why the goal is another number', () => {
    expect(goalNote(null)).not.toContain('Los de')
    expect(otherRateNote(null)).toBeNull()
    expect(otherRateNote({ goal: 40, month: '2026-11-01', measurable: 100, returned: 38, month_complete: true, pending_month: null, pending_joined: null, pending_from: null, members: 900 })).toBe('Hoy y Objetivos miran solo el último mes completo. El de noviembre: 38%.')
    expect(goalNote({ goal: 40, month: '2026-11-01', measurable: 100, returned: 37, month_complete: true, pending_month: null, pending_joined: null, pending_from: null, members: 900 })).toContain('Los de noviembre: 37%.')
  })
})

describe('most active', () => {
  it('days', () => {
    expect(daysSection({ opened: 862, joined_recently: 600, d1: 347, d2: 313, d5: 123, d10: 64, d20: 15 })).toMatchObject({ title: '15 miembros entran casi todos los días: el 2%', detail: 'De los 862 que abrieron Hockia en 30 días. Más de la mitad se sumó en esos 30 días.' })
    expect(daysSection({ opened: 12, joined_recently: 1, d1: 11, d2: 0, d5: 0, d10: 0, d20: 1 }).title).toBe('1 miembro entra casi todos los días')
  })
  it('titles by role', () => {
    const people = [person(1, 'player', 30), person(2, 'coach', 29), person(40, 'club', 3)]
    expect(activeList(people, null).title).toBe('Los 3 que más entran son jugadores, entrenadores y clubes')
    expect(activeList(people, 'club').title).toBe('Solo 1 entró en estos 30 días')
    expect(activeList([person(1, 'player', 2), person(2, 'player', 1)], null).title).toBe('Los 2 que más entran son todos jugadores')
    expect([person(1, 'player', 3), person(2, 'club', 3)].map(didLine)).toEqual(['1 postulación. Le escribió a 8 personas', 'No le escribió a nadie'])
    expect(activeDid(people, null)).toMatch(/^de estos 3, .* y .*\.$/); expect(activeDid(people, 'club')).not.toContain('postul'); expect(activeDid(people.slice(0, 1), null)).toBeNull()
    expect(join(['jugadoras', 'arqueros y arqueras'])).toBe('jugadoras, arqueros y arqueras')
  })
})

describe('messages', () => {
  it('by role, and against all of Hockia', () => {
    const card = pairsSection([{ from: 'player', to: 'club', chats: 162, answered: 54 }, { from: 'club', to: 'player', chats: 84, answered: 35 }, { from: 'coach', to: 'club', chats: 12, answered: 4 }, { from: 'umpire', to: 'player', chats: 5, answered: 0 }])
    expect(card.title).toBe('Los clubes y entrenadores responden menos que los jugadores: el 33% contra el 39%')
    expect(card.rows.map((r) => [r.label, r.chats, r.share.text, r.share.tone])).toEqual([['Un club a un jugador', 84, '42%', 'green'], ['Un jugador a un club', 162, '33%', 'yellow'], ['Otros', 17, '4 de 17', null]])
    expect(pairsSection([]).title).toBe('No hubo chats nuevos para medir')
  })
  it('most contacted: red for nobody, green from 4 of 5', () => {
    expect([chat('a', 11, 0), chat('b', 15, 12), chat('c', 15, 11)].map(answeredTone)).toEqual(['red', 'green', null])
    expect(wantedSection([chat('a', 11, 0), chat('b', 15, 12), chat('c', 6, 0)], 9)).toMatchObject({ title: '2 de los 3 más buscados no le respondieron a nadie', todo: 'escribirles a esos 2. Hay 9 personas sin respuesta.', first: 8 })
    expect(wantedSection([chat('a', 5, 0), chat('b', 9, 9)], 1)).toMatchObject({ title: '1 de los 2 más buscados no le respondió a nadie', todo: 'escribirle a ese. Hay 1 persona sin respuesta.' })
    // Those who answered nobody go first, and none of them stays behind the button.
    const many = wantedSection([chat('z', 30, 30), ...Array.from({ length: 9 }, (_, i) => chat(`s${i}`, 20 - i, 0))], 12)
    expect(many.first).toBe(9); expect(many.rows.map((p) => p.id)).toEqual(['s0', 's1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 'z'])
    expect(wantedSection([], 0).todo).toBeNull()
  })
  it('players and senders', () => {
    expect(playersWritten({ women: 277, men: 595, women_written: 69, men_written: 42, rows: [{ id: 'x', name: 'X', position: null, wrote: 3 }] })).toMatchObject({ title: 'A las jugadoras les escribieron más: al 25%, contra el 7% de los jugadores', list: [{ under: undefined }] })
    expect(playersWritten({ women: 10, men: 595, women_written: 6, men_written: 42, rows: [] }).title).toBe('Todavía son muy pocos para comparar')
    expect([chat('a', 10, 1), chat('b', 10, 2), chat('c', 9, 0)].map(senderTone)).toEqual(['red', null, null])
    expect(sendersTitle([chat('a', 10, 1)])).toBe('A 1 de los que más escriben casi no le responden')
    expect(sendersTitle([chat('a', 9, 0), chat('b', 8, 8)])).toBe('Los 2 que más escriben')
  })
})

describe('the pages', () => {
  beforeEach(() => {
    h.retention.mockReset().mockResolvedValue({ today: '2026-12-26', roles: ROLES, quarters: QUARTERS, countries: COUNTRIES }); h.today.mockReset().mockResolvedValue({ return: null })
    h.active.mockReset().mockResolvedValue({ today: '2026-12-26', days: { opened: 862, joined_recently: 600, d1: 347, d2: 313, d5: 123, d10: 64, d20: 15 }, people: [person(1, 'player', 30), person(2, 'coach', 29)] })
    h.messages.mockReset().mockResolvedValue({ today: '2026-12-26', pairs: [], silent_people: 20, wanted: Array.from({ length: 10 }, (_, i) => chat(`w${i}`, 20 - i, i)), players: null, senders: [chat('s', 19, 2)] })
  })
  it('Retención, also without Hoy', async () => {
    h.today.mockRejectedValue(new Error('x'))
    render(<MemoryRouter><AdminUsageRetention /></MemoryRouter>)
    const row = await screen.findByRole('row', { name: /Clubes/ })
    expect(within(row).getAllByText('9 de 20')).toHaveLength(6)
    expect(screen.getAllByText('Aún no').length).toBeGreaterThan(0)
    expect(screen.getByRole('link', { name: /Uso/ })).toHaveAttribute('href', '/admin/usage')
  })
  it('Los que más entran: the filter, and the way to the profile', async () => {
    render(<MemoryRouter><AdminUsageActive /></MemoryRouter>)
    expect(await screen.findByRole('link', { name: /^Persona 1/ })).toHaveAttribute('href', '/admin/directory?profile=p1')
    fireEvent.click(screen.getByRole('button', { name: 'Entrenadores' }))
    expect(screen.queryByText('Persona 1')).toBeNull(); expect(screen.getByRole('button', { name: 'Entrenadores' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Clubes' }))
    expect(screen.getByText('Nadie entró en estos 30 días')).toBeInTheDocument()
  })
  it('Quién le escribe a quién: eight, then all; an unread card says so', async () => {
    render(<MemoryRouter><AdminUsageMessages /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: 'Ver los 10' }))
    expect(screen.getByRole('link', { name: 'Club w9' })).toBeInTheDocument()
    expect(screen.getByText('A nadie')).toBeInTheDocument()
    expect(screen.getAllByText('No se pudo calcular')).toHaveLength(1)
  })
  it('says when nothing could be read, and belongs to Uso', async () => {
    h.active.mockRejectedValue(new Error('x'))
    render(<MemoryRouter><AdminUsageActive /></MemoryRouter>)
    expect(await screen.findByText('No se pudo calcular')).toBeInTheDocument()
    expect(sectionOf('/admin/usage/messages', '')).toBe('uso')
  })
})
