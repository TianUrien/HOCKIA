import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { blockText, changeLines, changeTitle, inUseText, whoAndWhen, type DirectoryChange } from '@/features/admin/lib/clubs'

const getDirectoryChanges = vi.fn(); const undoDirectoryChange = vi.fn()
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/features/admin/api/portalApi', () => ({ getDirectoryChanges: (...a: unknown[]) => getDirectoryChanges(...a), undoDirectoryChange: (id: number) => undoDirectoryChange(id) }))
const files = vi.hoisted(() => ({ crestInUse: vi.fn(), deleteReplacedCrest: vi.fn() }))
vi.mock('@/features/admin/api/adminApi', () => files)
import { AdminClubChanges } from '@/features/admin/pages/AdminClubChanges'

const change = (over: Partial<DirectoryChange>): DirectoryChange => ({ id: 1, at: '2026-12-26T10:12:00', kind: 'club', action: 'edited', name: 'Club Uno', club_id: 'c', crest: null, mine: true, admin: 'Ana', old: null, new: null, is_undo: false, owner_photo: false, block: null, ...over })
const NAME = change({ id: 5, old: { club_name: 'Club 1', men_league_id: null }, new: { men_league_id: 'Primera', club_name: 'Club Uno' } })
const COUNTRY = change({ id: 4, name: 'Club Dos', old: { country_id: 'DE' }, new: { country_id: 'GB-ENG' }, block: 'changed_later' })
const GONE = change({ id: 3, name: 'Club Tres', action: 'deleted' })
const CREST = change({ id: 2, name: 'Club Cuatro', old: { avatar_url: null }, new: { avatar_url: true }, block: 'file_gone' })
const show = (path = '/admin/world/changes') => render(<MemoryRouter initialEntries={[path]}><AdminClubChanges /></MemoryRouter>)

beforeEach(() => {
  getDirectoryChanges.mockReset().mockResolvedValue({ total: 4, rows: [NAME, COUNTRY, GONE, CREST] })
  undoDirectoryChange.mockReset().mockResolvedValue({ done: true })
})

describe('the words of a change', () => {
  it('names each field, before and after', () => {
    expect(changeTitle(NAME)).toBe('Nombre y liga de hombres')
    expect(changeLines(NAME)).toEqual([{ label: 'Nombre', before: 'Club 1', after: 'Club Uno' }, { label: 'Liga de hombres', before: 'Sin liga', after: 'Primera' }])
    expect(changeLines(COUNTRY)[0]).toMatchObject({ before: 'Alemania', after: 'Inglaterra' })
    expect(changeLines(CREST)[0]).toMatchObject({ before: 'Sin escudo', after: 'Con escudo' })
    expect(changeTitle({ ...CREST, owner_photo: true })).toBe('Escudo y foto de la cuenta')
    expect(changeTitle(change({ kind: 'league', old: { name: 'A' }, new: { name: 'B' } }))).toBe('Liga: nombre')
    expect(changeTitle(change({ kind: 'region', action: 'added' }))).toBe('Región agregada')
    expect(changeTitle(change({ ...NAME, is_undo: true }))).toBe('Nombre y liga de hombres (deshecho)')
  })
  it('taking a club away is one line, and a deleted account is said', () => {
    expect(changeLines(change({ kind: 'claim', old: { status: 'auto_approved', reviewed_at: null }, new: { status: 'revoked', reviewed_at: true } }))).toEqual([{ label: 'Reclamo', before: 'Aprobado al momento', after: 'Se le quitó el club' }])
    expect(changeLines(change({ old: { claimed_profile_id: '' }, new: { claimed_profile_id: null } }))[0]).toMatchObject({ before: 'Una cuenta que ya no existe', after: 'Ninguna' })
  })
  it('says who and when', () => {
    const now = new Date('2026-12-26T18:00:00')
    expect(whoAndWhen(NAME, now)).toBe('Tú, hoy 10:12')
    expect(whoAndWhen({ at: '2026-12-25T23:05:00', mine: false, admin: 'Ana' }, now)).toBe('Ana, ayer 23:05')
    expect(whoAndWhen({ at: '2026-11-02T09:00:00', mine: false, admin: null }, now)).toBe('Alguien que ya no está en el equipo, 2 de noviembre 09:00')
  })
  it('a refused deletion says what still points there', () => {
    expect(inUseText({ details: 'world_directory_in_use', hint: '{"owner": 1, "members": 4, "careers": 1, "opportunities": 0}' })).toBe('No se puede eliminar: tiene una cuenta que lo administra, 4 miembros y 1 trayectoria.')
    expect(inUseText({ details: 'world_directory_in_use', hint: 'x' })).toBe('No se puede eliminar porque alguien lo usa.')
    expect(inUseText({ details: null })).toBeNull()
  })
})

