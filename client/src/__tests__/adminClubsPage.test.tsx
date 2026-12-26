import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { crestsCard, headLine, inviteTitle, ownerBlock, saveError, todoRows, whyNotDelete, type ClubDetail, type ClubRow, type ClubsData } from '@/features/admin/lib/clubsPage'

const api = vi.hoisted(() => ({ getClubsPage: vi.fn(), listClubs: vi.fn(), getClub: vi.fn(), similarClubs: vi.fn(), findClubAccounts: vi.fn(), setClubOwner: vi.fn(), uploadCrest: vi.fn(), dropUnsavedCrest: vi.fn(), crestProblem: vi.fn() }))
const admin = vi.hoisted(() => ({ createWorldClub: vi.fn(), updateWorldClub: vi.fn(), deleteWorldClub: vi.fn(), deleteReplacedCrest: vi.fn(), getAllCountries: vi.fn(), getWorldLeagues: vi.fn(), getWorldProvinces: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/features/admin/api/clubsApi', () => api)
vi.mock('@/features/admin/api/adminApi', () => admin)
import { AdminClubsHome } from '@/features/admin/pages/AdminClubsHome'

const row = (over: Partial<ClubRow>): ClubRow => ({ id: 'c1', name: 'Club Uno', country: 'ES', crest: null, members: 6, owned: false, women: 'Liga A', men: null, ...over })
const DATA: ClubsData = {
  head: { clubs: 631, added: 265, leagues: 50, regions: 7, countries: [{ id: 1, code: 'ES', n: 40 }, { id: 2, code: 'GB', n: 22 }] },
  claims: { n: 50, week: 16, different: 1, oldest: '2026-01-01T00:00:00Z' },
  pairs: { n: 32, example: { a: 'Club Dos', b: 'Club Dos', a_country: 'GB-ENG', b_country: 'GB' } },
  outside: { n: 25, published: 3 }, uk: { n: 22, country_id: 2, twice: 3 },
  crests: { chosen: 480, with: 80, rows: [row({}), row({ id: 'c2', name: 'Club Con Cuenta', members: 5, owned: true })] },
  invite: { n: 21, rows: [row({})] },
}
const CLUB: ClubDetail = { id: 'c1', name: 'Club Uno', crest: null, country_id: 1, region_id: null, women_league_id: 5, men_league_id: null, region: null, women: 'Liga A', men: null, members: 6, owner: null, uses: { members: 6, careers: 2, opportunities: 0 } }

beforeEach(() => {
  Object.values({ ...api, ...admin }).forEach((f) => f.mockReset())
  api.getClubsPage.mockResolvedValue(DATA)
  api.listClubs.mockResolvedValue({ total: 60, rows: [row({}), row({ id: 'c3', name: 'Club Tres', owned: true, women: null })] })
  api.getClub.mockResolvedValue(CLUB); api.similarClubs.mockResolvedValue([]); api.crestProblem.mockReturnValue(null)
  admin.getAllCountries.mockResolvedValue([{ id: 1, code: 'ES', name: 'Spain' }, { id: 3, code: 'DE', name: 'Germany' }])
  admin.getWorldProvinces.mockResolvedValue([]); admin.getWorldLeagues.mockResolvedValue([{ id: 5, name: 'Liga A' }, { id: 6, name: 'Liga B' }])
  admin.updateWorldClub.mockResolvedValue(undefined)
})
const show = () => render(<MemoryRouter><AdminClubsHome /></MemoryRouter>)
const edit = async () => { show(); fireEvent.click(await screen.findByRole('button', { name: 'Editar Club Uno' })); return within(await screen.findByTestId('club-panel')) }

describe('Clubes in words', () => {
  it('says the head, what waits and the cards', () => {
    expect(headLine(DATA.head!)).toBe('El directorio de World: 631 clubes de 2 países. 265 los sumaron los miembros en los últimos 30 días.')
    const { rows, failed } = todoRows(DATA, new Date('2026-01-20').getTime())
    expect(failed).toEqual([])
    expect(rows.map((r) => [r.title, r.detail])).toEqual([
      ['50 clubes reclamados, sin revisar', 'Hockia se los dio al momento a quien los pidió. 16 son de esta semana, y conviene mirar uno primero.'],
      ['32 pares de clubes parecen repetidos', 'Por ejemplo, Club Dos está en Inglaterra y también en Reino Unido.'],
      ['25 clubes con cuenta no están en el directorio', '3 de ellos ya publicaron oportunidades.'],
      ['22 clubes figuran en Reino Unido', 'Los demás están en Inglaterra, Escocia, Gales o Irlanda del Norte. Por eso 3 clubes están dos veces.'],
    ])
    expect(rows[0].late).toBe(true)
    expect(crestsCard(DATA.crests!)).toEqual({ title: '17% de los miembros tiene el escudo de su club', detail: 'De 480 que eligieron su club. Con estos 2 escudos se suman 11 miembros.' })
    expect(inviteTitle(1)).toBe('1 club tiene 3 miembros o más y nadie lo administra')
  })
  it('one of each, nothing, and what could not be read', () => {
    const one = todoRows({ ...DATA, claims: { n: 1, week: 0, different: 1, oldest: '2026-01-19T00:00:00Z' }, pairs: { n: 0, example: null }, outside: null, uk: { n: 0, country_id: 2, twice: 0 } }, new Date('2026-01-20').getTime())
    expect(one.rows).toHaveLength(1)
    expect(one.rows[0]).toMatchObject({ title: '1 club reclamado, sin revisar', detail: 'Hockia se lo dio al momento a quien lo pidió. Conviene mirar uno primero.', late: false })
    expect(one.failed).toEqual(['las cuentas sin club'])
  })
  it('why it cannot be deleted, and refusals', () => {
    expect(whyNotDelete(CLUB)).toBe('No se puede eliminar porque está en 6 perfiles y 2 trayectorias.')
    expect(whyNotDelete({ ...CLUB, uses: { members: 0, careers: 0, opportunities: 0 } })).toBeNull()
    expect(whyNotDelete({ ...CLUB, owner: { id: 'o', name: 'A', photo: null } })).toContain('una cuenta lo administra')
    expect(ownerBlock('has_club', 'Club Dos')).toBe('Esa cuenta ya administra Club Dos. Quítasela primero.')
    expect(saveError(new Error('duplicate key value'))).toContain('Ya hay un club con ese nombre')
  })
})

describe('Clubes, the page', () => {
  it('shows each part, and one that failed never as zero', async () => {
    api.getClubsPage.mockResolvedValue({ ...DATA, invite: null, uk: null })
    show()
    expect(await screen.findByText('50 clubes reclamados, sin revisar')).toBeInTheDocument()
    expect(screen.getByText(/No se pudo calcular: los de Reino Unido/)).toBeInTheDocument()
    expect(screen.getAllByText('No se pudo calcular')).toHaveLength(1)
    expect(document.body.textContent).not.toMatch(/—|undefined|NaN|null/)
  })
  it('filters start at the first page, and the UK row filters the directory', async () => {
    show()
    fireEvent.click(await screen.findByRole('button', { name: 'Siguiente' }))
    await waitFor(() => expect(api.listClubs).toHaveBeenLastCalledWith(expect.anything(), 25, 25))
    fireEvent.click(await screen.findByRole('button', { name: 'Corregir' }))
    await waitFor(() => expect(api.listClubs).toHaveBeenLastCalledWith(expect.objectContaining({ country: 2, search: '' }), 25, 0))
    fireEvent.click(screen.getByRole('button', { name: 'Ver los 21' }))
    await waitFor(() => expect(api.listClubs).toHaveBeenLastCalledWith(expect.objectContaining({ country: null, invite: true }), 25, 0))
  })
  it('uploads a missing crest; a club with an account opens its panel instead', async () => {
    api.uploadCrest.mockResolvedValue('https://x/new.png')
    show()
    fireEvent.click(await screen.findByRole('button', { name: 'Subir el escudo de Club Uno' }))
    fireEvent.change(screen.getByLabelText('Archivo del escudo'), { target: { files: [new File(['x'], 'a.png', { type: 'image/png' })] } })
    await waitFor(() => expect(admin.updateWorldClub).toHaveBeenCalledWith('c1', { avatar_url: 'https://x/new.png' }))
    expect(await screen.findByText(/Club Uno ya tiene su escudo/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Subir el escudo de Club Con Cuenta' }))
    expect(await screen.findByTestId('club-panel')).toBeInTheDocument()
  })
})

describe('Clubes, the panel', () => {
  it('saves what changed, and keeps what was typed when it fails', async () => {
    admin.updateWorldClub.mockRejectedValueOnce(new Error('duplicate key'))
    const p = await edit()
    const name = await p.findByLabelText('Nombre')
    expect(p.getByRole('button', { name: 'Guardar' })).toBeDisabled()
    fireEvent.change(name, { target: { value: 'Club Corregido' } })
    fireEvent.click(p.getByRole('button', { name: 'Guardar' }))
    expect(await p.findByRole('alert')).toHaveTextContent('Ya hay un club con ese nombre')
    expect(name).toHaveValue('Club Corregido')
    fireEvent.click(p.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(admin.updateWorldClub).toHaveBeenLastCalledWith('c1', { club_name: 'Club Corregido', country_id: 1, province_id: null, women_league_id: 5, men_league_id: null }))
    await waitFor(() => expect(screen.queryByTestId('club-panel')).toBeNull())
    expect(screen.getByText('Listo. Club Corregido quedó corregido.')).toBeInTheDocument()
  })
  it('another country empties the leagues and says so; leaving asks', async () => {
    const p = await edit()
    await p.findByRole('option', { name: 'Alemania' })
    fireEvent.change(p.getByLabelText('País'), { target: { value: '3' } })
    expect(p.getByText(/quedaron vacías/)).toBeInTheDocument()
    fireEvent.click(p.getByRole('button', { name: 'Cancelar' }))
    expect(p.getByText('Hay cambios sin guardar. ¿Salir y perderlos?')).toBeInTheDocument()
    fireEvent.click(p.getByRole('button', { name: 'Seguir editando' }))
    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.click(p.getByRole('button', { name: 'Salir sin guardar' }))
    expect(screen.queryByTestId('club-panel')).toBeNull()
    expect(admin.updateWorldClub).not.toHaveBeenCalled()
  })
  it('gives the club to an account found by name, never to one that has another', async () => {
    api.findClubAccounts.mockResolvedValue([{ id: 'a1', name: 'Cuenta Libre', photo: null, country: 'ES', club: null }, { id: 'a2', name: 'Cuenta Ocupada', photo: null, country: 'ES', club: 'Club Dos' }])
    api.setClubOwner.mockResolvedValue({ done: true })
    const p = await edit()
    fireEvent.change(await p.findByLabelText(/Buscar una cuenta/), { target: { value: 'cuenta' } })
    expect(await p.findByText('Ya administra Club Dos')).toBeInTheDocument()
    expect(p.queryByRole('button', { name: 'Dárselo a Cuenta Ocupada' })).toBeNull()
    fireEvent.click(p.getByRole('button', { name: 'Dárselo a Cuenta Libre' }))
    await waitFor(() => expect(api.setClubOwner).toHaveBeenCalledWith('c1', 'a1'))
  })
  it('takes it back only after asking, and deletes only what nobody uses', async () => {
    api.getClub.mockResolvedValue({ ...CLUB, owner: { id: 'a1', name: 'Cuenta', photo: 'https://x/p.png' } })
    api.setClubOwner.mockResolvedValue({ done: true })
    const p = await edit()
    fireEvent.click(await p.findByRole('button', { name: 'Quitar' }))
    expect(api.setClubOwner).not.toHaveBeenCalled()
    expect(p.queryByRole('button', { name: 'Eliminar el club' })).toBeNull()
    fireEvent.click(within(p.getByRole('group')).getByRole('button', { name: 'Quitar' }))
    await waitFor(() => expect(api.setClubOwner).toHaveBeenCalledWith('c1', null))
  })
  it('adding warns about a similar club and opens it', async () => {
    api.similarClubs.mockResolvedValue([{ id: 'c9', name: 'Club Parecido', country: 'ES' }])
    show()
    fireEvent.click(await screen.findByRole('button', { name: 'Agregar un club' }))
    const p = within(await screen.findByTestId('club-panel'))
    await p.findByRole('option', { name: 'España' })
    fireEvent.change(p.getByLabelText('Nombre'), { target: { value: 'Club Parec' } })
    fireEvent.change(p.getByLabelText('País'), { target: { value: '1' } })
    fireEvent.click(await p.findByRole('button', { name: 'Abrirlo: Club Parecido' }))
    await waitFor(() => expect(api.getClub).toHaveBeenCalledWith('c9'))
  })
})
