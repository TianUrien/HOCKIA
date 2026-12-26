/** Usuarios > Género y posición: players only (new admin portal, slice B). Counts only. */
import { getUsersGender } from '../api/portalApi'
import { n, shortMonth } from '../lib/portal'
import { demand, genderCard, genderRows, monthsCard, positionName, positionsTitle, type GenderCell, type GenderData } from '../lib/people'
import { PEOPLE_EXPLAIN as WHY } from '../lib/peopleExplanations'
import { BackToPeople, ColourLegend, DataTable, Judged, PageState, Share, TitledCard, Todo } from '../components/portal/PortalParts'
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

function Cell({ cell }: { cell: GenderCell }) {
  if ('text' in cell) return cell.verdict ? <Judged value={cell.text} tone={cell.verdict} /> : <>{cell.text}</>
  return cell.of == null ? <>{n(cell.n)}</> : <Share part={cell.n} whole={cell.of} />
}

function Ready({ g }: { g: GenderData }) {
  const card = genderCard(g)
  const months = monthsCard(g)
  const single = g.positions.some((p) => p.men.roles === 1 || p.women.roles === 1)
  return (
    <div className="grid grid-cols-1 gap-[18px]">
      <TitledCard label="Hombres y mujeres" title={card.title} explanation={WHY.gender}>
        <DataTable caption="Hombres y mujeres" minWidth={480} head={['', 'Hombres', 'Mujeres', 'Todos']} rows={[
          ...genderRows(g).map((r) => ({ key: r.label, cells: [r.label, ...r.cells.map((cell, i) => <Cell key={i} cell={cell} />)] })),
          { key: 'demand', cells: ['Postulaciones por oportunidad abierta', <Demand key="m" side={g.men} all={g} />, <Demand key="w" side={g.women} all={g} />, g.roles > 0 ? n(Math.round(g.applications / g.roles)) : ''] },
        ]} />
        <Todo text={card.todo} />
        <p className={`${sub} mt-2.5`}>{card.missing}</p>
      </TitledCard>

      <TitledCard label="Por posición" title={positionsTitle(g)} explanation={WHY.positions}>
        <p className={sub}>Cuántos hay de cada posición, y cuántas postulaciones recibe cada oportunidad abierta.{g.roles > 0 ? ` El promedio de Hockia es ${n(Math.round(g.applications / g.roles))}.` : ''}</p>
        <DataTable minWidth={600} caption="Jugadores y postulaciones por posición" head={['Posición', 'Hombres', 'Mujeres', 'Postulaciones, hombres', 'Postulaciones, mujeres']}
          rows={g.positions.map((p) => ({ key: p.position, cells: [positionName(p.position), n(p.men.players), n(p.women.players), <Demand key="m" side={p.men} all={g} />, <Demand key="w" side={p.women} all={g} />] }))} />
        {single && <p className={`${sub} mt-3`}>En gris: hay una sola oportunidad abierta, no alcanza para comparar.</p>}
      </TitledCard>

      <TitledCard label="Jugadores nuevos por mes" title={months.title} explanation={WHY.genderMonths}>
        {months.before && <p className={sub}>{months.before}</p>}
        <DataTable caption="Jugadores nuevos por mes" head={['', ...g.months.map((m, i) => `${shortMonth(m.month)}${i === g.months.length - 1 ? '*' : ''}`)]}
          rows={[{ key: 'men', cells: ['Hombres', ...g.months.map((m) => n(m.men))] }, { key: 'women', cells: ['Mujeres', ...g.months.map((m) => n(m.women))] }]} />
        <p className={`${sub} mt-3`}>* Hasta hoy.</p>
      </TitledCard>
    </div>
  )
}
