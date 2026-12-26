/** Gastos: every number here is made up (this repository is public). */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const h = vi.hoisted(() => ({ get: vi.fn(), save: vi.fn(), remove: vi.fn(), confirm: vi.fn(), saveLimit: vi.fn(), removeLimit: vi.fn() }))
vi.mock('@/features/admin/api/costsApi', () => ({ getCosts: h.get, saveCost: h.save, deleteCost: h.remove, confirmCosts: h.confirm, saveCostLimit: h.saveLimit, deleteCostLimit: h.removeLimit }))

import { AdminCosts } from '@/features/admin/pages/AdminCosts'
import { costAttention, hasPrivateNumber, limitRows, monthCard, nextCharge, nextText, reachedOn, readNumber, usd, type Cost, type CostLimit, type CostsData } from '@/features/admin/lib/costs'
import { sectionOf } from '@/features/admin/lib/portal'

const cost = (provider: string, amount: number, more: Partial<Cost> = {}): Cost => ({ id: provider, provider, purpose: 'Para algo', amount, period: 'month', next_on: null, source: 'founder', note: '', before: null, ...more })
const limit = (used: number, allowance: number, more: Partial<CostLimit> = {}): CostLimit => ({ id: 'l', name: 'Uno: pedidos', kind: 'usage', used, allowance, passed: 'stops', cycle_start: null, renews_on: null, detail: '', todo: '', reviewed_on: '2027-01-10', ...more })
const data = (more: Partial<CostsData> = {}): CostsData => ({ today: '2027-01-10', costs: [cost('Alfa', 60), cost('Beta', 30), cost('Gama', 120, { period: 'year', next_on: '2027-03-20' })], limits: [], moves: null, emails: null, active: 200, confirmed_on: '2027-01-03', ...more })
const row = (l: CostLimit, today = '2027-01-10') => limitRows(data({ today, limits: [l] }))[0]

describe('amounts and dates', () => {
  it('reads what people type', () => {
    expect(['12,30', '12.30', '1.200', '1.200,50', ' 7 ', '', 'x', '1,234', '-3'].map(readNumber)).toEqual([12.3, 12.3, 1200, 1200.5, 7, null, null, null, null])
    expect([usd(12.3), usd(1200)]).toEqual(['12,30 USD', '1.200 USD'])
  })
  it('never keeps a card, an invoice or a key', () => {
    expect(['4242 4242 4242 4242', 'Factura 1234567', 'key_a1b2c3d4e5f6g7h8i9'].every(hasPrivateNumber)).toBe(true)
    expect(['Desde el 16-12-2026, 1.000.000 extra', '35 fijos y unos 20 de fotos'].some(hasPrivateNumber)).toBe(false)
  })
  it('moves a past date on, also from the 31st', () => {
    expect(nextCharge({ next_on: '2026-10-31', period: 'month' }, '2027-02-05')).toBe('2027-02-28')
    expect(nextCharge({ next_on: '2026-03-20', period: 'year' }, '2027-01-10')).toBe('2027-03-20')
    expect([nextText({ next_on: null, period: 'month' }, '2027-01-10'), nextText({ next_on: null, period: 'year' }, '2027-01-10'), nextText({ next_on: '2027-01-10', period: 'month' }, '2027-01-10')]).toEqual(['Cada mes', 'Sin fecha', 'Hoy'])
  })
})

describe('Por mes', () => {
  it('adds months and twelfths of a year, and names who is half', () => {
    const card = monthCard(data())
    expect(card).toMatchObject({ total: 100, year: 'Unos 1.200 USD por año', title: 'Alfa es el 60% de lo que pagas', moved: null, perMember: 'Son 50 centavos de dólar por mes por cada miembro que entró en los últimos 30 días (200).' })
    expect(card.bars.map((b) => b.text)).toEqual(['60 USD', '30 USD', '10 USD'])
    expect(monthCard(data({ costs: [cost('A', 40), cost('B', 30), cost('C', 30), cost('D', 9, { period: 'once' })] })).title).toBe('A y B son el 70% de lo que pagas')
    expect(monthCard(data({ costs: [cost('A', 5)] })).title).toBe('Todo lo que pagas es A')
  })
  it('says what moved from 5 USD on, and only what pushed that way', () => {
    expect(monthCard(data({ moves: [{ provider: 'Alfa', was: 40, is: 60 }, { provider: 'Beta', was: 33, is: 30 }] })).moved).toBe('El mes pasado eran 83 USD. Suben 17: Alfa.')
    expect(monthCard(data({ moves: [{ provider: 'Viejo', was: 20, is: 0 }] })).moved).toBe('El mes pasado eran 120 USD. Bajan 20: Viejo.')
    expect(monthCard(data({ moves: [{ provider: 'Alfa', was: 56, is: 60 }] })).moved).toBeNull()
  })
})

