/**
 * Usuarios (new admin portal, slice B; founder approved 2026-12-24): who is
 * in Hockia, where from, and where they get stuck. Counts only. One read; a
 * block that could not be read says so and the others work.
 */
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { getUsers } from '../api/portalApi'
import { MIN_CASES, n, noColour, percent } from '../lib/portal'
import {
  SIGNUP_GOAL, ageCard, countriesCard, countryName, devicesCard, joinedCard, knownOrigin, memberMonths, originsCard, playersCard, playersPerClub, reminderRows, roleRows,
  rolesCard, signupCard, type MixRow, type UsersData,
} from '../lib/people'
import { PEOPLE_EXPLAIN as WHY } from '../lib/peopleExplanations'
import { Chip, ColourLegend, DataTable, Judged, Meter, MonthBars, PageState, RowBars, Share, SplitBar, TitledCard, Todo, Unread, pillLink } from '../components/portal/PortalParts'
import { GoToSpot } from '../components/portal/GoToSpot'
import { usePortalRead } from '../hooks/usePortalRead'

const sub = 'mt-1 text-[16px] leading-[1.45] text-[#5B5B66]'
const part = 'mt-4 border-t border-[#ECECF1] pt-4 text-[16.5px] font-bold'

export function AdminPeople() {
  const { data, failed, retry } = usePortalRead(getUsers, 'Usuarios')
  return (
    <div className="text-[#17171C]" data-testid="admin-people">
      <h1 className="text-[28px] font-bold tracking-[-0.02em] sm:text-[32px]">Usuarios</h1>
      <p className="mb-6 mt-1.5 text-[16.5px] text-[#5B5B66]">Todas las personas y clubes que se registraron en Hockia.</p>
      <GoToSpot read={data ? 'ready' : failed ? 'failed' : 'loading'} />
      <ColourLegend />
      {data ? <Ready d={data} /> : <PageState failed={failed} retry={retry} />}
      <p className="mt-6 text-[15.5px] text-[#5B5B66]">
        <Link to="/admin/settings?seccion=usuarios" className="inline-flex min-h-11 items-center font-semibold text-[#6C2BD9] underline-offset-2 hover:underline">Ver las páginas de antes</Link>
      </p>
    </div>
  )
}

function Ready({ d }: { d: UsersData }) {
  const { groups, unfinished } = d
  return (
    <div className="grid grid-cols-1 gap-[18px]">
      {groups ? (
        <TitledCard label="Quiénes son" title={groups.registered < MIN_CASES ? `${n(groups.members)} miembros, de ${n(groups.registered)} registros` : `${n(groups.members)} miembros: el ${percent(groups.members, groups.registered)} de los registros`} explanation={WHY.groups}>
          <SplitBar parts={[
            { label: 'Miembros', n: groups.members, color: '#6C2BD9' }, { label: 'No terminaron el registro', n: groups.unfinished, color: '#C9B2F2' },
            { label: 'Menores de 18', n: groups.under18, color: '#9A9AA5' }, { label: 'Bloqueados', n: groups.blocked, color: '#3F3F49' },
          ]} />
        </TitledCard>
      ) : <Unread label="Quiénes son" />}

      <Columns
        left={<><Where c={d.countries} /><Age a={d.age} /><Roles r={d.roles} /><Devices v={d.devices} /></>}
        right={(
          <>
            <SignUp s={d.signup} />
            {unfinished ? (
              <TitledCard spot="sin-terminar" label="Registro sin terminar" title={unfinished.total === 1 ? '1 persona o club' : `${n(unfinished.total)} personas y clubes`} explanation={WHY.unfinished}>
                <h3 className="mt-3 text-[16.5px] font-bold">Recordatorios que recibió cada uno</h3>
                <RowBars rows={reminderRows(unfinished)} of={unfinished.total} />
                {unfinished.total > 0 && <Link to="/admin/directory?status=unfinished" className={pillLink}>Ver quiénes son</Link>}
              </TitledCard>
            ) : <Unread label="Registro sin terminar" spot="sin-terminar" />}
            <Origins o={d.origins} j={d.joined} />
            <Joined months={d.months} j={d.joined} today={d.today} />
            <Players p={d.players} />
          </>
        )}
      />
    </div>
  )
}

