import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const searchProfiles = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: vi.fn() } }))
vi.mock('@/features/admin/api/adminApi', () => ({ searchProfiles }))

import { GoToSpot } from '@/features/admin/components/portal/GoToSpot'
import { PortalSearch } from '@/features/admin/components/portal/PortalSearch'
import { SECTIONS, TOOL_GROUPS } from '@/features/admin/lib/portal'
import { MAP_PATH, PLACES, matchedPieces, placeState, searchPlaces } from '@/features/admin/lib/portalMap'
import { AdminMap } from '@/features/admin/pages/AdminMap'

const SRC = join(process.cwd(), 'src')
const names = (typed: string) => searchPlaces(typed).places.map((p) => p.name)

describe('the list of the portal', () => {
  it('has every page of the menu, of the old portal and of the tools', () => {
    const has = new Set(PLACES.map((p) => p.to))
    const pages = [...SECTIONS.flatMap((s) => [s.to, ...s.old.map((o) => o.path)]), ...TOOL_GROUPS.flatMap((g) => g.items.map((i) => i.path))]
    expect(pages.filter((p) => !has.has(p))).toEqual([])
  })

  it('has every admin route of the app', () => {
    const app = readFileSync(join(SRC, 'App.tsx'), 'utf8')
    const admin = app.slice(app.indexOf('<Route path="/admin"'))
    const block = admin.slice(0, admin.indexOf('</Route>'))
    const routes = [...block.matchAll(/<Route path="([^"/:][^":]*)" element=\{<(\w+)/g)].filter((m) => m[2] !== 'Navigate').map((m) => `/admin/${m[1]}`)
    expect(routes.length).toBeGreaterThan(40)
    const has = new Set(PLACES.map((p) => p.to.split('?')[0]))
    expect(routes.filter((r) => r !== MAP_PATH && !has.has(r))).toEqual([])
  })

  it('points only to cards that exist, in pages that know how to go to them', () => {
    const files: Record<string, string> = {
      '/admin/overview': 'AdminOverview', '/admin/goals': 'AdminGoals', '/admin/people': 'AdminPeople', '/admin/world': 'AdminClubsHome',
      '/admin/opportunities': 'AdminOpportunitiesSummary', '/admin/usage': 'AdminUsage', '/admin/reports': 'AdminReports', '/admin/costs': 'AdminCosts',
    }
    for (const place of PLACES.filter((p) => p.spot)) {
      const source = readFileSync(join(SRC, 'features/admin/pages', `${files[place.to]}.tsx`), 'utf8')
      expect(source, place.name).toContain(`spot="${place.spot}"`)
      expect(source, place.to).toContain('<GoToSpot ')
    }
  })

  it('has no address of a card outside the list', () => {
    const dir = join(SRC, 'features/admin/pages')
    const used = readdirSync(dir).filter((f) => f.endsWith('.tsx')).flatMap((f) => [...readFileSync(join(dir, f), 'utf8').matchAll(/spot="([^"]+)"/g)].map((m) => m[1]))
    const listed = new Set(PLACES.map((p) => p.spot))
    expect(used.filter((s) => !listed.has(s))).toEqual([])
  })

  it('never repeats a name inside a section', () => {
    const seen = PLACES.filter((p) => !p.searchOnly).map((p) => `${p.section} ${p.name}`)
    expect(new Set(seen).size).toBe(seen.length)
  })
})

describe('the old pages', () => {
  const old = PLACES.filter((p) => p.old)
  it('are found only by the search, and say what they are', () => {
    expect(old.length).toBeGreaterThan(10)
    expect(old.filter((p) => !p.searchOnly || p.detail !== 'Página anterior, en inglés.')).toEqual([])
    const page = PLACES.filter((p) => !p.searchOnly).map((p) => p.name)
    expect(page).toContain('Clubes con cuenta, fuera del directorio')
    expect(page).toContain('Cuentas sin perfil y datos por corregir')
    expect(page).not.toContain('Colores de los escudos')
  })
  it('come after every other result', () => {
    for (const typed of ['mensajes', 'spam', 'hockia', 'dispositivos', 'nacionalidad', 'co']) {
      const flags = searchPlaces(typed, 99).places.map((p) => !!p.old)
      expect(flags, typed).toEqual([...flags].sort((a, b) => Number(a) - Number(b)))
    }
    expect(searchPlaces('origen', 99).places.at(-1)).toMatchObject({ name: 'Origen', old: true })
  })
})

describe('finding', () => {
  it('finds the accounts that were deleted, with the words people use', () => {
    expect(names('elimin')).toEqual(['Cuentas eliminadas', 'Cuentas eliminadas, una por una'])
    expect(names('bajas')[0]).toBe('Cuentas eliminadas')
    expect(names('se fueron')[0]).toBe('Cuentas eliminadas')
  })
  it.each([
    ['usuarios que eliminaron su cuenta', 'Cuentas eliminadas'], ['eliminar', 'Cuentas eliminadas'], ['borraron su cuenta', 'Cuentas eliminadas'],
    ['donde veo los reportes', 'Reportes sin revisar'], ['jugadoras', 'Género y posición'], ['cuanto gasto', 'Cuánto se paga por mes'],
    ['bloqueadas', 'Cuentas que bloqueaste'], ['ia', 'Hockia AI'], ['clubes', 'Clubes'], ['correo', 'Emails y campañas'], ['spam', 'Spam'],
  ])('understands "%s"', (typed, first) => { expect(names(typed)[0]).toBe(first) })
  it('offers to add a club to who types clubs, and a crest to who types crests', () => {
    expect(names('clubes')).toContain('Agregar o corregir un club')
    expect(names('escudos')).toContain('Subir un escudo')
  })
  it('puts what only begins the same last, and a page with some of the words is not sure', () => {
    const all = searchPlaces('correo', 99).places.map((p) => p.name)
    expect(all.indexOf('Agregar o corregir un club')).toBeGreaterThan(0)
    expect(searchPlaces('cuentas eliminadas').every).toBe(true)
    expect(searchPlaces('cuentas zzz')).toMatchObject({ every: false })
    expect(names('cuentas zzz')).not.toEqual([])
    // A person's name that only an old page begins with.
    expect(searchPlaces('ana').every).toBe(false)
  })
  it('is sure of a page only with the words as typed: these may be people', () => {
    for (const typed of ['marcos', 'marco', 'campos', 'costa']) expect(searchPlaces(typed).every, typed).toBe(false)
    for (const typed of ['eliminadas', 'reportes', 'gastos']) expect(searchPlaces(typed).every, typed).toBe(true)
  })
  it('ignores accents and capitals, and starts at any word', () => {
    expect(names('PAIS')[0]).toBe('Países')
    expect(names('retención')).toContain('Cuántos vuelven')
    expect(names('posicion')).toContain('Género y posición')
    expect(names('liminadas')).toEqual([])
  })
  it('needs two letters, gives four at most, the names first', () => {
    expect(names('c')).toEqual([])
    expect(names('cu')).toHaveLength(4)
    expect(names('seguridad')[0]).toBe('Seguridad')
  })
  it('does not break with signs', () => {
    expect(names('(*')).toEqual([])
    expect(names('ana@club.com')).toEqual([])
  })
  it('marks the part that matches, with its accents', () => {
    expect(matchedPieces('Género y posición', 'posicion')).toEqual([{ text: 'Género y ', match: false }, { text: 'posición', match: true }])
    expect(matchedPieces('Subir un escudo', 'los escudos')).toEqual([{ text: 'Subir un ', match: false }, { text: 'escudo', match: true }])
    expect(matchedPieces('Spam', 'molestan')).toEqual([{ text: 'Spam', match: false }])
  })
})

function Where() {
  const { pathname, search, state } = useLocation()
  return <div data-testid="where">{JSON.stringify({ at: pathname + search, state })}</div>
}
const where = () => JSON.parse(screen.getByTestId('where').textContent!)
const person = (id: string, full_name: string) => ({ id, full_name, email: `${id}@example.com`, role: 'player', avatar_url: null })
const type = (value: string) => fireEvent.change(screen.getByRole('combobox'), { target: { value } })
const wait = (ms = 300) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const marked = () => screen.getAllByRole('option').find((o) => o.getAttribute('aria-selected') === 'true')?.textContent
const key = (name: string) => fireEvent.keyDown(screen.getByRole('combobox'), { key: name })

describe('the search', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    searchProfiles.mockReset().mockResolvedValue({ profiles: [], totalCount: 0 })
    render(<MemoryRouter initialEntries={['/admin/overview']}><PortalSearch /><Where /></MemoryRouter>)
  })
  afterEach(() => { vi.useRealTimers() })

  it('puts a person before a page that has only some of the words', async () => {
    searchProfiles.mockResolvedValue({ profiles: [person('p1', 'Mariana Clubes')], totalCount: 1 })
    type('mariana clubes')
    expect(screen.getAllByRole('option').every((o) => o.getAttribute('aria-selected') === 'false')).toBe(true)
    await wait()
    expect(marked()).toContain('Mariana Clubes')
    key('Enter')
    expect(where().at).toBe('/admin/directory?profile=p1')
  })

  it('shows the pages at once, and says when nobody has that name', async () => {
    type('elimin')
    const group = screen.getByRole('group', { name: 'En el portal' })
    expect(within(group).getAllByRole('option')[0]).toHaveTextContent('Cuentas eliminadasEn Uso. Cuántas personas se fueron y por qué')
    expect(searchProfiles).not.toHaveBeenCalled()
    await wait()
    expect(searchProfiles).toHaveBeenCalledWith({ query: 'elimin', limit: 5 })
    expect(screen.getByRole('status')).toHaveTextContent('Nadie se llama así ni tiene ese email.')
    expect(screen.getAllByRole('option').at(-1)).toHaveTextContent('Dónde está cada cosa')
  })

  it('opens the first row with Enter, with the card outside the address', () => {
    type('elimin')
    key('Enter')
    expect(where()).toEqual({ at: '/admin/usage', state: { portalSpot: { id: 'eliminadas', name: 'Cuentas eliminadas' } } })
    expect(screen.getByRole('combobox')).toHaveValue('')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('moves with the arrows and closes with Escape', () => {
    type('elimin')
    key('ArrowDown')
    expect(marked()).toContain('una por una')
    key('ArrowUp'); key('ArrowUp')
    expect(marked()).toBe('Dónde está cada cosa')
    key('Escape')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(screen.getByRole('combobox')).toHaveAttribute('aria-expanded', 'false')
  })

  it('hides the pages group with no page, and Enter waits for the person', async () => {
    searchProfiles.mockResolvedValue({ profiles: [person('p1', 'Zoe Zz')], totalCount: 1 })
    type('zoe')
    expect(screen.queryByRole('group', { name: 'En el portal' })).toBeNull()
    key('Enter')
    expect(where().at).toBe('/admin/overview')
    await wait()
    key('Enter')
    expect(where().at).toBe('/admin/directory?profile=p1')
  })

  it('keeps the pages when people cannot be read', async () => {
    searchProfiles.mockRejectedValue(new Error('x'))
    type('spam')
    await wait()
    expect(screen.getByRole('status')).toHaveTextContent('No se pudo buscar personas. Prueba de nuevo.')
    expect(screen.getByRole('group', { name: 'En el portal' })).toBeInTheDocument()
  })

  it('ignores an answer that arrives late', async () => {
    let late!: (v: unknown) => void
    searchProfiles.mockReturnValueOnce(new Promise((r) => { late = r })).mockResolvedValue({ profiles: [person('b', 'Bea Nueva')], totalCount: 1 })
    type('zan')
    await wait()
    type('zbe')
    await wait()
    await act(async () => { late({ profiles: [person('a', 'Ana Vieja')], totalCount: 1 }) })
    expect(screen.getByText('Bea Nueva')).toBeInTheDocument()
    expect(screen.queryByText('Ana Vieja')).toBeNull()
  })

  it('opens every result without the text in the address', async () => {
    searchProfiles.mockResolvedValue({ profiles: [person('p1', 'Zoe Zz')], totalCount: 9 })
    type('zoe')
    await wait()
    fireEvent.click(screen.getByText('Ver todos los resultados'))
    expect(where().at).toBe('/admin/directory')
    expect(JSON.stringify(where().state)).toContain('zoe')
  })
})

describe('going to a card', () => {
  const place = PLACES.find((p) => p.spot === 'eliminadas')!
  const scroll = vi.fn()
  beforeEach(() => { vi.useFakeTimers(); scroll.mockReset(); vi.stubGlobal('scrollTo', scroll) })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

  function Page({ read, card }: { read: 'loading' | 'failed' | 'ready'; card: boolean }) {
    return <><GoToSpot read={read} />{read === 'ready' && card && <section data-portal-spot="eliminadas"><h2>Cuentas</h2></section>}</>
  }
  function Start() { return <AdminMap /> }
  const tree = (read: 'loading' | 'failed' | 'ready', card = true) => (
    <MemoryRouter initialEntries={[MAP_PATH]}><Routes><Route path={MAP_PATH} element={<Start />} /><Route path="/admin/usage" element={<Page read={read} card={card} />} /></Routes></MemoryRouter>
  )
  const open = () => fireEvent.click(screen.getByRole('link', { name: 'Cuentas eliminadas' }))

  it('waits for the data, scrolls once and focuses the title', async () => {
    const view = render(tree('loading'))
    open()
    await wait(50)
    expect(scroll).not.toHaveBeenCalled()
    view.rerender(tree('ready'))
    await wait(50)
    expect(scroll).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('heading', { name: 'Cuentas' })).toHaveFocus()
    expect(screen.queryByText(/no hay nada ahora/)).toBeNull()
  })

  it('says so, with the focus, when the card is hidden because it is empty', async () => {
    render(tree('ready', false))
    open()
    await wait(50)
    expect(screen.getByText('Cuentas eliminadas: no hay nada ahora.')).toHaveFocus()
  })

  it('does not say it is empty when the data did not load', async () => {
    render(tree('failed', false))
    open()
    await wait(50)
    expect(screen.queryByText(/no hay nada ahora/)).toBeNull()
  })

  it('does nothing when going back or reloading', async () => {
    render(<MemoryRouter initialEntries={[{ pathname: '/admin/usage', state: placeState(place) }]}><Page read="ready" card /></MemoryRouter>)
    await wait(50)
    expect(scroll).not.toHaveBeenCalled()
  })

  it('corrects once if something above grows, unless the person moved', async () => {
    let grew!: () => void
    vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { grew = cb } observe() {} disconnect() {} })
    let top = 80
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ top }) as DOMRect)
    render(tree('ready'))
    open()
    await wait(50)
    top = 300; grew(); await wait(200)
    expect(scroll).toHaveBeenCalledTimes(2)
    screen.getByRole('heading', { name: 'Cuentas' })
    rect.mockRestore()
  })

  it('leaves the page where the person put it', async () => {
    let grew!: () => void
    vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { grew = cb } observe() {} disconnect() {} })
    let top = 80
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ top }) as DOMRect)
    render(tree('ready'))
    open()
    await wait(50)
    grew(); fireEvent.wheel(window); top = 300; await wait(200)
    expect(scroll).toHaveBeenCalledTimes(1)
    rect.mockRestore()
  })
})

describe('the page', () => {
  it('has the nine sections in the order of the menu, without the search-only row', () => {
    render(<MemoryRouter><AdminMap /></MemoryRouter>)
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(SECTIONS.map((s) => s.label))
    expect(screen.queryByText('Cuentas eliminadas, una por una')).toBeNull()
    expect(screen.getByRole('link', { name: 'Unir clubes repetidos' })).toHaveAttribute('href', '/admin/world/pairs')
  })
})
