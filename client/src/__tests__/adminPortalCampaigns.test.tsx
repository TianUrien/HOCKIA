import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ getCampaigns: vi.fn(), markCampaignFine: vi.fn(), takeDownCampaign: vi.fn() }))
vi.mock('@/features/admin/api/campaignsApi', () => api)
vi.mock('@/lib/supabase', () => ({ supabase: {} }))

import { AdminBrandOffers } from '@/features/admin/pages/AdminBrandOffers'
import {
  TAKEDOWN_REASONS, campaignAttention, datesText, howLong, reasonFor, stateText, webAddress, whereText, whoText,
  type Campaign, type CampaignAlert, checksFor, kindText } from '@/features/admin/lib/campaigns'

const NOW = '2027-01-05T12:00:00Z'
const alert = (over: Partial<NonNullable<CampaignAlert['oldest']>> = {}, waiting = 1): CampaignAlert => ({
  read_at: NOW, waiting, oldest: { title: 'Camp de verano', brand: 'Camp Norte', since: '2027-01-05T10:00:00Z', why: 'new', visible: true, ...over },
})
const campaign = (over: Partial<Campaign> = {}): Campaign => ({
  kind: null,
  id: 'c1', version: '2027-01-05T10:00:00.123456+00:00', title: 'Camp de verano', body: '450 £ en total.', image_url: null, link_url: 'https://campnorte.example/',
  perk: null, promo_code: null, everywhere: false, regions: [], countries: ['GB', 'IE', 'BE'], area: null, roles: ['player'],
  starts_at: '2027-01-05T00:00:00Z', ends_at: '2027-01-19T00:00:00Z', since: '2027-01-05T10:00:00Z', why: 'new', looked_at: null, looked_by: null,
  taken_down_at: null, takedown_reason: null, brand: 'Camp Norte', brand_slug: 'camp-norte', brand_language: 'es', brand_test: false, first: true, ...over,
})
const answer = (over: object = {}) => ({ read_at: NOW, review: [], live: [], down: [], ...over })
const page = () => render(<MemoryRouter><AdminBrandOffers /></MemoryRouter>)

describe('what a campaign promotes', () => {
  it('is said first, and scholarship advice has one more thing to look at', () => {
    expect(kindText({ kind: null })).toBe('Marca o productos')
    expect(kindText({ kind: 'scholarship_advice' })).toBe('Asesoría de becas')
    expect(checksFor({ kind: 'camp' })).toHaveLength(5)
    expect(checksFor({ kind: 'scholarship_advice' })).toContain('Que haya respondido por escrito las preguntas de Legal')
  })
})

describe('the row in Hoy', () => {
  it('names the one campaign, says members see it, and opens the page', () => {
    expect(campaignAttention(alert())).toEqual([expect.objectContaining({
      tone: 'yellow', title: '1 campaña nueva de una marca', detail: '“Camp de verano”, de Camp Norte, hace 2 horas. Los miembros ya la ven.', action: 'Revisar', to: '/admin/offers',
    })])
  })
  it('counts several in one row, by the oldest', () => {
    expect(campaignAttention(alert({}, 3))[0]).toMatchObject({ title: '3 campañas de marcas por revisar', detail: 'La más antigua es de hace 2 horas.' })
  })
  it('turns red after 24 hours, not at 24', () => {
    expect(campaignAttention(alert({ since: '2027-01-04T12:00:00Z' }))[0].tone).toBe('yellow')
    expect(campaignAttention(alert({ since: '2027-01-04T11:59:00Z' }))[0].tone).toBe('red')
  })
  it('says when it changed or came back, and nothing about members before it starts', () => {
    expect(campaignAttention(alert({ why: 'changed' }))[0]).toMatchObject({ title: '1 campaña de una marca por revisar', detail: '“Camp de verano”, de Camp Norte, cambió hace 2 horas. Los miembros ya la ven.' })
    expect(campaignAttention(alert({ why: 'again', visible: false }))[0].detail).toBe('“Camp de verano”, de Camp Norte, volvió a publicarse hace 2 horas.')
  })
  it('is not there with nothing waiting', () => { expect(campaignAttention({ read_at: NOW, waiting: 0, oldest: null })).toEqual([]) })
})

