import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { SECTIONS, percent, sectionOf } from '@/features/admin/lib/portal'
import {
  ageCard, clubsCard, countriesCard, countriesReference, countriesSummary, countryReturn, countryName, demand, devicesCard, genderCard, monthsCard, originsCard, peopleTitle,
  genderRows, joinedCard, knownOrigin, playersCard, rolesCard, playersPerClub, positionsTitle, signupCard, type CountriesData, type GenderData, type UsersData,
} from '@/features/admin/lib/people'

const getUsers = vi.fn(); const getUsersCountries = vi.fn(); const getUsersGender = vi.fn()
vi.mock('@/features/admin/api/portalApi', () => ({ getUsers: () => getUsers(), getUsersCountries: () => getUsersCountries(), getUsersGender: () => getUsersGender() }))
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
import { AdminPeople } from '@/features/admin/pages/AdminPeople'
import { AdminPeopleCountries } from '@/features/admin/pages/AdminPeopleCountries'
import { AdminPeopleGender } from '@/features/admin/pages/AdminPeopleGender'

// The totals of the approved drawings.
const USERS: UsersData = {
  today: '2026-12-24',
  groups: { registered: 1041, members: 889, unfinished: 93, under18: 57, blocked: 2 },
  countries: { players: 682, clubs: 76, rows: ([['AR', 149, 2], ['AU', 60, 23], ['GB', 60, 11], ['ZA', 47, 1], ['PK', 35, 2], ['ES', 28, 4], ['IT', 27, 9]] as const).map(([country, players, clubs]) => ({ country, players, clubs })) },
  signup: { now: { started: 585, chose: 544, finished: 474 }, before: { started: 97, chose: 88, finished: 68 } },
  origins: { unknown_ios: 207, google_play: 78, social: 77, unknown_web: 73, search: 28, other: 10 },
  joined: { now: 473, before: 88, told: 266, known: 193, told_before: 54, known_before: 43 },
  roles: { player: 680, coach: 120, club: 76, brand: 11, umpire: 2 },
  months: [['06', 13], ['07', 39], ['08', 28], ['09', 29], ['10', 50], ['11', 72], ['12', 461]].map(([m, n]) => ({ month: `2026-${m}-01`, n: n as number })),
  unfinished: { total: 93, by_reminders: [13, 15, 37, 28] },
  age: { people: 796, confirmed: 782, missing: { player: 11, coach: 3, umpire: 0 }, hidden: 14 },
  devices: { active: 685, ios: 410, android: 128, desktop: 81, unknown: 125, app: 354, browser: 184 },
  players: { men: 430, women: 225, no_gender: 27, positions: { midfielder: 214, forward: 187, defender: 172, goalkeeper: 109 }, open_roles: 66, open_men: 26, open_women: 37, open_positions: { midfielder: 27, forward: 23, defender: 8, goalkeeper: 8 } },
}
const row = (country: string, players: number, coaches: number, clubs: number, clubs_open: number, month_hits: number, month_cases: number) => ({ country, members: players + coaches + clubs, players, coaches, clubs, clubs_open, month_hits, month_cases })
const COUNTRIES: CountriesData = { no_country: 40, players: 682, clubs: 76, clubs_open: 26, month_hits: 100, month_cases: 318, rows: [
  row('AR', 149, 30, 2, 0, 33, 81), row('AU', 60, 17, 23, 11, 14, 36), row('GB', 60, 10, 11, 5, 1, 29), row('ZA', 47, 5, 1, 0, 2, 23), row('PK', 35, 4, 2, 0, 16, 21), row('ES', 28, 8, 4, 1, 4, 12),
  row('IT', 27, 4, 9, 4, 5, 9), row('BE', 23, 7, 2, 0, 2, 11), row('IN', 25, 2, 0, 0, 2, 2), row('NZ', 21, 2, 2, 0, 2, 5), row('DE', 18, 5, 2, 0, 2, 3), row('FR', 3, 0, 4, 2, 0, 0), row('IE', 3, 0, 4, 1, 0, 0), row('NL', 0, 0, 10, 2, 0, 0)] }