describe('the crest a merge left unused', () => {
  const MERGED = change({ id: 6, name: 'Club Seis', action: 'deleted', club_id: 'k', merged_into: 'Club Uno', block: 'merged', spare_crest: 'https://x/6.png' })
  it('shows its own crest, never the one of the club that stayed', async () => {
    getDirectoryChanges.mockResolvedValue({ total: 2, rows: [{ ...MERGED, crest: 'https://x/kept.png' }, { ...MERGED, id: 5, name: 'Club Siete', crest: 'https://x/kept.png', spare_crest: null }] })
    show()
    const rows = await screen.findAllByRole('listitem')
    expect(rows[0].innerHTML).toContain('6.png'); expect(rows[0].innerHTML).not.toContain('kept.png')
    expect(within(rows[1]).getByTestId('world-crest-shield')).toBeTruthy(); expect(rows[1].innerHTML).not.toContain('kept.png')
    fireEvent.click(within(rows[0]).getByRole('button', { name: 'Borrar el escudo que tenía Club Seis' }))
    expect(within(rows[0]).getByRole('group').innerHTML).toContain('6.png')
  })
  it('is deleted after a question, and never when somebody took it', async () => {
    getDirectoryChanges.mockResolvedValue({ total: 1, rows: [MERGED] })
    files.crestInUse.mockReset().mockResolvedValueOnce(true).mockResolvedValue(false); files.deleteReplacedCrest.mockReset().mockResolvedValue(true)
    show()
    fireEvent.click(await screen.findByRole('button', { name: 'Borrar el escudo que tenía Club Seis' }))
    expect(files.deleteReplacedCrest).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Borrar el escudo' }))
    await screen.findByText('No se borró: ahora alguien lo usa.'); expect(files.deleteReplacedCrest).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Borrar el escudo' }))
    await screen.findByText('Listo. El escudo que tenía Club Seis se borró.')
    expect(files.crestInUse).toHaveBeenLastCalledWith('https://x/6.png', '00000000-0000-0000-0000-000000000000'); expect(files.deleteReplacedCrest).toHaveBeenCalledWith('https://x/6.png')
  })
})

describe('Cambios', () => {
  it('offers to take back only what can be', async () => {
    show()
    const rows = await screen.findAllByRole('listitem')
    expect(within(rows[0]).getByRole('button', { name: /Deshacer: Club Uno/ })).toBeEnabled()
    expect(within(rows[1]).queryByRole('button')).toBeNull()
    expect(rows[1]).toHaveTextContent(blockText('changed_later')!)
    expect(within(rows[2]).getByRole('button', { name: /Recuperar: Club Tres/ })).toBeEnabled()
    expect(rows[2]).toHaveTextContent('No lo usaba nadie')
    expect(document.body.textContent).not.toMatch(/—|undefined|NaN/)
  })
  it('undoes and reads the list again', async () => {
    show()
    fireEvent.click(await screen.findByRole('button', { name: /Deshacer: Club Uno/ }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Listo. Club Uno volvió a como estaba.'))
    expect(undoDirectoryChange).toHaveBeenCalledWith(5)
    expect(getDirectoryChanges).toHaveBeenCalledTimes(2)
  })
  it('reads on past the first hundred, and again after an undo', async () => {
    const all = Array.from({ length: 130 }, (_, i) => change({ id: 1000 - i, name: `Club ${i}` }))
    getDirectoryChanges.mockImplementation(async (_c: unknown, limit: number, offset: number) => ({ total: 130, rows: all.slice(offset, offset + limit) }))
    show()
    // By tag and text, not by role: roles over 130 rows took more than 5 s on GitHub.
    const rows = () => document.querySelectorAll('li')
    for (const shown of [25, 50, 75, 100, 125]) {
      await waitFor(() => expect(rows()).toHaveLength(shown))
      fireEvent.click(screen.getByText('Ver más'))
    }
    await waitFor(() => expect(rows()).toHaveLength(130))
    expect(screen.queryByText('Ver más')).toBeNull()
    fireEvent.click(screen.getByLabelText(/Deshacer: Club 129,/))
    await waitFor(() => expect(getDirectoryChanges).toHaveBeenCalledWith(null, 30, 100))
    expect(rows()).toHaveLength(130)
  })
  it('says why it was refused, and that a failure changed nothing', async () => {
    undoDirectoryChange.mockResolvedValueOnce({ done: false, block: 'changed_later' }).mockRejectedValueOnce(new Error('down'))
    show()
    fireEvent.click(await screen.findByRole('button', { name: /Deshacer: Club Uno/ }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('No se deshizo. Después cambió otra vez.'))
    await waitFor(() => expect(screen.getByRole('button', { name: /Deshacer: Club Uno/ })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: /Deshacer: Club Uno/ }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('No cambió nada'))
  })
  it('a list that does not load is not an empty list', async () => {
    getDirectoryChanges.mockRejectedValueOnce(new Error('down'))
    show()
    fireEvent.click(await screen.findByRole('button', { name: 'Probar de nuevo' }))
    expect(await screen.findAllByRole('listitem')).toHaveLength(4)
    expect(screen.queryByText('Todavía no hay cambios anotados.')).toBeNull()
  })
  it('one club only, and never a free text in the call', async () => {
    show('/admin/world/changes?club=2eff2280-a11a-4eec-b7c8-077559e55673')
    await screen.findAllByRole('listitem')
    expect(getDirectoryChanges).toHaveBeenLastCalledWith('2eff2280-a11a-4eec-b7c8-077559e55673', 25, 0)
    getDirectoryChanges.mockClear()
    show('/admin/world/changes?club=nope')
    await waitFor(() => expect(getDirectoryChanges).toHaveBeenLastCalledWith(null, 25, 0))
  })
})
