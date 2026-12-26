import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { SECTIONS, percent, sectionOf } from '@/features/admin/lib/portal'
import {
  ageCard, clubsCard, countriesCard, countriesSummary, countryName, demand, devicesCard, genderCard, monthsCard, originsCard, peopleTitle,
  joinedCard, knownOrigin, playersCard, playersPerClub, positionsTitle, signupCard, type CountriesData, type GenderData, type UsersData,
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
  players: { men: 430, women: 225, no_gender: 27, positions: { midfielder: 214, forward: 187, defender: 172, goalkeeper: 109 }, open_roles: 66, open_men: 26, open_women: 37 },
}
const row = (country: string, players: number, coaches: number, clubs: number, clubs_open: number, month_hits: number, month_cases: number) => ({ country, members: players + coaches + clubs, players, coaches, clubs, clubs_open, month_hits, month_cases })
const COUNTRIES: CountriesData = { no_country: 40, players: 682, clubs: 76, clubs_open: 26, rows: [
  row('AR', 149, 30, 2, 0, 33, 81), row('AU', 60, 17, 23, 11, 14, 36), row('GB', 60, 10, 11, 5, 1, 29), row('ZA', 47, 5, 1, 0, 2, 23), row('PK', 35, 4, 2, 0, 16, 21), row('ES', 28, 8, 4, 1, 4, 12),
  row('IT', 27, 4, 9, 4, 5, 9), row('BE', 23, 7, 2, 0, 2, 11), row('IN', 25, 2, 0, 0, 2, 2), row('NZ', 21, 2, 2, 0, 2, 5), row('DE', 18, 5, 2, 0, 2, 3), row('FR', 3, 0, 4, 2, 0, 0), row('IE', 3, 0, 4, 1, 0, 0), row('NL', 0, 0, 10, 2, 0, 0)] }
const side = (members: number, joined: number, opened: number, month_hits: number, month_cases: number, applied: number, roles: number, applications: number, written: number) => ({ members, joined, opened, month_hits, month_cases, applied, roles, applications, written })
const pos = (position: string, men: [number, number, number], women: [number, number, number]) => ({ position, men: { players: men[0], roles: men[1], applications: men[2] }, women: { players: women[0], roles: women[1], applications: women[2] } })
const GENDER: GenderData = {
  today: '2026-12-24', men: side(430, 286, 360, 45, 100, 113, 26, 626, 25), women: side(225, 93, 163, 39, 100, 57, 37, 311, 59),
  no_gender: 27, coaches: 121, coaches_no_gender: 100, roles: 63, applications: 937,
  positions: [pos('goalkeeper', [68, 1, 5], [39, 7, 35]), pos('defender', [110, 5, 60], [52, 3, 30]), pos('midfielder', [140, 9, 342], [63, 14, 154]), pos('forward', [112, 10, 200], [71, 13, 91])],
  months: [['08', 11, 5], ['09', 11, 8], ['10', 20, 12], ['11', 33, 24], ['12', 275, 89]].map(([m, men, women]) => ({ month: `2026-${m}-01`, men: men as number, women: women as number })),
}
beforeEach(() => { getUsers.mockReset().mockResolvedValue(USERS); getUsersCountries.mockReset().mockResolvedValue(COUNTRIES); getUsersGender.mockReset().mockResolvedValue(GENDER) })
const show = (page: React.ReactElement) => render(<MemoryRouter>{page}</MemoryRouter>)

