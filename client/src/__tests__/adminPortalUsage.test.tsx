import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const h = vi.hoisted(() => ({ usage: vi.fn(), today: vi.fn() }))
vi.mock('@/features/admin/api/portalApi', () => ({ getUsage: h.usage, getToday: h.today }))

import { AdminUsage } from '@/features/admin/pages/AdminUsage'
import { aiSection, chatsSection, deletedSection, doingSection, openedLine, pushSection, returnSection, weeksSection, type UsageData } from '@/features/admin/lib/usagePage'
import { compare, sectionOf } from '@/features/admin/lib/portal'

const DATA: UsageData = {
  read_at: '2026-12-26T12:00:00Z', today: '2026-12-26',
  return: [7, 15, 30, 45, 60, 90].map((day) => ({ day, base: 200, back: day === 7 ? 114 : 84, base_before: 100, back_before: 17 })),
  weeks: ['2026-11-07', '2026-11-14', '2026-11-21', '2026-11-28', '2026-12-05', '2026-12-12', '2026-12-19'].map((starts, i) => ({ starts, members: 100, opened: [19, 27, 25, 33, 29, 30, 41][i] })),
  chats: { started: 414, answered: 162, started_before: 119, answered_before: 34 },
  doing: { opened: 862, opportunities: 649, profiles: 515, ai: 354, applied: 241, messages: 223, friends: 121, posts: 82 },
  doing_before: { opened: 205, opportunities: 149, profiles: 122, ai: null, applied: 50, messages: 63, friends: 25, posts: 3 },
  push: { ios: { members: 378, on: 157 }, android: { members: 125, on: 15 }, before: null },
  ai: { since: '2026-11-21', searches: 72, nothing: 20, people: 50, before: null },
  deleted: { since: '2026-12-12', total: 33, same_day: 25, reasons: [{ reason: 'none', n: 14 }, { reason: 'not_found', n: 4 }], before: null },
}
const PENDING = { goal: 40, month: null, measurable: null, returned: null, month_complete: null, pending_month: '2026-12-01', pending_joined: 620, pending_from: '2027-01-28', members: 1000 }

it('compares what is printed, and never under 30', () => {
  expect(compare(515, 862, { part: 122, whole: 205 })).toEqual({ text: '60%', tone: 'green', before: '60%' })
  expect(compare(5, 20, { part: 40, whole: 100 })).toEqual({ text: '5 de 20', tone: null, before: '40%' })
  expect(compare(50, 100, { part: 0, whole: 0 })).toEqual({ text: '50%', tone: null, before: null })
})

describe('return', () => {
  it('the title and the colour are day 30', () => {
    const card = returnSection(DATA.return!, PENDING)
    expect(card).toMatchObject({ title: 'Al mes vuelve el 42% de las personas nuevas. Antes, el 17%', verdict: 'green', good: 'después del primer mes casi no baja. A los 90 días todavía vuelve el 42%.' })
    expect(card.caution).toBe('los que entraron en diciembre todavía casi no cuentan aquí. Su primer mes se verá completo desde el 6 de febrero.')
  })
  it('leaves out what is not true', () => {
    const rows = DATA.return!.map((r) => (r.day === 90 ? { ...r, back: 40 } : r))
    expect(returnSection(rows, { ...PENDING, pending_joined: 400 })).toMatchObject({ good: null, caution: null })
    expect(returnSection(DATA.return!.map((r) => ({ ...r, base: 20, back: 10 })), null)).toMatchObject({ title: 'Todavía son muy pocos para medir cuántos vuelven', verdict: null, good: null })
    expect(returnSection([], null)).toMatchObject({ verdict: null, groups: [] })
  })
})

it('each week against the four before', () => {
  expect(weeksSection(DATA.weeks!)).toMatchObject({ title: 'En 7 días entró el 41% de los miembros que ya estaban', verdict: 'green', average: 29 })
  expect(weeksSection(DATA.weeks!.map((w, i) => (i === 3 ? { ...w, members: 10, opened: 3 } : w)))).toMatchObject({ average: null, verdict: null })
})

it('new chats', () => {
  expect(chatsSection(DATA.chats!)).toMatchObject({ title: 'El 39% de los chats nuevos recibe respuesta en 3 días', verdict: 'green', caution: 'el 61% no la recibió en ese tiempo.' })
  expect(chatsSection({ started: 12, answered: 4, started_before: 0, answered_before: 0 })).toMatchObject({ title: '4 de 12 chats nuevos recibieron respuesta en 3 días', verdict: null, caution: null })
})

