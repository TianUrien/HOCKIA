/**
 * Usuarios (new admin portal, slice B; founder approved 2026-12-24): who is
 * in Hockia, where from, and where they get stuck. Counts only. One read; a
 * block that could not be read says so and the others work.
 */
import { Link } from 'react-router-dom'
import { getUsers } from '../api/portalApi'
import { n, percent } from '../lib/portal'
import {
  ageCard, countriesCard, countryName, devicesCard, joinedCard, knownOrigin, memberMonths, originsCard, playersCard, playersPerClub, reminderRows, roleRows, signupCard, type UsersData,
} from '../lib/people'
import { PEOPLE_EXPLAIN as WHY } from '../lib/peopleExplanations'
import { Chip, DataTable, Judged, MonthBars, PageState, RowBars, SplitBar, TitledCard, Todo, Unread, pillLink } from '../components/portal/PortalParts'
import { usePortalRead } from '../hooks/usePortalRead'

const sub = 'mt-1 text-[16px] leading-[1.45] text-[#5B5B66]'
const part = 'mt-4 border-t border-[#ECECF1] pt-4 text-[16.5px] font-bold'

export function AdminPeople() {
  const { data, failed, retry } = usePortalRead(getUsers, 'Usuarios')
  return (
    <div className="text-[#17171C]" data-testid="admin-people">
      <h1 className="text-[28px] font-bold tracking-[-0.02em] sm:text-[32px]">Usuarios</h1>
      <p className="mb-6 mt-1.5 text-[16.5px] text-[#5B5B66]">Todas las personas y clubes que se registraron en Hockia.</p>
      {data ? <Ready d={data} /> : <PageState failed={failed} retry={retry} />}
      <p className="mt-6 text-[15.5px] text-[#5B5B66]">
        <Link to="/admin/settings?seccion=usuarios" className="inline-flex min-h-11 items-center font-semibold text-[#6C2BD9] underline-offset-2 hover:underline">Ver las páginas de antes</Link>
      </p>
    </div>
  )
}

function Ready({ d }: { d: UsersData }) {
  const joined = d.joined && joinedCard(d.joined)
  return (
    <div className="grid grid-cols-1 gap-[18px]">
      {d.groups ? (
        <TitledCard label="Quiénes son" title={`${n(d.groups.members)} miembros, de ${n(d.groups.registered)} registros`} explanation={WHY.groups}>
          <SplitBar parts={[
            { label: 'Miembros', n: d.groups.members, color: '#6C2BD9' }, { label: 'No terminaron el registro', n: d.groups.unfinished, color: '#C9B2F2' },
            { label: 'Menores de 18', n: d.groups.under18, color: '#9A9AA5' }, { label: 'Bloqueados', n: d.groups.blocked, color: '#3F3F49' },
          ]} />
        </TitledCard>
      ) : <Unread label="Quiénes son" />}

      <div className="grid grid-cols-1 gap-[18px] lg:grid-cols-2">
        <Where c={d.countries} />
        <div className="grid grid-cols-1 content-start gap-[18px]">
          <SignUp s={d.signup} />
          <Origins o={d.origins} j={d.joined} />
        </div>

        {d.roles ? <TitledCard label="Por rol" explanation={WHY.roles}><RowBars rows={roleRows(d.roles)} of={Object.values(d.roles).reduce<number>((sum, k) => sum + (k ?? 0), 0)} /></TitledCard> : <Unread label="Por rol" />}
        {d.months ? (
          <TitledCard label="Miembros nuevos por mes" title={joined?.title} explanation={WHY.months} chip={joined && <Chip tone={joined.verdict} against="before" />}>
            {joined && <p className={sub}>{joined.before}</p>}
            <MonthBars bars={memberMonths(d.months, d.today)} />
            <p className={`${sub} mt-3`}>* Hasta hoy.</p>
          </TitledCard>
        ) : <Unread label="Miembros nuevos por mes" />}

        {d.unfinished ? (
          <TitledCard label="Registro sin terminar" title={d.unfinished.total === 1 ? '1 persona o club' : `${n(d.unfinished.total)} personas y clubes`} explanation={WHY.unfinished}>
            <h3 className="mt-3 text-[16.5px] font-bold">Recordatorios que recibió cada uno</h3>
            <RowBars rows={reminderRows(d.unfinished)} of={d.unfinished.total} />
            {d.unfinished.total > 0 && <Link to="/admin/directory?status=unfinished" className={pillLink}>Ver quiénes son</Link>}
          </TitledCard>
        ) : <Unread label="Registro sin terminar" />}
        <Age a={d.age} />

        <Devices v={d.devices} />
        <Players p={d.players} />
      </div>
    </div>
  )
}