const side = (members: number, joined: number, opened: number, month_hits: number, month_cases: number, applied: number, roles: number, applications: number, written: number) => ({ members, joined, opened, month_hits, month_cases, applied, roles, applications, written })
const pos = (position: string, men: [number, number, number], women: [number, number, number]) => ({ position, men: { players: men[0], roles: men[1], applications: men[2] }, women: { players: women[0], roles: women[1], applications: women[2] } })
const GENDER: GenderData = {
  today: '2026-12-24', men: side(430, 286, 360, 45, 100, 113, 26, 626, 25), women: side(225, 93, 163, 39, 100, 57, 37, 311, 59), all: side(682, 389, 538, 90, 215, 172, 63, 937, 84),
  no_gender: 27, coaches: 121, coaches_no_gender: 100, roles: 63, applications: 937,
  positions: [pos('goalkeeper', [68, 1, 5], [39, 7, 35]), pos('defender', [110, 5, 60], [52, 3, 30]), pos('midfielder', [140, 9, 342], [63, 14, 154]), pos('forward', [112, 10, 200], [71, 13, 91])],
  months: [['08', 11, 5, 17], ['09', 11, 8, 20], ['10', 20, 12, 33], ['11', 33, 24, 60], ['12', 275, 89, 371]].map(([m, men, women, all]) => ({ month: `2026-${m}-01`, all: all as number, men: men as number, women: women as number })),
}
beforeEach(() => { getUsers.mockReset().mockResolvedValue(USERS); getUsersCountries.mockReset().mockResolvedValue(COUNTRIES); getUsersGender.mockReset().mockResolvedValue(GENDER) })
const show = (page: React.ReactElement) => render(<MemoryRouter>{page}</MemoryRouter>)