describe('what they do', () => {
  it('names the worst; what is new has no colour', () => {
    const card = doingSection(DATA.doing!, DATA.doing_before)
    expect(card.title).toBe('Escriben menos: el 26% mandó un mensaje. El mes anterior, el 31%')
    expect(card.rows.map((r) => [r.label, r.share.text, r.share.tone])).toEqual([['Miraron una oportunidad', '75%', 'green'], ['Miraron perfiles', '60%', 'green'], ['Abrieron Hockia AI', '41%', null],
      ['Se postularon', '28%', 'green'], ['Mandaron un mensaje', '26%', 'yellow'], ['Pidieron una amistad', '14%', 'green'], ['Publicaron en Inicio', '10%', 'green']])
    expect(card.rows[2].noBefore).toBe('Es nueva')
  })
  it('nothing worse, and too few', () => {
    expect(doingSection({ ...DATA.doing!, messages: 300 }, DATA.doing_before).title).toBe('El 75% mira oportunidades y el 35% manda un mensaje')
    expect(doingSection({ ...DATA.doing!, opened: 12, opportunities: 4 }, null).title).toBe('Todavía son muy pocos para medir')
  })
})

it('notifications: each phone against all of Hockia', () => {
  expect(pushSection(DATA.push!)).toMatchObject({ title: 'En Android las tiene activadas el 12%. En iPhone, el 42%', all: 34, chip: { tone: 'red', say: 'Pocas en Android', brief: 'Pocas' }, todo: 'mirar si sube. Desde la versión 1.32, la app de Android pide permiso para enviar notificaciones.' })
  expect(pushSection({ ...DATA.push!, android: { members: 12, on: 1 } })).toMatchObject({ title: 'El 41% tiene activadas las notificaciones', all: null, chip: null, todo: null })
  expect(pushSection({ ios: { members: 100, on: 40 }, android: { members: 100, on: 40 }, before: null }).chip).toBeNull()
})

it('Hockia AI: fewer empty searches is better, once there is a month before', () => {
  expect(aiSection(DATA.ai!, 354)).toEqual({ title: 'El 28% de las búsquedas no encontró nada', verdict: null, few: false, detail: '20 de 72. Le escribieron 50 personas: el 14% de las que la abrieron.', news: 'Es nueva: abrirla se mide desde el 21 de noviembre.' })
  expect(aiSection({ ...DATA.ai!, before: { searches: 100, nothing: 20, people: 9 } }, 354)).toMatchObject({ verdict: 'red', news: null })
})

it('deleted accounts: shares from 30', () => {
  expect(deletedSection(DATA.deleted!)).toMatchObject({ title: 'Se eliminaron 33 cuentas. El 76%, el mismo día del registro', detail: 'Se mide desde el 12 de diciembre.', rows: [{ label: 'No dio un motivo', n: 14 }, { label: 'No encontró lo que buscaba', n: 4 }] })
  expect(deletedSection({ ...DATA.deleted!, total: 1, same_day: 1 }).title).toBe('Se eliminó 1 cuenta. 1, el mismo día del registro')
  expect(deletedSection({ ...DATA.deleted!, total: 0, same_day: 0, reasons: [] }).title).toBe('Nadie eliminó su cuenta')
})

describe('the page', () => {
  beforeEach(() => { h.usage.mockReset().mockResolvedValue(DATA); h.today.mockReset().mockResolvedValue({ return: PENDING }) })
  const show = () => render(<MemoryRouter><AdminUsage /></MemoryRouter>)
  it('shows every card, and the way to the earlier pages', async () => {
    show()
    const row = await screen.findByRole('row', { name: /Mandaron un mensaje/ })
    expect(within(row).getByText('31%')).toBeInTheDocument()
    expect(screen.getByText('Últimos 30 días. 862 miembros entraron al menos una vez.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver las páginas anteriores' })).toHaveAttribute('href', '/admin/settings?seccion=uso')
    expect(screen.queryByText('No se pudo calcular')).toBeNull()
  })
  it('without Hoy the page still works; an unread card says so', async () => {
    h.today.mockRejectedValue(new Error('x')); h.usage.mockResolvedValue({ ...DATA, chats: null, doing: null })
    show()
    expect(await screen.findAllByText('No se pudo calcular')).toHaveLength(2)
    expect(screen.getByText('Últimos 30 días.')).toBeInTheDocument()
    expect(screen.queryByText(/diciembre todavía casi no/)).toBeNull()
  })
  it('a grey chip says why: too few, or nothing before', async () => {
    h.usage.mockResolvedValue({ ...DATA, chats: { started: 12, answered: 5, started_before: 3, answered_before: 1 } })
    show()
    expect(await screen.findAllByText('Pocos casos')).toHaveLength(1)
    expect(screen.getAllByText('Sin comparación').length).toBeGreaterThan(1)
    expect(screen.queryByText('Sin veredicto')).toBeNull()
  })
  it('one member, and its place in the menu', () => {
    expect(openedLine({ ...DATA.doing!, opened: 1 })).toBe('Últimos 30 días. 1 miembro entró al menos una vez.')
    expect(sectionOf('/admin/usage', '')).toBe('uso')
  })
})