describe('the words of a campaign', () => {
  it('time', () => {
    expect([howLong('2027-01-05T11:30:00Z', NOW), howLong('2027-01-05T11:00:00Z', NOW), howLong('2027-01-04T12:00:00Z', NOW), howLong('2027-01-02T12:00:00Z', NOW)]).toEqual(['menos de una hora', '1 hora', '1 día', '3 días'])
  })
  it('joins with "e" before the sound i', () => {
    const at = (...countries: string[]) => whereText({ everywhere: false, regions: [], countries, area: null })
    expect(at('GB', 'IE')).toBe('Quienes viven en Reino Unido e Irlanda')
    expect(at('GB', 'IN')).toContain(' e India')
    expect(at('GB', 'IR')).toContain(' e Irán')
    expect(at('IE', 'GB')).toBe('Quienes viven en Irlanda y Reino Unido')
  })

  it('where, who and dates', () => {
    expect(whereText(campaign())).toBe('Quienes viven en Reino Unido, Irlanda y Bélgica')
    expect(whereText(campaign({ regions: ['Europe'], countries: ['AR'], area: 'Rosario' }))).toBe('Quienes viven en Europa y Argentina, solo en Rosario')
    expect(whereText(campaign({ everywhere: true, countries: [] }))).toBe('Todo el mundo')
    expect(whoText(['player', 'coach'])).toBe('Jugadores/as y entrenadores/as')
    expect(datesText('2027-01-05T00:00:00Z', '2027-01-19T00:00:00Z')).toBe('Del 5 al 19 de enero')
    expect(datesText('2026-12-28T00:00:00Z', '2027-01-11T00:00:00Z')).toBe('Del 28 de diciembre al 11 de enero')
    expect(datesText('2027-01-05T00:00:00Z', null)).toBe('Desde el 5 de enero, sin fecha de fin')
  })
  it('state', () => {
    expect(stateText(campaign(), 'review', NOW)).toBe('Sin revisar, publicada hace 2 horas')
    expect(stateText(campaign({ why: null, looked_at: '2027-01-04T10:00:00Z', looked_by: 'Ana' }), 'live', NOW)).toBe('Revisada el 4 de enero por Ana')
    expect(stateText(campaign({ why: null, brand_slug: 'hockia' }), 'live', NOW)).toBe('Es de Hockia')
    expect(stateText(campaign({ why: null, taken_down_at: '2027-01-04T10:00:00Z' }), 'down', NOW)).toBe('Quitada el 4 de enero')
  })
  it('only opens a web address', () => {
    expect(webAddress('https://campnorte.example/')).toEqual({ href: 'https://campnorte.example/', text: 'campnorte.example' })
    expect([webAddress('javascript:alert(1)'), webAddress('no es un enlace'), webAddress(null)]).toEqual([null, null, null])
  })
  it('a reason is in the language of the brand; English when unknown; never over the limit', () => {
    expect(reasonFor('El enlace no abre', 'es')).toMatch(/^El enlace/)
    expect(reasonFor('El enlace no abre', null)).toMatch(/^The link/)
    for (const r of TAKEDOWN_REASONS) { expect(r.es.length).toBeLessThan(500); expect(r.en.length).toBeLessThan(500) }
  })
})