describe('Usuarios rules', () => {
  it('compares players per club as shown, lower is better, and no clubs is red', () => {
    const all = { players: 682, clubs: 76 }
    expect(playersPerClub(149, 2, all)).toEqual({ value: 75, verdict: 'red' })
    expect(playersPerClub(18, 2, all)).toEqual({ value: 9, verdict: 'green' })
    expect(playersPerClub(21, 2, all)).toEqual({ value: 11, verdict: 'yellow' })
    expect(playersPerClub(23, 2, all)).toEqual({ value: 12, verdict: 'red' })
    expect(playersPerClub(25, 0, all)).toEqual({ value: null, verdict: 'red' })
  })
  it('names the countries with hardly a club, or nobody', () => {
    expect(countriesCard(USERS.countries!)).toEqual({ title: 'En Argentina y Sudáfrica hay muchos jugadores y casi ningún club', average: 9, todo: 'buscar clubes en Argentina y Sudáfrica. Hay 196 jugadores y solo 3 clubes.' })
    expect(countriesCard({ players: 20, clubs: 2, rows: [{ country: 'ES', players: 20, clubs: 2 }] }).todo).toBeNull()
    expect(countriesCard({ players: 0, clubs: 0, rows: [] })).toMatchObject({ average: null, todo: null })
    expect(countryName('GB')).toBe('Reino Unido')
  })
  it('sign-up is judged against the month before, never with under 30', () => {
    expect(signupCard(USERS.signup!)).toMatchObject({ title: 'El 81% termina el registro', before: 'Los 30 días anteriores: 70%.', verdict: 'green' })
    expect(signupCard({ now: { started: 12, chose: 10, finished: 9 }, before: USERS.signup!.before })).toMatchObject({ title: 'Terminaron 9 de 12', verdict: null })
  })
  it('says how many have no known origin, and "Otros" closes the list', () => {
    const card = originsCard({ ...USERS.origins, other: 300 })
    expect(originsCard(USERS.origins!).title).toBe('De 280 de los 473 miembros nuevos no sabemos el origen')
    expect(card.rows.at(-1)?.label).toBe('Otros')
    expect(card.rows.reduce((s, r) => s + r.n, 0)).toBe(763)
    expect(originsCard({ social: 90, unknown_web: 10 })).toMatchObject({ title: 'Sabemos cómo llegaron 90 de los 100 miembros nuevos', todo: null })
    expect(originsCard({}).title).toBe('No se sumó nadie en 30 días')
  })
  it('new members and known origin are judged against the 30 days before', () => {
    expect(joinedCard(USERS.joined!)).toEqual({ title: '473 miembros nuevos en 30 días', before: 'Los 30 días anteriores: 88.', verdict: 'green' })
    expect(knownOrigin(USERS.joined!)).toEqual({ title: 'Sin contar iPhone, sabemos de dónde viene el 73%', before: 'Los 30 días anteriores: 80%.', verdict: 'yellow' })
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
  it('players: the sentence follows the ratio, and the advice only while it holds', () => {
    const p = USERS.players!
    expect(playersCard(p).title).toBe('Hay casi el doble de jugadores que de jugadoras')
    expect(playersCard({ ...p, men: 450 }).title).toBe('Hay el doble de jugadores que de jugadoras')
    expect(playersCard({ ...p, men: 470 }).title).toBe('Hay más del doble de jugadores que de jugadoras')
    expect(playersCard({ ...p, men: 338 }).title).toBe('Hay 15 jugadores por cada 10 jugadoras')
    expect(playersCard({ ...p, men: 225 }).title).toBe('Hay casi la misma cantidad de jugadores que de jugadoras')
    expect(playersCard({ ...p, men: 0 }).title).toBe('Qué jugadores hay')
    expect(playersCard(p).todo).toContain('De las 66 oportunidades abiertas para jugadores, 37 son para equipos de mujeres.')
    expect(playersCard({ ...p, open_women: 33 }).todo).toBeNull()
    expect(playersCard({ ...p, women: 500 }).todo).toBeNull()
  })
  it('age: nothing missing says so', () => {
    expect(ageCard(USERS.age!)).toMatchObject({ missing: 14, note: '14 perfiles están ocultos hasta que agreguen su fecha.' })
    expect(ageCard({ people: 5, confirmed: 5, missing: { player: 0, coach: 0, umpire: 0 }, hidden: 0 })).toEqual({ missing: 0, rows: [], note: null })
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
  it('gender: applications against the average, grey with one opportunity', () => {
    expect(demand({ roles: 1, applications: 5 }, GENDER)).toEqual({ value: 5, verdict: null })
    expect(demand({ roles: 0, applications: 0 }, GENDER)).toEqual({ value: null, verdict: null })
    expect(demand(GENDER.positions[1].men, GENDER)).toEqual({ value: 12, verdict: 'yellow' })
    expect(genderCard(GENDER)).toMatchObject({ title: 'Los clubes buscan más jugadoras, pero se suman muchos más jugadores', todo: 'traer más jugadoras. Hay 37 oportunidades para ellas: cada una recibe 8 postulaciones, y las de hombres, 24.' })
    expect(positionsTitle(GENDER)).toBe('Faltan jugadoras en todas las posiciones')
    expect(monthsCard(GENDER)).toEqual({ title: 'En diciembre se sumaron 3 hombres por cada mujer', before: 'De agosto a noviembre se sumaban 15 hombres por cada 10 mujeres.' })
    expect(monthsCard({ ...GENDER, months: [{ month: '2027-01-01', men: 3, women: 1 }] })).toEqual({ title: 'Hombres y mujeres que se sumaron', before: null })
  })
})

describe('Usuarios pages', () => {
  it('shows every card and links to its lists', async () => {
    show(<AdminPeople />)
    expect(await screen.findByText('889 miembros, de 1.041 registros')).toBeInTheDocument()
    const links = screen.getAllByRole('link').map((a) => a.getAttribute('href'))
    expect(links).toEqual(expect.arrayContaining(['/admin/people/countries', '/admin/people/gender', '/admin/directory?status=unfinished', '/admin/directory?status=no_birth_date', '/admin/settings?seccion=usuarios']))
    expect(document.body.textContent).not.toMatch(/—|undefined|NaN/)
  })
  it('a block that could not be read is never a zero', async () => {
    getUsers.mockResolvedValue({ ...USERS, devices: null })
    show(<AdminPeople />)
    expect((await screen.findByText('Desde qué dispositivo entran')).closest('section')).toHaveTextContent('No se pudo calcular')
    expect(screen.getByText('889 miembros, de 1.041 registros')).toBeInTheDocument()
  })
  it('nothing read: try again', async () => {
    getUsers.mockRejectedValueOnce(new Error('down'))
    show(<AdminPeople />)
    fireEvent.click(await screen.findByRole('button', { name: 'Probar de nuevo' }))
    expect(await screen.findByText('889 miembros, de 1.041 registros')).toBeInTheDocument()
  })
  it('Países shows 11 and then all', async () => {
    show(<AdminPeopleCountries />)
    const table = await screen.findByRole('table', { name: 'Personas y clubes por país' })
    expect(within(table).getAllByRole('row')).toHaveLength(12)
    fireEvent.click(screen.getByRole('button', { name: 'Ver los otros 3 países' }))
    expect(within(table).getAllByRole('row')).toHaveLength(15)
    expect(within(table).getByRole('row', { name: /India/ })).toHaveTextContent('Sin clubes')
    expect(within(table).getByRole('row', { name: /Países Bajos/ })).toHaveTextContent('Sin jugadores')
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
})