describe('limits', () => {
  it('green under 75%, red from 90% only when it can stop', () => {
    expect([limit(74, 100), limit(75, 100), limit(90, 100), limit(95, 100, { passed: 'billed' }), limit(300, 100, { passed: 'billed' })].map((l) => row(l).tone)).toEqual(['green', 'yellow', 'red', 'yellow', 'yellow'])
    expect(row(limit(300, 100, { passed: 'billed' }))).toMatchObject({ chip: '300, el plan incluye 100', fill: 1, detail: 'Si se pasa, lo que sobra se cobra aparte. Revisado el 10 de enero.' })
  })
  it('yellow when the pace gets there before it renews', () => {
    expect(reachedOn(30, 100, '2027-01-01', '2027-02-01', '2027-01-10')).toBe('2027-01-31')
    expect(reachedOn(20, 100, '2027-01-01', '2027-02-01', '2027-01-10')).toBeNull()
    expect(reachedOn(30, 100, '2027-01-08', '2027-02-08', '2027-01-10')).toBeNull()
    expect(row(limit(30, 100, { cycle_start: '2027-01-01', renews_on: '2027-02-01' }))).toMatchObject({ tone: 'yellow', detail: expect.stringContaining('A este ritmo se llega cerca del 31 de enero, antes de que se renueve el 1 de febrero.') })
  })
  it('never green after 7 days without looking', () => {
    expect(row(limit(10, 100), '2027-01-17').tone).toBe('green')
    expect(row(limit(10, 100), '2027-01-18')).toMatchObject({ tone: null, detail: expect.stringContaining('Sin revisar desde el 10 de enero.') })
    expect(row(limit(95, 100), '2027-01-18').tone).toBe('red')
  })
  it('grey once it renewed, whatever it said before', () => {
    const old = limit(95, 100, { reviewed_on: '2027-01-15', renews_on: '2027-01-16', cycle_start: '2026-12-16' })
    expect(row(old, '2027-01-15').tone).toBe('red')
    expect(row(old, '2027-01-16')).toMatchObject({ tone: null, detail: 'Se renovó el 16 de enero. Falta revisarlo.', todo: '' })
    expect(row({ ...old, reviewed_on: '2027-01-16' }, '2027-01-17').tone).toBe('red')
  })
  it('a balance, by how long it lasts', () => {
    const b = (used: number, left: number) => row(limit(used, left, { kind: 'balance' }))
    expect([b(10, 40), b(10, 14), b(10, 4), b(0, 5), b(0, 0)].map((r) => r.tone)).toEqual(['green', 'yellow', 'red', 'green', 'red'])
    expect(b(10, 40).detail).toBe('En 30 días se usaron 10 USD: alcanza para unos 4 meses. Sin saldo, el servicio se frena. Revisado el 10 de enero.')
  })
  it('red first, and the emails Hockia counts itself', () => {
    const rows = limitRows(data({ limits: [limit(10, 100, { id: 'g', name: 'G' }), limit(99, 100, { id: 'r', name: 'R' })], emails: { limit: 1000, used: 800, hold_pct: 95, cycle_start: '2026-12-16T15:00:00Z', cycle_end: '2027-01-16T15:00:00Z' } }))
    expect(rows.map((r) => [r.key, r.tone, !!r.limit])).toEqual([['r', 'red', true], ['emails', 'yellow', false], ['g', 'green', true]])
  })
})

describe('Hoy', () => {
  it('a red limit, a yearly payment within 30 days, and the monthly look from the 2nd', () => {
    expect(costAttention(data())).toEqual([])
    const d = data({ today: '2027-02-20', limits: [limit(95, 100, { reviewed_on: '2027-02-20' })] })
    expect(costAttention(d).map((r) => [r.tone, r.title])).toEqual([['red', 'Uno: pedidos: 95 de 100'], ['yellow', 'Gama se renueva el 20 de marzo'], ['yellow', 'Falta confirmar los gastos de febrero']])
    expect(costAttention(data({ today: '2027-02-01' }))).toEqual([])
    expect(costAttention(data({ costs: [], confirmed_on: null }))).toEqual([])
  })
})