describe('the page', () => {
  beforeEach(() => { Element.prototype.scrollIntoView = vi.fn(); Object.values(api).forEach((f) => f.mockReset()) })

  it('shows the campaign as a member sees it, what to look at, and marks it as fine', async () => {
    api.getCampaigns.mockResolvedValueOnce(answer({ review: [campaign()] })).mockResolvedValue(answer())
    api.markCampaignFine.mockResolvedValue('done')
    page()
    expect(await screen.findByRole('heading', { level: 2, name: 'Camp de verano' })).toBeInTheDocument()
    expect(screen.getByText('Camp Norte, primera campaña de esta marca')).toBeInTheDocument()
    expect(screen.getByText('Que diga el precio total')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /campnorte\.example/ })).toHaveAttribute('rel', expect.stringContaining('nofollow'))
    fireEvent.click(screen.getByRole('button', { name: 'Está bien' }))
    expect(await screen.findByText('Revisada. Ya no aparece en Hoy.')).toBeInTheDocument()
    expect(api.markCampaignFine).toHaveBeenCalledWith('c1', '2027-01-05T10:00:00.123456+00:00')
    expect(await screen.findByText('No hay campañas por revisar')).toBeInTheDocument()
  })

  it('reads again when the brand changed it meanwhile', async () => {
    api.getCampaigns.mockResolvedValueOnce(answer({ review: [campaign()] })).mockResolvedValue(answer({ review: [campaign({ version: 'v2', title: 'Otro título' })] }))
    api.markCampaignFine.mockResolvedValue('changed')
    page()
    fireEvent.click(await screen.findByRole('button', { name: 'Está bien' }))
    expect(await screen.findByText('Esta campaña cambió mientras la mirabas. Mírala otra vez.')).toBeInTheDocument()
    expect(await screen.findByRole('heading', { level: 2, name: 'Otro título' })).toBeInTheDocument()
  })

  it('keeps the campaign and says so when it could not be saved', async () => {
    api.getCampaigns.mockResolvedValue(answer({ review: [campaign()] }))
    api.markCampaignFine.mockRejectedValue(new Error('offline'))
    page()
    fireEvent.click(await screen.findByRole('button', { name: 'Está bien' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos confirmar si se guardó.')
    expect(screen.getByRole('button', { name: 'Está bien' })).toBeEnabled()
  })

  it('takes it down with a reason in the language of the brand', async () => {
    api.getCampaigns.mockResolvedValueOnce(answer({ review: [campaign()] })).mockResolvedValue(answer())
    api.takeDownCampaign.mockResolvedValue('taken_down')
    page()
    fireEvent.click(await screen.findByRole('button', { name: 'Quitar' }))
    const sheet = await screen.findByRole('dialog')
    const confirm = within(sheet).getByRole('button', { name: 'Quitar y avisar a la marca' })
    expect(confirm).toBeDisabled()
    expect(within(sheet).getByText(/Esta marca usa Hockia en español/)).toBeInTheDocument()
    fireEvent.click(within(sheet).getByRole('button', { name: 'El enlace no abre' }))
    fireEvent.click(confirm)
    await waitFor(() => expect(api.takeDownCampaign).toHaveBeenCalledWith('c1', reasonFor('El enlace no abre', 'es')))
    expect(await screen.findByText('Quitada. La marca ya recibió el motivo.')).toBeInTheDocument()
  })

  it('shows the earlier reason when it was published again', async () => {
    api.getCampaigns.mockResolvedValue(answer({ review: [campaign({ why: 'again', takedown_reason: 'Falta el precio total.' })] }))
    page()
    expect(await screen.findByText('La quitaste antes por este motivo')).toBeInTheDocument()
    expect(screen.getByText('Falta el precio total.')).toBeInTheDocument()
  })

  it('keeps the three lists apart, with their counts', async () => {
    api.getCampaigns.mockResolvedValue(answer({ review: [campaign()], live: [campaign({ id: 'c2', title: 'Palos', why: null, looked_at: NOW })], down: [campaign({ id: 'c3', title: 'Apuestas', why: null, taken_down_at: NOW, takedown_reason: 'No está permitida.' })] }))
    page()
    // Members see both, so "Publicadas" lists both, the one to look at first.
    fireEvent.click(await screen.findByRole('button', { name: 'Publicadas 2' }))
    expect(screen.getByRole('heading', { level: 2, name: 'Camp de verano' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Está bien' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^Palos/ }))
    expect(screen.getByRole('heading', { level: 2, name: 'Palos' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Está bien' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Quitadas 1' }))
    expect(screen.getByText('Motivo que recibió la marca')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Quitar' })).toBeNull()
  })

  it('is red once it waited more than 24 hours, in the list and in the campaign', async () => {
    api.getCampaigns.mockResolvedValue(answer({ review: [campaign({ since: '2027-01-03T10:00:00Z' }), campaign({ id: 'c2', title: 'Palos' })] }))
    page()
    const late = await screen.findAllByText('Sin revisar, publicada hace 2 días')
    expect(late).toHaveLength(2)
    for (const el of late) expect(el.className).toContain('#B01818')
    expect(screen.getByText('Sin revisar, publicada hace 2 horas').className).not.toContain('#B01818')
  })

  it('opens the next one at its top after a decision', async () => {
    api.getCampaigns.mockResolvedValueOnce(answer({ review: [campaign(), campaign({ id: 'c2', title: 'Palos' })] })).mockResolvedValue(answer({ review: [campaign({ id: 'c2', title: 'Palos' })] }))
    api.markCampaignFine.mockResolvedValue('done')
    page()
    fireEvent.click(await screen.findByRole('button', { name: 'Está bien' }))
    const next = await screen.findByRole('heading', { level: 2, name: 'Palos' })
    await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ block: 'start' }))
    expect(document.activeElement).toContainElement(next)
    expect(document.activeElement).toHaveTextContent('Revisada. Ya no aparece en Hoy.')
  })

  it('says it could not read, never "nothing to review"', async () => {
    api.getCampaigns.mockRejectedValueOnce(new Error('down')).mockResolvedValue(answer())
    page()
    expect(await screen.findByText('No se pudo calcular')).toBeInTheDocument()
    expect(screen.queryByText('No hay campañas por revisar')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Probar de nuevo' }))
    expect(await screen.findByText('No hay campañas por revisar')).toBeInTheDocument()
  })
})
