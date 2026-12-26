import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactElement } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { assignedText, canTake, countryNote, elsewhereText, missingLeagues, shortDate, splitClaims, whyInUse, type League, type LeaguesData, type OpenClaim, type OutsideAccount } from '@/features/admin/lib/clubsPage'

const api = vi.hoisted(() => ({ listOpenClaims: vi.fn(), reviewClaims: vi.fn(), revokeClaim: vi.fn(), setClubOwner: vi.fn(), listOutsideAccounts: vi.fn(), addClubForAccount: vi.fn(), getLeagues: vi.fn(), clubsToAssign: vi.fn(), assignLeague: vi.fn(), moveLeague: vi.fn(), getClub: vi.fn() }))
const admin = vi.hoisted(() => ({ getAllCountries: vi.fn(), createWorldLeague: vi.fn(), updateWorldLeague: vi.fn(), deleteWorldLeague: vi.fn(), createWorldProvince: vi.fn(), updateWorldProvince: vi.fn(), deleteWorldProvince: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/features/admin/api/clubsApi', () => api)
vi.mock('@/features/admin/api/adminApi', () => admin)
import { AdminClubAccounts } from '@/features/admin/pages/AdminClubAccounts'
import { AdminClubClaims } from '@/features/admin/pages/AdminClubClaims'
import { AdminLeagues } from '@/features/admin/pages/AdminLeagues'

const claim = (id: string, over: Partial<OpenClaim> = {}): OpenClaim => ({ id, club_id: `c-${id}`, club: `Club ${id}`, country: 'ES', crest: null, account_id: `a-${id}`, account: `Cuenta ${id}`, at: '2026-12-23T12:00:00Z', pending: false, hidden: false, match: 'same', ...over })
const account = (id: string, over: Partial<OutsideAccount> = {}): OutsideAccount => ({ id, name: `Cuenta ${id}`, photo: null, since: '2026-10-02T12:00:00Z', published: false, country: 'ES', kind: 'none', club: null, ...over })
const league = (id: number, over: Partial<League> = {}): League => ({ id, name: `Liga ${id}`, tier: 1, country_id: 1, country: 'ES', region_id: null, region: null, women: 0, men: 0, clubs: 0, others: 0, under: 0, ...over })
const LEAGUES: LeaguesData = {
  clubs: 100,
  countries: [{ id: 1, code: 'ES', without: 30, leagues: 3, used: 20 }, { id: 2, code: 'NL', without: 17, leagues: 4, used: 0 }, { id: 3, code: 'FR', without: 5, leagues: 0, used: 0 }],
  leagues: [league(1, { women: 5, men: 7, clubs: 9, others: 2 }), league(2), league(3, { region_id: 8, region: 'Norte' })],
  regions: [{ id: 8, name: 'Norte', country_id: 1, country: 'ES', leagues: 1, clubs: 0, others: 0 }, { id: 9, name: 'Sur', country_id: 1, country: 'ES', leagues: 0, clubs: 0, others: 0 }],
}
beforeEach(() => {
  Object.values({ ...api, ...admin }).forEach((f) => f.mockReset())
  admin.getAllCountries.mockResolvedValue([{ id: 1, code: 'ES', name: 'Spain' }, { id: 3, code: 'FR', name: 'France' }])
  api.getLeagues.mockResolvedValue(LEAGUES)
})
const show = (page: ReactElement) => render(<MemoryRouter>{page}</MemoryRouter>)
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))

describe('the words of the lists', () => {
  it('claims to look at first: another name, still waiting, or a blocked account', () => {
    const { first, rest } = splitClaims([claim('1'), claim('2', { match: 'similar' }), claim('3', { match: 'different' }), claim('4', { pending: true }), claim('5', { hidden: true })])
    expect(first.map((c) => c.id)).toEqual(['3', '4', '5']); expect(rest.map((c) => c.id)).toEqual(['1', '2'])
  })
  it('dates, leagues that miss, and what can take one', () => {
    expect(shortDate('2026-12-23T12:00:00Z', new Date('2026-12-26'))).toBe('23 de diciembre')
    expect(shortDate('2025-12-23T12:00:00Z', new Date('2026-12-26'))).toBe('23 de diciembre de 2025')
    const m = missingLeagues(LEAGUES)
    expect(m.title).toBe('Al 52% de los clubes le falta la liga'); expect(m.detail).toBe('52 de 100. 47 están en países con ligas cargadas. Puedes asignarlas a varios clubes a la vez.')
    expect(countryNote(LEAGUES.countries[0], LEAGUES.leagues)).toBe('30 clubes sin liga.')
    expect(countryNote(LEAGUES.countries[0], [LEAGUES.leagues[2], league(4, { region_id: 9, region: 'Sur' })])).toBe('30 clubes sin liga. Las ligas cargadas son de Norte y Sur.')
    const clubs = [{ id: 'a', name: 'A', crest: null, region_id: null, women: false, men: false }, { id: 'b', name: 'B', crest: null, region_id: 8, women: false, men: false }, { id: 'c', name: 'C', crest: null, region_id: null, women: true, men: false }]
    const ids = (l: League, women: boolean, men: boolean) => { const p = canTake(clubs, l, women, men); return [p.here.map((c) => c.id), p.nowhere.map((c) => c.id), p.elsewhere] }
    expect(ids(LEAGUES.leagues[0], true, true)).toEqual([['a'], [], 1])
    expect(ids(LEAGUES.leagues[0], false, true)).toEqual([['a', 'c'], [], 1])
    expect(ids(LEAGUES.leagues[2], true, true)).toEqual([['b'], ['a'], 0])
    expect(elsewhereText(12, LEAGUES.leagues[2])).toBe('12 clubes no aparecen porque son de otra región.')
    expect(elsewhereText(1, LEAGUES.leagues[0])).toBe('1 club no aparece porque tiene una región, y esta liga es de todo el país.')
    expect(assignedText(2, 3, 'Liga 1')).toBe('Listo. 2 clubes en Liga 1. 1 quedó igual: ya tenía liga o hay otro con el mismo nombre en esa región.')
    expect(whyInUse('región', { clubs: 2, others: 0, leagues: 1 })).toBe('No se puede eliminar porque esta región tiene 1 liga y 2 clubes.')
    expect(whyInUse('liga', { clubs: 0, others: 0 })).toBeNull()
  })
})

describe('Clubes reclamados', () => {
  it('marks together only the rest, after a question', async () => {
    api.listOpenClaims.mockResolvedValue([claim('1'), claim('2', { match: 'similar' }), claim('3', { match: 'different' })]); api.reviewClaims.mockResolvedValue(2)
    show(<AdminClubClaims />)
    fireEvent.click(await screen.findByRole('button', { name: 'Marcar los 2 como revisados' }))
    expect(api.reviewClaims).not.toHaveBeenCalled()
    press('Marcarlos')
    await waitFor(() => expect(api.reviewClaims).toHaveBeenCalledWith(['1', '2']))
    expect(await screen.findByText('Listo. 2 reclamos quedaron revisados.')).toBeInTheDocument()
  })
  it('takes the club away after a question, and says when it changed meanwhile', async () => {
    api.listOpenClaims.mockResolvedValue([claim('3', { match: 'different' })]); api.revokeClaim.mockResolvedValue({ done: false, block: 'changed_later' })
    show(<AdminClubClaims />)
    fireEvent.click(await screen.findByRole('button', { name: /^Quitar: Club 3/ }))
    expect(screen.getByText('¿Quitarle Club 3 a Cuenta 3? El club vuelve a quedar sin reclamar. La cuenta no se borra, y puede elegir otro club. Hockia no le avisa.')).toBeInTheDocument()
    press('Quitar')
    expect(await screen.findByRole('alert')).toHaveTextContent('Ese reclamo cambió')
    expect(api.revokeClaim).toHaveBeenCalledWith('3')
  })
  it('one that waits gets its club; a blocked account does not', async () => {
    api.listOpenClaims.mockResolvedValue([claim('4', { pending: true }), claim('5', { pending: true, hidden: true })]); api.setClubOwner.mockResolvedValue({ done: true })
    show(<AdminClubClaims />)
    fireEvent.click(await screen.findByRole('button', { name: /^Darle el club: Club 4/ }))
    await waitFor(() => expect(api.setClubOwner).toHaveBeenCalledWith('c-4', 'a-4'))
    expect(screen.queryByRole('button', { name: /Darle el club: Club 5/ })).toBeNull()
  })
  it('a failed read is never an empty list', async () => {
    api.listOpenClaims.mockRejectedValue(new Error('x'))
    show(<AdminClubClaims />)
    expect(await screen.findByText('No se pudo calcular')).toBeInTheDocument()
    expect(screen.queryByText('No hay reclamos para revisar')).toBeNull()
  })
})

describe('Clubes con cuenta, fuera del directorio', () => {
  const CLUB = { id: 'c1', name: 'Club Uno', country: 'ES', crest: null, owner: null }
  it('links, adds, and asks before adding next to a similar one', async () => {
    api.listOutsideAccounts.mockResolvedValue([account('1', { kind: 'free', club: CLUB }), account('2'), account('3', { kind: 'similar', club: CLUB }), account('4', { country: null })])
    api.setClubOwner.mockResolvedValue({ done: true }); api.addClubForAccount.mockResolvedValue({ done: true })
    show(<AdminClubAccounts />)
    fireEvent.click(await screen.findByRole('button', { name: 'Vincular Cuenta 1' })); expect(api.setClubOwner).not.toHaveBeenCalled(); press('Vincular')
    await waitFor(() => expect(api.setClubOwner).toHaveBeenCalledWith('c1', '1'))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Agregar y vincular Cuenta 2' })).toBeEnabled())
    press('Agregar y vincular Cuenta 2'); press('Agregar')
    await waitFor(() => expect(api.addClubForAccount).toHaveBeenCalledWith('2', false))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Ver el parecido a Cuenta 3' })).toBeEnabled())
    press('Ver el parecido a Cuenta 3'); press('No, agregarlo aparte')
    await waitFor(() => expect(api.addClubForAccount).toHaveBeenCalledWith('3', true))
    // Without a country there is no place to add it to.
    expect(screen.queryByRole('button', { name: 'Agregar y vincular Cuenta 4' })).toBeNull()
  })
  it('compares the two accounts and changes nothing by itself', async () => {
    api.listOutsideAccounts.mockResolvedValue([account('1', { kind: 'taken', club: { ...CLUB, owner: { id: 'o', name: 'La otra', photo: null, since: '2026-03-01T12:00:00Z', published: true, hidden: true } } })])
    show(<AdminClubAccounts />)
    fireEvent.click(await screen.findByRole('button', { name: 'Comparar las dos cuentas de Cuenta 1' }))
    const p = within(await screen.findByTestId('compare-accounts'))
    expect(p.getByText('La otra')).toBeInTheDocument(); expect(p.getByText(/Ya publicó oportunidades/)).toBeInTheDocument()
    expect(p.getAllByRole('link', { name: /Abrir la cuenta/ })).toHaveLength(2)
    // The blocked one cannot be written to.
    expect(p.getAllByRole('link', { name: /Abrir el chat/ }).map((l) => l.getAttribute('href'))).toEqual(['/messages?new=1'])
    expect(api.setClubOwner).not.toHaveBeenCalled()
  })
})

describe('Ligas', () => {
  it('gives a league to the chosen clubs that can take it', async () => {
    api.clubsToAssign.mockResolvedValue([{ id: 'a', name: 'Club A', crest: null, region_id: null, women: false, men: false }, { id: 'b', name: 'Club B', crest: null, region_id: null, women: true, men: false }])
    api.assignLeague.mockResolvedValue(1)
    show(<AdminLeagues />)
    fireEvent.click(await screen.findByRole('button', { name: 'Asignar liga en España' }))
    const p = within(await screen.findByTestId('assign-league'))
    fireEvent.change(await p.findByLabelText('Liga'), { target: { value: '1' } })
    expect(p.queryByText('Club B')).toBeNull()
    fireEvent.click(p.getByRole('radio', { name: 'Solo hombres' }))
    fireEvent.click(p.getByRole('checkbox', { name: /Club A/ })); fireEvent.click(p.getByRole('checkbox', { name: /Club B/ }))
    // Club B has a women's league: with both, only Club A counts.
    fireEvent.click(p.getByRole('radio', { name: 'Mujeres y hombres' }))
    fireEvent.click(p.getByRole('button', { name: 'Asignar a 1 club' }))
    await waitFor(() => expect(api.assignLeague).toHaveBeenCalledWith(1, true, true, ['a']))
    expect(await screen.findByText('Listo. 1 club en Liga 1.')).toBeInTheDocument()
  })
  it('a league of a region: clubs without one are never chosen all at once', async () => {
    api.clubsToAssign.mockResolvedValue(['a', 'b', 'c'].map((id) => ({ id, name: `Club ${id}`, crest: null, region_id: id === 'c' ? null : 8, women: false, men: false }))); api.assignLeague.mockResolvedValue(2)
    show(<AdminLeagues />)
    fireEvent.click(await screen.findByRole('button', { name: 'Asignar liga en España' }))
    const p = within(await screen.findByTestId('assign-league'))
    fireEvent.change(await p.findByLabelText('Liga'), { target: { value: '3' } })
    expect(p.getByText('Si eliges uno, queda en Norte. Marca solo los que son de ahí.')).toBeInTheDocument()
    fireEvent.click(p.getByRole('button', { name: 'Elegir los 2' }))
    expect(p.getByRole('checkbox', { name: /Club c/ })).not.toBeChecked()
    fireEvent.click(p.getByRole('button', { name: 'Asignar a 2 clubes' }))
    await waitFor(() => expect(api.assignLeague).toHaveBeenCalledWith(3, true, true, ['a', 'b']))
  })
  it('one in use is not deleted: first everything goes to another of the same place', async () => {
    api.moveLeague.mockResolvedValue({ done: true, clubs: 9 })
    show(<AdminLeagues />)
    fireEvent.click(await screen.findByRole('button', { name: 'Editar Liga 1, España' }))
    const p = within(await screen.findByTestId('league-panel'))
    expect(p.getByText('No se puede eliminar porque esta liga tiene 9 clubes y 2 perfiles o búsquedas.')).toBeInTheDocument()
    expect(p.queryByRole('button', { name: 'Eliminar la liga' })).toBeNull(); expect(p.queryByLabelText('País')).toBeNull()
    expect(within(p.getByLabelText('Pasar todo a otra liga')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Elige una liga', 'Liga 2'])
    fireEvent.change(p.getByLabelText('Pasar todo a otra liga'), { target: { value: '2' } })
    fireEvent.click(p.getByRole('button', { name: 'Pasar a Liga 2' })); fireEvent.click(p.getByRole('button', { name: 'Pasarlos' }))
    await waitFor(() => expect(api.moveLeague).toHaveBeenCalledWith(1, 2))
    expect(await screen.findByText('Listo. 9 clubes de Liga 1 pasaron a Liga 2.')).toBeInTheDocument()
  })
  it('an empty one can go; a name that exists is said in plain words', async () => {
    admin.deleteWorldLeague.mockResolvedValue(undefined); admin.createWorldLeague.mockRejectedValue(new Error('A league with this name already exists in this location'))
    show(<AdminLeagues />)
    fireEvent.click(await screen.findByRole('button', { name: 'Editar Liga 2, España' }))
    press('Eliminar la liga'); press('Eliminar')
    await waitFor(() => expect(admin.deleteWorldLeague).toHaveBeenCalledWith(2))
    await waitFor(() => expect(screen.queryByTestId('league-panel')).toBeNull())
    press('Agregar una liga')
    const p = within(await screen.findByTestId('league-panel'))
    fireEvent.change(p.getByLabelText('Nombre'), { target: { value: 'Liga 1' } }); fireEvent.change(p.getByLabelText('País'), { target: { value: '1' } })
    fireEvent.click(p.getByRole('button', { name: 'Agregar' }))
    expect(await p.findByRole('alert')).toHaveTextContent('Ya hay una con ese nombre')
    expect(p.getByLabelText('Nombre')).toHaveValue('Liga 1')
  })
  it('a region with leagues stays, an empty one can go', async () => {
    show(<AdminLeagues />)
    fireEvent.click(await screen.findByRole('button', { name: 'Editar Norte, España' }))
    expect(screen.getByText('No se puede eliminar porque esta región tiene 1 liga.')).toBeInTheDocument()
    press('Cancelar'); press('Editar Sur, España')
    expect(screen.getByRole('button', { name: 'Eliminar la región' })).toBeInTheDocument()
  })
})