describe('limits to read again', () => {
  const review = (today: string, ...limits: CostLimit[]) => costAttention(data({ today, limits, confirmed_on: today })).filter((r) => r.key === 'review-limits').map((r) => r.title)
  it('a week for one that needed care, a month for any, at once when it renewed', () => {
    expect(review('2027-01-17', limit(80, 100))).toEqual([]); expect(review('2027-01-18', limit(80, 100))).toEqual(['Falta revisar 1 límite'])
    expect(review('2027-02-09', limit(10, 100))).toEqual([]); expect(review('2027-02-10', limit(10, 100))).toEqual(['Falta revisar 1 límite'])
    expect(review('2027-01-12', limit(10, 100, { renews_on: '2027-01-12' }), limit(5, 0, { kind: 'balance', reviewed_on: '2027-01-01' }))).toEqual(['Falta revisar 2 límites'])
  })
  it('a renewed limit is not red in Hoy', () => {
    expect(costAttention(data({ today: '2027-01-17', limits: [limit(95, 100, { renews_on: '2027-01-16' })] })).map((r) => r.tone)).toEqual(['yellow'])
  })
})

describe('the page', () => {
  const open = async (d = data()) => { h.get.mockResolvedValue(d); render(<MemoryRouter><AdminCosts /></MemoryRouter>); await screen.findByRole('heading', { name: 'Límites de cada plan' }) }
  beforeEach(() => { Object.values(h).forEach((f) => f.mockReset().mockResolvedValue('x')) })

  it('corrects an amount and reads again', async () => {
    await open()
    fireEvent.click(screen.getByRole('button', { name: 'Editar Beta' }))
    const panel = screen.getByRole('dialog', { name: 'Editar gasto' })
    fireEvent.change(within(panel).getByLabelText('Importe en dólares'), { target: { value: 'nada' } })
    fireEvent.click(within(panel).getByRole('button', { name: 'Guardar' }))
    expect(await within(panel).findByRole('alert')).toHaveTextContent('Escribe el importe'); expect(h.save).not.toHaveBeenCalled()
    fireEvent.change(within(panel).getByLabelText('Importe en dólares'), { target: { value: '31,50' } })
    fireEvent.click(within(panel).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(h.save).toHaveBeenCalledWith('Beta', expect.objectContaining({ amount: '31.5', period: 'month', next_on: null })))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull()); expect(h.get).toHaveBeenCalledTimes(2)
  })
  it('asks before losing changes and before deleting', async () => {
    await open()
    fireEvent.click(screen.getByRole('button', { name: 'Editar Alfa' }))
    fireEvent.change(screen.getByLabelText('Nota'), { target: { value: 'x' } })
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    fireEvent.click(screen.getByRole('button', { name: 'Seguir editando' }))
    expect(screen.getByLabelText('Nota')).toHaveValue('x')
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar' })); expect(h.remove).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Sí, eliminar' }))
    await waitFor(() => expect(h.remove).toHaveBeenCalledWith('Alfa'))
  })
  it('keeps what was typed when saving fails', async () => {
    h.saveLimit.mockRejectedValue(new Error('x'))
    await open()
    fireEvent.click(screen.getByRole('button', { name: 'Agregar un límite' }))
    for (const [label, value] of [['Qué se mide', 'Fotos'], ['Usado hasta hoy', '1.200'], ['Tope del plan', '5.000']]) fireEvent.change(screen.getByLabelText(label), { target: { value } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo guardar'); expect(screen.getByLabelText('Qué se mide')).toHaveValue('Fotos')
    expect(h.saveLimit).toHaveBeenCalledWith(null, expect.objectContaining({ used: '1200', allowance: '5000', cycle_start: null }))
  })
  it('says what deleting a limit does, and when it fails', async () => {
    h.removeLimit.mockRejectedValue(new Error('x'))
    await open(data({ limits: [limit(10, 100)] }))
    fireEvent.click(screen.getByRole('button', { name: 'Editar Uno: pedidos' })); fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }))
    expect(screen.getByText('¿Eliminar Uno: pedidos? Hockia deja de avisarte si se acerca.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Sí, eliminar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo eliminar. Prueba de nuevo.')
  })
  it('dates the last change of the amount, with its period', async () => {
    await open(data({ costs: [cost('Alfa', 60, { before: { amount: 30, period: 'month', on: '2027-01-03' } })] }))
    fireEvent.click(screen.getByRole('button', { name: 'Editar Alfa' }))
    expect(screen.getByText('Último cambio: el 3 de enero. Antes eran 30 USD por mes.')).toBeInTheDocument()
  })
  it('confirms the month', async () => {
    await open(data({ confirmed_on: null }))
    fireEvent.click(screen.getByRole('button', { name: 'Sí, confirmar' }))
    await waitFor(() => expect(h.confirm).toHaveBeenCalled())
  })
  it('never shows 0 when it could not read', async () => {
    h.get.mockRejectedValue(new Error('x'))
    render(<MemoryRouter><AdminCosts /></MemoryRouter>)
    expect(await screen.findByText('No pudimos leer los gastos')).toBeInTheDocument(); expect(screen.queryByText(/USD/)).toBeNull()
    expect(sectionOf('/admin/costs', '')).toBe('gastos')
  })
})