describe('Usuarios rules', () => {
  it('compares players per club as shown, lower is better, and no clubs is red', () => {
    const all = { players: 682, clubs: 76 }
    expect(playersPerClub(149, 2, all)).toEqual({ value: 75, verdict: 'red' })
    expect(playersPerClub(36, 4, all)).toEqual({ value: 9, verdict: 'green' })
    expect(playersPerClub(42, 4, all)).toEqual({ value: 11, verdict: 'yellow' })
    expect(playersPerClub(46, 4, all)).toEqual({ value: 12, verdict: 'red' })
    expect(playersPerClub(30, 0, all)).toEqual({ value: null, verdict: 'red' })
    // Under 30 players there is a number and no colour.
    expect(playersPerClub(29, 1, all)).toEqual({ value: 29, verdict: null })
    expect(playersPerClub(29, 0, all)).toEqual({ value: null, verdict: null })
  })
  it('names the countries with hardly a club, or nobody', () => {
    expect(countriesCard({ players: 24, clubs: 4, rows: [{ country: 'ES', players: 24, clubs: 0 }] }).todo).toBeNull()
    expect(countriesCard(USERS.countries!)).toEqual({ title: 'En Argentina y Sudáfrica hay muchos jugadores y casi ningún club', average: 9, todo: 'buscar clubes en Argentina y Sudáfrica. Hay 196 jugadores y solo 3 clubes.' })
    expect(countriesCard({ players: 20, clubs: 2, rows: [{ country: 'ES', players: 20, clubs: 2 }] }).todo).toBeNull()
    expect(countriesCard({ players: 0, clubs: 0, rows: [] })).toMatchObject({ average: null, todo: null })
    expect(countryName('GB')).toBe('Reino Unido')
  })
  it('sign-up is judged against its fixed goal, never with under 30', () => {
    expect(signupCard(USERS.signup!)).toMatchObject({ title: 'El 81% termina el registro', value: 81, before: 'El mes anterior: 70%.', verdict: 'yellow', todo: 'ayudar a completar el perfil. 70 personas eligieron su rol y no terminaron.' })
    const of100 = (finished: number) => signupCard({ now: { started: 100, chose: 95, finished }, before: USERS.signup!.before })
    expect([90, 89, 68, 67].map((f) => of100(f).verdict)).toEqual(['green', 'yellow', 'yellow', 'red'])
    expect(of100(90).todo).toBeNull()
    expect(of100(67).rows.at(-1)?.tone).toBe('red')
    expect(signupCard({ now: { started: 12, chose: 10, finished: 9 }, before: USERS.signup!.before })).toMatchObject({ title: 'Terminaron 9 de 12', value: null, verdict: null, todo: null })
  })
  it('says how many have no known origin, and "Otros" closes the list', () => {
    const card = originsCard({ ...USERS.origins, other: 300 })
    expect(originsCard(USERS.origins!).title).toBe('De 280 de los 473 miembros nuevos no sabemos el origen')
    expect(card.rows.at(-1)?.label).toBe('Otros')
    expect(card.rows.reduce((s, r) => s + r.n, 0)).toBe(763)
    expect(originsCard({ social: 90, unknown_web: 10 })).toMatchObject({ title: 'Sabemos cómo llegaron 90 de los 100 miembros nuevos', todo: 'usar enlaces con origen en las publicaciones y los emails. 10 registros no dicen de dónde vienen.' })
    expect(originsCard({}).title).toBe('No se sumó nadie en 30 días')
  })
  it('new members and known origin are judged against the 30 days before', () => {
    expect(joinedCard(USERS.joined!)).toEqual({ title: '473 en 30 días. En los 30 anteriores, 88', verdict: 'green' })
    expect(joinedCard({ ...USERS.joined!, now: 0, before: 1 })).toMatchObject({ verdict: null })
    expect(knownOrigin(USERS.joined!)).toEqual({ title: 'Sin contar iPhone, sabemos de dónde viene el 73%', before: 'El mes anterior: 80%.', verdict: 'yellow' })
    expect(knownOrigin({ ...USERS.joined!, told_before: 20, known_before: 10 })).toMatchObject({ before: null, verdict: null })
    expect(knownOrigin({ ...USERS.joined!, told: 12, known: 3 })).toEqual({ title: null, before: null, verdict: null })
  })
  it('percent never says 0% or 100% when it is not', () => {
    expect([percent(3, 1560), percent(999, 1000), percent(0, 10), percent(10, 10), percent(1, 0)]).toEqual(['<1%', '>99%', '0%', '100%', null])
  })
  it('devices: the share is over those we know', () => {
    expect(devicesCard(USERS.devices!).title).toBe('El 73% usa iPhone')
    expect(devicesCard({ ...USERS.devices!, active: 130 }).title).toBe('Desde qué dispositivo entran')
    expect(devicesCard({ ...USERS.devices!, browser: 0 }).todo).toBeNull()
  })
  it('players: what there is against what clubs look for', () => {
    const p = USERS.players!
    const card = playersCard(p)
    expect(card).toMatchObject({ title: 'El 33% son mujeres, y los clubes las buscan en el 56% de sus oportunidades', chip: { tone: 'red', say: 'Faltan jugadoras' }, todo: 'buscar jugadoras.' })
    expect(card.genders.map((g) => g.verdict)).toEqual(['green', 'red', null])
    expect(card.positions.map((x) => [x.label, x.wanted, x.verdict])[0]).toEqual(['Mediocampo', 27, null])
    expect(card.note).toBe('De 66 oportunidades abiertas para jugadores. El 5% es para equipos mixtos.')
    expect(playersCard({ ...p, men: 100, women: 555, open_men: 50, open_women: 10 })).toMatchObject({ chip: { say: 'Faltan jugadores' }, todo: 'buscar jugadores.' })
    expect(playersCard({ ...p, men: 300, women: 300, open_women: 26 })).toMatchObject({ chip: { tone: 'green', say: 'Hay suficientes' }, todo: null })
    const few = playersCard({ ...p, open_roles: 29, open_men: 5, open_women: 24 })
    expect(few).toMatchObject({ title: 'Hay casi el doble de jugadores que de jugadoras', chip: { tone: null, say: 'Sin comparación' }, todo: null })
    expect(few.genders.every((g) => g.verdict === null)).toBe(true)
    expect(few.few).toBe(false)
    expect(playersCard({ ...p, men: 7, women: 4, no_gender: 0 })).toMatchObject({ few: true, title: 'Hay 7 jugadores y 4 jugadoras', chip: { tone: null }, todo: null })
    expect(playersCard({ ...p, men: 1, women: 1, no_gender: 0 }).title).toBe('Hay 1 jugador y 1 jugadora')
  })
  it('a mix of roles has no colour, only clubs for that many players', () => {
    expect(rolesCard(USERS.roles!)).toEqual({ title: 'El 76% de los miembros son jugadores', total: 889, perClub: '1 club cada 9' })
    expect(rolesCard({ player: 5 }).perClub).toBeNull()
  })
  it('age: the goal is everyone, and one missing is not green', () => {
    expect(ageCard(USERS.age!)).toMatchObject({ title: 'El 98% confirmó su edad', missing: 14, verdict: 'yellow', line: 'Meta: 100%. Faltan 14 de 796 personas.', note: '14 perfiles están ocultos hasta que agreguen su fecha.' })
    const of = (people: number, confirmed: number) => ageCard({ people, confirmed, missing: { player: people - confirmed, coach: 0, umpire: 0 }, hidden: 0 })
    expect(of(1000, 999)).toMatchObject({ verdict: 'yellow', line: 'Meta: 100%. Falta 1 de 1.000 personas.' })
    expect(of(1000, 1000)).toMatchObject({ title: 'Todos confirmaron su edad', verdict: 'green', line: 'Meta: 100%.' })
    expect(of(5, 4)).toMatchObject({ title: '4 de 5 confirmaron su edad', value: null, verdict: null })
  })
  it('countries: sentences', () => {
    expect(countriesSummary(COUNTRIES)).toBe('Miembros de 14 países. Hay 40 que todavía no pusieron el suyo.')
    expect(peopleTitle(COUNTRIES)).toBe('Argentina tiene más jugadores. Australia, más clubes')
    const card = clubsCard(COUNTRIES)
    expect(card.title).toBe('3 países tienen más de la mitad de los clubes: 44 de 76')
    expect(card.rows).toHaveLength(7)
    expect(card.rows.reduce((s, r) => s + r.clubs, 0)).toBe(76)
    expect(card.todo).toBe('pedirles a los otros 50 clubes que publiquen una oportunidad. Hoy la tienen 26.')
  })
  it('gender: everyone is the reference, and only the return rate has a colour', () => {
    const rows = genderRows(GENDER)
    expect(rows.find((x) => x.label === 'Vuelven al mes')?.cells).toEqual([{ text: '45%', verdict: 'green' }, { text: '39%', verdict: 'yellow' }, { text: '42%', verdict: null }])
    expect(rows.find((x) => x.label.startsWith('Un club'))?.cells.every((x) => 'text' in x && x.verdict === null)).toBe(true)
    expect(rows.find((x) => x.label === 'Entraron en 30 días')?.cells[0]).toEqual({ n: 360, of: 430 })
  })
  it('countries: back after a month is judged against all of Hockia, from 30 cases', () => {
    expect(countryReturn(COUNTRIES.rows[0], COUNTRIES)).toEqual({ text: '41%', verdict: 'green' })
    expect(countryReturn(COUNTRIES.rows[3], COUNTRIES)).toEqual({ text: '2 de 23', verdict: null })
    expect(countriesReference(COUNTRIES)).toBe('Para comparar: en todo Hockia hay 9 jugadores por club, y al mes vuelve el 31%.')
    expect(countriesReference({ ...COUNTRIES, clubs: 0, month_cases: 5 })).toBeNull()
  })
  it('gender: applications against the average, grey with one opportunity', () => {
    expect(demand({ roles: 1, applications: 5 }, GENDER)).toEqual({ value: 5, verdict: null })
    expect(demand({ roles: 0, applications: 0 }, GENDER)).toEqual({ value: null, verdict: null })
    expect(demand(GENDER.positions[1].men, GENDER)).toEqual({ value: 12, verdict: 'yellow' })
    expect(genderCard(GENDER)).toMatchObject({ title: 'Los clubes buscan más jugadoras, pero se suman muchos más jugadores', todo: 'traer más jugadoras. Hay 37 oportunidades para ellas: cada una recibe 8 postulaciones, y las de hombres, 24.' })
    // With under 30 new players the two sides are not compared, nor one opportunity said in plural.
    const joined = (men: number, women: number) => genderCard({ ...GENDER, men: { ...GENDER.men, joined: men }, women: { ...GENDER.women, joined: women } }).title
    expect([joined(0, 0), joined(20, 9), joined(20, 10)]).toEqual(['Los clubes buscan más jugadoras de las que hay', 'Los clubes buscan más jugadoras de las que hay', 'Los clubes buscan más jugadoras, pero se suman muchos más jugadores'])
    expect(genderCard({ ...GENDER, roles: 1, men: { ...GENDER.men, roles: 0, applications: 0 }, women: { ...GENDER.women, roles: 1, applications: 5 } }).todo).toBe('traer más jugadoras. Hay 1 oportunidad para ellas.')
    expect(positionsTitle(GENDER)).toBe('Faltan jugadoras en todas las posiciones')
    expect(monthsCard(GENDER)).toEqual({ title: 'En diciembre, el 24% de los jugadores nuevos fueron mujeres', before: 'De agosto a noviembre, el 38%.', verdict: 'red' })
    expect(monthsCard({ ...GENDER, months: [...GENDER.months.slice(0, 4), { month: '2027-01-01', all: 4, men: 3, women: 1 }] })).toEqual({ title: 'En enero, 1 de 4 jugadores nuevos fue mujer', before: null, verdict: null })
    expect(monthsCard({ ...GENDER, months: [{ month: '2027-01-01', all: 40, men: 30, women: 10 }] })).toMatchObject({ before: null, verdict: null })
  })
})