/** Two columns that fill on their own, so a short card leaves no hole beside a long one. */
function Columns({ left, right }: { left: ReactNode; right: ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-[18px] lg:grid-cols-2">
      <div className="grid min-w-0 grid-cols-1 content-start gap-[18px]">{left}</div>
      <div className="grid min-w-0 grid-cols-1 content-start gap-[18px]">{right}</div>
    </div>
  )
}

function Roles({ r }: { r: UsersData['roles'] }) {
  if (!r) return <Unread label="Por rol" spot="roles" />
  const card = rolesCard(r)
  return (
    <TitledCard spot="roles" label="Por rol" title={card.title} explanation={WHY.roles}>
      <RowBars rows={roleRows(r)} of={card.total} />
      <p className="mt-4 border-t border-[#ECECF1] pt-4 text-[16px] leading-[1.45]">
        Es una mezcla: ningún porcentaje es bueno ni malo solo.{card.perClub && <> Lo que cuenta es que haya clubes para tantos jugadores: hoy hay <b>{card.perClub}</b>.</>}
      </p>
    </TitledCard>
  )
}

function Joined({ months, j, today }: { months: UsersData['months']; j: UsersData['joined']; today: string }) {
  if (!months) return <Unread label="Miembros nuevos" />
  const card = j && joinedCard(j)
  return (
    <TitledCard label="Miembros nuevos" title={card?.title} explanation={WHY.months} chip={card && <Chip tone={card.verdict} against="before" empty={noColour(j?.before)} />}>
      <MonthBars bars={memberMonths(months, today)} />
      <p className={`${sub} mt-3`}>* Hasta hoy.</p>
    </TitledCard>
  )
}

function Where({ c }: { c: UsersData['countries'] }) {
  if (!c) return <Unread label="Dónde están" />
  const card = countriesCard(c)
  return (
    <TitledCard label="Dónde están" title={card.title} explanation={WHY.where}>
      <DataTable caption="Los 7 países con más jugadores" head={['País', 'Jugadores', 'Clubes', 'Jugadores por club']} rows={c.rows.map((r) => {
        const per = playersPerClub(r.players, r.clubs, c)
        return { key: r.country, cells: [countryName(r.country), <Share key="p" part={r.players} whole={c.players} />, n(r.clubs), <Judged key="j" value={per.value == null ? 'Sin clubes' : n(per.value)} tone={per.verdict} />] }
      })} />
      {card.average != null && <p className={`${sub} mt-3`}>Para comparar: en todo Hockia hay {n(card.average)} jugadores por club.</p>}
      <Todo text={card.todo} />
      <Link to="/admin/people/countries" className={pillLink}>Ver todos los países</Link>
    </TitledCard>
  )
}

const GOAL_WORDS = { green: 'Llega a la meta', yellow: 'Falta poco', red: 'Falta mucho' }

function SignUp({ s }: { s: UsersData['signup'] }) {
  if (!s) return <Unread label="Registro en 30 días" />
  const card = signupCard(s)
  return (
    <TitledCard label="Registro en 30 días" title={card.title} explanation={WHY.signup} chip={<Chip tone={card.verdict} against="goal" say={card.verdict ? GOAL_WORDS[card.verdict] : undefined} />}>
      {card.value != null && <Meter value={card.value} goal={SIGNUP_GOAL} unit="%" whole />}
      {card.before && <p className={sub}>{card.before}</p>}
      <RowBars rows={card.rows} of={s.now.started} />
      <Todo text={card.todo} />
    </TitledCard>
  )
}