function Where({ c }: { c: UsersData['countries'] }) {
  if (!c) return <Unread label="Dónde están" />
  const card = countriesCard(c)
  return (
    <TitledCard label="Dónde están" title={card.title} explanation={WHY.where}>
      <DataTable caption="Los 7 países con más jugadores" head={['País', 'Jugadores', 'Clubes', 'Jugadores por club']} rows={c.rows.map((r) => {
        const per = playersPerClub(r.players, r.clubs, c)
        return { key: r.country, cells: [countryName(r.country), n(r.players), n(r.clubs), <Judged key="j" value={per.value == null ? 'Sin clubes' : n(per.value)} tone={per.verdict} />] }
      })} />
      {card.average != null && <p className={`${sub} mt-3`}>En todo Hockia hay {n(card.average)} jugadores por club.</p>}
      <Todo text={card.todo} />
      <Link to="/admin/people/countries" className={pillLink}>Ver todos los países</Link>
    </TitledCard>
  )
}

function SignUp({ s }: { s: UsersData['signup'] }) {
  if (!s) return <Unread label="Registro en 30 días" />
  const card = signupCard(s)
  return (
    <TitledCard label="Registro en 30 días" title={card.title} explanation={WHY.signup} chip={<Chip tone={card.verdict} against="before" />}>
      {card.before && <p className={sub}>{card.before}</p>}
      <RowBars rows={card.rows} of={s.now.started} />
    </TitledCard>
  )
}

function Origins({ o, j }: { o: UsersData['origins']; j: UsersData['joined'] }) {
  if (!o) return <Unread label="Cómo llegaron en 30 días" />
  const card = originsCard(o)
  const known = j && knownOrigin(j)
  return (
    <TitledCard label="Cómo llegaron en 30 días" title={known?.title ?? card.title} explanation={WHY.origins} chip={known && <Chip tone={known.verdict} against="before" />}>
      {known?.before && <p className={sub}>{known.before}</p>}
      <RowBars rows={card.rows} of={card.total} />
      <Todo text={card.todo} />
    </TitledCard>
  )
}

function Age({ a }: { a: UsersData['age'] }) {
  if (!a) return <Unread label="Edad confirmada" />
  const card = ageCard(a)
  return (
    <TitledCard label="Edad confirmada" title={card.missing === 0 ? `Los ${n(a.people)} confirmaron su edad` : `El ${percent(a.confirmed, a.people)} confirmó su edad`} explanation={WHY.age}>
      <div className="mt-3.5 h-3.5 overflow-hidden rounded-full bg-[#ECECF1]" aria-hidden="true"><div className="h-full rounded-full bg-[#6C2BD9]" style={{ width: `${a.people > 0 ? (a.confirmed / a.people) * 100 : 0}%` }} /></div>
      {card.missing > 0 && (
        <>
          <p className={`${sub} mt-3`}>{n(a.confirmed)} de {n(a.people)} jugadores, entrenadores y árbitros.</p>
          <h3 className={part}>{card.missing === 1 ? 'Falta 1' : `Faltan ${n(card.missing)}`} por confirmar</h3>
          <RowBars rows={card.rows} />
          {card.note && <p className={sub}>{card.note}</p>}
          <Link to="/admin/directory?status=no_birth_date" className={pillLink}>Ver quiénes son</Link>
        </>
      )}
    </TitledCard>
  )
}

function Devices({ v }: { v: UsersData['devices'] }) {
  if (!v) return <Unread label="Desde qué dispositivo entran" />
  const card = devicesCard(v)
  return (
    <TitledCard label="Desde qué dispositivo entran" title={card.title} explanation={WHY.devices} chip={<Chip tone={null} against="before" empty="Sin comparación" />}>
      <p className={sub}>De los {n(card.known)} que entraron en 30 días y sabemos con qué. Una persona puede usar más de uno.</p>
      <RowBars rows={card.rows} of={card.known} />
      {v.unknown > 0 && <p className={sub}>{v.unknown === 1 ? 'De otra persona' : `De otros ${n(v.unknown)}`} no sabemos el dispositivo.</p>}
      <h3 className={part}>En el teléfono, la última vez entraron con</h3>
      <SplitBar parts={[{ label: 'La app', n: v.app, color: '#6C2BD9' }, { label: 'El navegador', n: v.browser, color: '#C9B2F2' }]} />
      <Todo text={card.todo} />
    </TitledCard>
  )
}

function Players({ p }: { p: UsersData['players'] }) {
  if (!p) return <Unread label="Qué jugadores hay" />
  const card = playersCard(p)
  return (
    <TitledCard label="Qué jugadores hay" title={card.title} explanation={WHY.players}>
      <RowBars rows={card.genders} of={p.men + p.women + p.no_gender} />
      <h3 className={part}>Por posición</h3>
      <RowBars rows={card.positions} of={p.men + p.women + p.no_gender} />
      <Todo text={card.todo} />
      <Link to="/admin/people/gender" className={pillLink}>Ver por género y posición</Link>
    </TitledCard>
  )
}