describe('Usuarios pages', () => {
  it('shows every card and links to its lists', async () => {
    show(<AdminPeople />)
    expect(await screen.findByText('889 miembros: el 85% de los registros')).toBeInTheDocument()
    expect(screen.getByText('Regular: falta hasta un cuarto')).toBeInTheDocument()
    expect(screen.getAllByText('Falta poco')).toHaveLength(2)
    const links = screen.getAllByRole('link').map((a) => a.getAttribute('href'))
    expect(links).toEqual(expect.arrayContaining(['/admin/people/countries', '/admin/people/gender', '/admin/directory?status=unfinished', '/admin/directory?status=no_birth_date', '/admin/settings?seccion=usuarios']))
    expect(document.body.textContent).not.toMatch(/—|undefined|NaN/)
  })
  it('a block that could not be read is never a zero', async () => {
    getUsers.mockResolvedValue({ ...USERS, devices: null })
    show(<AdminPeople />)
    expect((await screen.findByText('Desde qué dispositivo entran')).closest('section')).toHaveTextContent('No se pudo calcular')
    expect(screen.getByText('889 miembros: el 85% de los registros')).toBeInTheDocument()
  })
  it('nothing read: try again', async () => {
    getUsers.mockRejectedValueOnce(new Error('down'))
    show(<AdminPeople />)
    fireEvent.click(await screen.findByRole('button', { name: 'Probar de nuevo' }))
    expect(await screen.findByText('889 miembros: el 85% de los registros')).toBeInTheDocument()
  })
  it('Países shows 11 and then all', async () => {
    show(<AdminPeopleCountries />)
    const table = await screen.findByRole('table', { name: 'Personas y clubes por país' })
    expect(within(table).getAllByRole('row')).toHaveLength(12)
    fireEvent.click(screen.getByRole('button', { name: 'Ver los otros 3 países' }))
    expect(within(table).getAllByRole('row')).toHaveLength(15)
    expect(within(table).getByRole('row', { name: /India/ })).toHaveTextContent('Sin clubes')
    expect(within(table).getByRole('row', { name: /Países Bajos/ })).toHaveTextContent('Sin jugadores')
    expect(within(screen.getByRole('table', { name: 'Clubes por país' })).getByRole('row', { name: /Australia/ })).toHaveTextContent('11 de 23')
  })
  it('Género y posición draws both sides', async () => {
    show(<AdminPeopleGender />)
    expect(await screen.findByText('Faltan jugadoras en todas las posiciones')).toBeInTheDocument()
    expect(screen.getByText(/27 jugadores no pusieron su género. De los entrenadores no se sabe: falta en 100 de 121./)).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/—|undefined|NaN/)
  })
  it('belongs to Usuarios in the menu', () => {
    expect(SECTIONS.find((s) => s.key === 'usuarios')?.to).toBe('/admin/people')
    expect(sectionOf('/admin/people/countries', '')).toBe('usuarios')
    expect(sectionOf('/admin/attribution', '')).toBe('usuarios')
  })

  it('on a phone: gender rows are stacked and still a table; countries scroll with a name; no empty column', async () => {
    const gender = show(<AdminPeopleGender />)
    const table = await screen.findByRole('table', { name: 'Hombres y mujeres' })
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['', 'Hombres', 'Mujeres', 'Todos'])
    expect(within(table).getByRole('rowheader', { name: 'Miembros' }).closest('tr')).toHaveClass('grid', 'grid-cols-3', 'sm:table-row')
    gender.unmount()
    const countries = show(<AdminPeopleCountries />)
    expect(await screen.findByRole('region', { name: 'Personas y clubes por país' })).toHaveAttribute('tabindex', '0')
    countries.unmount()
    const people = show(<AdminPeople />)
    expect(await screen.findByText('Buscan los clubes')).toBeInTheDocument()
    people.unmount()
    getUsers.mockResolvedValue({ ...USERS, players: { ...USERS.players!, open_roles: 29 } })
    show(<AdminPeople />)
    expect(await screen.findByText('Por posición')).toBeInTheDocument()
    expect(screen.queryByText('Buscan los clubes')).toBeNull()
  })
})
