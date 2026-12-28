import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { clubLine, crestText, goneText, leaguesText, lostText, mergedText, pairsTitle, placeLine, suggested, type ClubPair, type MergePlan, type PairClub } from '@/features/admin/lib/clubPairs'
import { blockText, changeTitle, type DirectoryChange } from '@/features/admin/lib/clubs'

const api = vi.hoisted(() => ({ getClubPairs: vi.fn(), setClubsApart: vi.fn(), previewMerge: vi.fn(), mergeClubs: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/features/admin/api/clubsApi', () => api)
import { AdminClubPairs } from '@/features/admin/pages/AdminClubPairs'

const club = (id: string, over: Partial<PairClub> = {}): PairClub => ({ id, name: `Club ${id}`, country: 'ES', region: null, crest: null, owned: false, women: null, men: null, profiles: 0, ...over })
const owned: ClubPair = { a: club('a', { country: 'GB', owned: true, profiles: 1 }), b: club('b', { country: 'GB-ENG', profiles: 9, women: 'Liga 1' }) }
const even: ClubPair = { a: club('c'), b: club('d') }
const plan = (over: Partial<MergePlan> = {}): MergePlan => ({ choose: null, place: 'a', women: { name: null, from: null }, men: { name: null, from: null }, lost: [], account: false, owned: false, crest: null, counts: { profiles: 0, careers: 0, opportunities: 0 }, ...over })
const show = () => render(<MemoryRouter><AdminClubPairs /></MemoryRouter>)
beforeEach(() => { Object.values(api).forEach((f) => f.mockReset()); api.getClubPairs.mockResolvedValue({ pairs: [owned, even], apart: [] }) })

describe('the words of a pair', () => {
  it('where they are and which one stays', () => {
    expect(placeLine(owned)).toBe('Reino Unido e Inglaterra')
    expect(placeLine({ a: club('a', { region: 'Norte' }), b: club('b') })).toBe('España, Norte')
    expect(clubLine(owned.b, owned)).toBe('Inglaterra. 9 perfiles. Sin reclamar, con ligas')
    expect(clubLine(even.a, even)).toBe('0 perfiles. Sin reclamar')
    expect(suggested(owned)).toBe('a'); expect(suggested(even)).toBeNull()
    expect(suggested({ a: club('a'), b: club('b', { profiles: 2 }) })).toBe('b')
    expect(suggested({ a: club('a', { owned: true }), b: club('b', { owned: true }) })).toBeNull()
    expect(pairsTitle([owned, even])).toBe('En 1 par, uno de los dos ya está reclamado: queda ese')
    expect(pairsTitle([even])).toBe('Elige cuál queda en cada par'); expect(pairsTitle([])).toBe('Ningún club parece repetido')
  })
  it('what happens to leagues and crest', () => {
    const w = { name: 'A', from: 'other' as const }; const k = { name: 'B', from: 'kept' as const }
    expect(leaguesText(plan(), even.a)).toBe('Ninguno de los dos tiene ligas cargadas.')
    expect(leaguesText(plan({ women: k }), club('a', { women: 'B' }))).toBe('Quedan las de este club.')
    expect(leaguesText(plan({ women: w, men: w }), even.a)).toBe('Este club no tiene: toma las del otro.')
    expect(leaguesText(plan({ women: w, men: k }), club('a', { men: 'B' }))).toBe('La de mujeres la toma del otro.')
    expect(leaguesText(plan({ lost: [{ name: 'X', region: null, country: 'GB' }] }), even.a)).toBeNull()
    expect(lostText({ name: 'X', region: null, country: 'GB' })).toBe('X no se guarda, porque es de Reino Unido.')
    expect(crestText(plan({ crest: 'takes', owned: true }))).toBe('Toma el escudo del otro club. La foto de la cuenta no cambia.')
    expect(goneText(owned.a, owned.b)).toBe('Todo lo de Club b pasa a este.')
    expect(goneText(owned.a, { ...owned.b, name: 'club a ' })).toBe('Todo lo del club de Inglaterra pasa a este.')
    expect(goneText(club('a', { region: 'Norte' }), club('b', { name: 'Club a' }))).toBe('Todo lo del club sin región pasa a este.')
    expect(mergedText('Club a', { profiles: 9, careers: 1, opportunities: 0 })).toBe('Listo. Club a queda como un solo club. Se pasaron 9 perfiles y 1 trayectoria.')
  })
  it('in Cambios it says with which club, and has no way back there', () => {
    const c = { kind: 'club', action: 'deleted', name: 'Club b', merged_into: 'Club a', old: null, new: null } as DirectoryChange
    expect(changeTitle({ ...c, action: 'edited', merged_into: null, merged_from: 'Club b', old: { country_id: 'GB', avatar_url: null }, new: { country_id: 'GB-ENG', avatar_url: true } })).toBe('Al unirlo con Club b: país y escudo')
    expect(changeTitle(c)).toBe('Unido con Club a'); expect(blockText('merged')).toBe('Solo ingeniería lo puede separar')
  })
})

describe('Clubes que parecen repetidos', () => {
  it('the claimed club stays, and an even pair waits for a choice', async () => {
    show()
    const first = await screen.findByRole('radiogroup', { name: 'Cuál queda: Club a o Club b' })
    const [a, b] = within(first).getAllByRole('radio') as HTMLInputElement[]
    expect(a.checked).toBe(true); expect(b.disabled).toBe(true); expect(within(first).getByText('No se puede elegir: el otro tiene cuenta.')).toBeTruthy()
    const join = screen.getByRole('button', { name: 'Unir Club c y Club d' }) as HTMLButtonElement
    expect(join.disabled).toBe(true)
    fireEvent.click(screen.getByRole('radio', { name: /Club d/ })); expect(join.disabled).toBe(false)
  })
  it('asks first, follows the chosen country, and says what moved', async () => {
    api.previewMerge.mockResolvedValueOnce(plan({ choose: 'country', place: 'b', owned: true, account: true, women: { name: 'Liga 1', from: 'other' }, counts: { profiles: 9, careers: 0, opportunities: 0 } }))
      .mockResolvedValueOnce(plan({ choose: 'country', place: 'a', owned: true, lost: [{ name: 'Liga 1', region: null, country: 'GB-ENG' }], counts: { profiles: 9, careers: 0, opportunities: 0 } }))
    api.mergeClubs.mockResolvedValueOnce({ done: false, block: 'name_taken' }).mockResolvedValueOnce({ done: true, counts: { profiles: 9, careers: 0, opportunities: 0 } })
    show()
    fireEvent.click(await screen.findByRole('button', { name: 'Unir Club a y Club b' }))
    // The whole sheet: the warning and the two buttons live in its footer.
    const box = (await screen.findByTestId('merge-clubs')).closest<HTMLElement>('[role="dialog"]')!
    await within(box).findByText('También cambian en el perfil de la cuenta. El club no recibe ningún aviso.')
    expect(api.previewMerge).toHaveBeenLastCalledWith('a', 'b', null)
    expect(within(box).getByText('No hay un botón para deshacerlo. Si fue un error, ingeniería lo puede volver atrás.')).toBeTruthy()
    fireEvent.click(within(box).getByRole('radio', { name: 'Reino Unido' }))
    await within(box).findByText('Liga 1 no se guarda, porque es de Inglaterra.')
    const go = within(box).getByRole('button', { name: 'Unir los dos' })
    fireEvent.click(go); await within(box).findByText(/Ya hay otro club con ese nombre/)
    fireEvent.click(go); await screen.findByText('Listo. Club a queda como un solo club. Se pasaron 9 perfiles.')
    expect(api.mergeClubs).toHaveBeenLastCalledWith('a', 'b', 'a'); expect(api.getClubPairs).toHaveBeenCalledTimes(2)
  })
  it('two clubs with an account cannot be merged from here', async () => {
    api.getClubPairs.mockResolvedValue({ pairs: [{ a: club('a', { owned: true }), b: club('b', { owned: true }) }], apart: [] })
    show()
    expect(((await screen.findByRole('button', { name: 'Unir Club a y Club b' })) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText('Los dos tienen cuenta. Quítale el club a una de las dos antes de unirlos.')).toBeTruthy()
  })
  it('marks them as different and takes it back', async () => {
    api.setClubsApart.mockResolvedValue(null)
    show()
    fireEvent.click(await screen.findByRole('button', { name: 'No son el mismo: Club c y Club d' }))
    await waitFor(() => expect(api.setClubsApart).toHaveBeenCalledWith('c', 'd', true))
    api.getClubPairs.mockResolvedValue({ pairs: [], apart: [even] })
    fireEvent.click(await screen.findByRole('button', { name: 'Deshacer' }))
    await waitFor(() => expect(api.setClubsApart).toHaveBeenLastCalledWith('c', 'd', false))
    fireEvent.click(await screen.findByRole('button', { name: 'Ver los que marcaste como distintos' }))
    fireEvent.click(screen.getByRole('button', { name: 'Volver a comparar: Club c y Club d' }))
    await waitFor(() => expect(api.setClubsApart).toHaveBeenCalledTimes(3))
  })
})