function Origins({ o, j }: { o: UsersData['origins']; j: UsersData['joined'] }) {
  if (!o) return <Unread label="Cómo llegaron en 30 días" spot="como-llegaron" />
  const card = originsCard(o)
  const known = j && knownOrigin(j)
  return (
    <TitledCard spot="como-llegaron" label="Cómo llegaron en 30 días" title={known?.title ?? card.title} explanation={WHY.origins} chip={known && <Chip tone={known.verdict} against="before" empty="Sin comparación" />}>
      {known?.before && <p className={sub}>{known.before}</p>}
      <RowBars rows={card.rows} of={card.total} />
      <Todo text={card.todo} />
    </TitledCard>
  )
}

function Age({ a }: { a: UsersData['age'] }) {
  if (!a) return <Unread label="Edad confirmada" spot="edad" />
  const card = ageCard(a)
  return (
    <TitledCard spot="edad" label="Edad confirmada" title={card.title} explanation={WHY.age} chip={<Chip tone={card.verdict} against="goal" say={card.verdict ? GOAL_WORDS[card.verdict] : undefined} />}>
      {card.value != null && (
        <div className="relative mt-3 h-[30px]" aria-hidden="true">
          <div className="absolute left-0 top-2 h-3.5 rounded-l-[7px] bg-[#F6B5B5]" style={{ width: 'calc(75% - 2px)' }} />
          <div className={`absolute right-0 top-2 h-3.5 rounded-r-[7px] ${card.verdict === 'green' ? 'bg-[#96D3AB]' : 'bg-[#FADB74]'}`} style={{ left: '75%' }} />
          <span className="absolute top-0 h-[30px] w-1 -translate-x-1/2 rounded-sm bg-[#17171C] shadow-[0_0_0_2px_#fff]" style={{ left: `${Math.min(99.5, card.value)}%` }} />
        </div>
      )}
      <p className={`${sub} mt-2.5`}>{card.line}{card.note && ` ${card.note}`}</p>
      {card.missing > 0 && <Link to="/admin/directory?status=no_birth_date" className={pillLink}>Ver quiénes son</Link>}
    </TitledCard>
  )
}

function Devices({ v }: { v: UsersData['devices'] }) {
  if (!v) return <Unread label="Desde qué dispositivo entran" spot="dispositivos" />
  const card = devicesCard(v)
  return (
    <TitledCard spot="dispositivos" label="Desde qué dispositivo entran" title={card.title} explanation={WHY.devices} chip={<Chip tone={null} against="before" empty="Sin comparación" />}>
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
  // With few open roles there is no share to show, so no column.
  const looked = p.open_roles >= MIN_CASES
  const row = (r: MixRow) => ({ key: r.label, cells: [
    r.label,
    card.few ? '' : <span key="n" className="font-normal text-[#5B5B66]">{n(r.n)}</span>,
    card.few ? n(r.n) : r.verdict ? <Judged key="h" value={percent(r.n, card.total) ?? ''} tone={r.verdict} /> : percent(r.n, card.total),
    ...(looked ? [r.wanted == null ? '' : percent(r.wanted, p.open_roles)] : []),
  ] })
  return (
    <TitledCard label="Qué jugadores hay" title={card.title} explanation={WHY.players} chip={<Chip tone={card.chip.tone} against="goal" empty={card.chip.say} say={card.chip.say} />}>
      <DataTable caption={looked ? 'Jugadores por género y posición, y qué buscan los clubes' : 'Jugadores por género y posición'} head={['', '', 'Hay', ...(looked ? ['Buscan los clubes'] : [])]} rows={[...card.genders.map((r) => ({ ...row(r), key: `g ${r.label}` })), { key: 'positions', heading: 'Por posición' }, ...card.positions.map(row)]} />
      {card.note && <p className={`${sub} mt-3`}>{card.note}</p>}
      <Todo text={card.todo} />
      <Link to="/admin/people/gender" className={pillLink}>Ver por género y posición</Link>
    </TitledCard>
  )
}
