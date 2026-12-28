/** Usuarios > Género y posición: players only (new admin portal, slice B). Counts only. */
import { getUsersGender } from '../api/portalApi'
import { MIN_CASES, monthName, n, percent } from '../lib/portal'
import { demand, genderCard, genderRows, monthsCard, positionName, positionsTitle, type GenderData } from '../lib/people'
import { PEOPLE_EXPLAIN as WHY } from '../lib/peopleExplanations'
import { BackToPeople, Cell, Chip, ColourLegend, DataTable, Judged, PageState, TitledCard, Todo } from '../components/portal/PortalParts'
import { usePortalRead } from '../hooks/usePortalRead'

const sub = 'mt-1 text-[16px] leading-[1.45] text-[#5B5B66]'

export function AdminPeopleGender() {
  const { data, failed, retry } = usePortalRead(getUsersGender, 'Género y posición')
  return (
    <div className="text-[#17171C]" data-testid="admin-people-gender">
      <BackToPeople />
      <h1 className="text-[28px] font-bold tracking-[-0.02em] sm:text-[32px]">Género y posición</h1>
      <p className="mb-6 mt-1.5 text-[16.5px] text-[#5B5B66]">Qué jugadores y jugadoras hay, y qué buscan los clubes.</p>
      <ColourLegend />
      {data ? <Ready g={data} /> : <PageState failed={failed} retry={retry} />}
    </div>
  )
}

function Demand({ side, all }: { side: { roles: number; applications: number }; all: GenderData }) {
  const d = demand(side, all)
  return d.value == null ? <span className="font-normal text-[#5B5B66]">Ninguna abierta</span> : <Judged value={n(d.value)} tone={d.verdict} />
}

/** Applications for each opportunity, and under it how many players there are. */
function Position({ side, all, one, many }: { side: GenderData['positions'][number]['men']; all: GenderData; one: string; many: string }) {
  return <><Demand side={side} all={all} /><span className="mt-1 block text-[14.5px] font-normal text-[#5B5B66]">{n(side.players)} {side.players === 1 ? one : many}</span></>
}

function Ready({ g }: { g: GenderData }) {
  const card = genderCard(g)
  const months = monthsCard(g)
  const single = g.positions.some((p) => p.men.roles === 1 || p.women.roles === 1)
  return (
    <div className="grid grid-cols-1 gap-[18px]">
      <TitledCard label="Hombres y mujeres" title={card.title} explanation={WHY.gender}>
        <DataTable caption="Hombres y mujeres" minWidth={370} head={['', 'Hombres', 'Mujeres', 'Todos']} rows={[
          ...genderRows(g).map((r) => ({ key: r.label, cells: [r.label, ...r.cells.map((cell, i) => <Cell key={i} cell={cell} />)] })),
          { key: 'demand', cells: ['Postulaciones por oportunidad abierta', <Demand key="m" side={g.men} all={g} />, <Demand key="w" side={g.women} all={g} />, g.roles > 0 ? n(Math.round(g.applications / g.roles)) : ''] },
        ]} />
        <Todo text={card.todo} />
        <p className={`${sub} mt-2.5`}>{card.missing}</p>
      </TitledCard>

      <TitledCard label="Por posición" title={positionsTitle(g)} explanation={WHY.positions}>
        <p className={sub}>Cuántas postulaciones recibe cada oportunidad abierta, y cuántos hay de cada posición.{g.roles > 0 ? ` El promedio de Hockia es ${n(Math.round(g.applications / g.roles))}.` : ''}</p>
        <DataTable caption="Postulaciones por oportunidad y jugadores, por posición" head={['Posición', 'Hombres', 'Mujeres']}
          rows={g.positions.map((p) => ({ key: p.position, cells: [positionName(p.position), <Position key="m" side={p.men} all={g} one="jugador" many="jugadores" />, <Position key="w" side={p.women} all={g} one="jugadora" many="jugadoras" />] }))} />
        {single && <p className={`${sub} mt-3`}>En gris: hay una sola oportunidad abierta, no alcanza para comparar.</p>}
      </TitledCard>

      <TitledCard label="Jugadores nuevos por mes" title={months.title} explanation={WHY.genderMonths} chip={<Chip tone={months.verdict} against="before" empty="Sin comparación" />}>
        {months.before && <p className={sub}>{months.before}</p>}
        <DataTable caption="Jugadores nuevos por mes" head={['Mes', 'Hombres', 'Mujeres', 'Mujeres, del total']}
          rows={g.months.map((m, i) => ({ key: m.month, cells: [
            `${monthName(m.month).replace(/^./, (c) => c.toUpperCase())}${i === g.months.length - 1 ? '*' : ''}`,
            <span key="m" className="font-normal text-[#5B5B66]">{n(m.men)}</span>, <span key="w" className="font-normal text-[#5B5B66]">{n(m.women)}</span>,
            m.all < MIN_CASES ? `${n(m.women)} de ${n(m.all)}` : percent(m.women, m.all),
          ] }))} />
        <p className={`${sub} mt-3`}>* Hasta hoy.</p>
      </TitledCard>
    </div>
  )
}
