/**
 * Oportunidades > Resumen (new admin portal, slice C; founder approved
 * 2026-12-24): from interest to a signing, and who has people waiting. What
 * Hoy already says is read from Hoy's answer, so the pages agree.
 */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { getGoals, getOpportunitiesSummary, getToday } from '../api/portalApi'
import { answersGoal, signingsGoal, type GoalsData } from '../lib/goals'
import { MIN_CASES, n, percent, type TodayData } from '../lib/portal'
import {
  OPPORTUNITY_EXPLAIN as WHY, answersSection, daysText, lastVisit, openLine, pathCard, supplyCard, waitedDays, waitingCard, waitingTone,
  type OpportunitiesData,
} from '../lib/opportunitiesPage'
import { OpportunityTabs } from '../components/portal/OpportunityTabs'
import { Chip, ColourLegend, CompareTable, DataTable, Judged, Meter, PageState, Share, TitledCard, Todo, Unread, pillLink } from '../components/portal/PortalParts'
import { usePortalRead } from '../hooks/usePortalRead'

const sub = 'mt-1 text-[16px] leading-[1.45] text-[#5B5B66]'
const small = 'mt-3 text-[15px] leading-[1.45] text-[#5B5B66]'
const line = 'mt-4 border-t border-[#ECECF1] pt-4 text-[16px] leading-[1.45]'

interface Read { d: OpportunitiesData; today: TodayData | null; goals: GoalsData | null }

/** The page's own numbers are needed; Hoy's and Objetivos' only complete two cards. */
async function read(): Promise<Read> {
  const quiet = <T,>(value: Promise<T>) => value.catch(() => null)
  const [d, today, goals] = await Promise.all([getOpportunitiesSummary(), quiet(getToday()), quiet(getGoals())])
  return { d, today, goals }
}

export function AdminOpportunitiesSummary() {
  const { data, failed, retry } = usePortalRead(read, 'Oportunidades')
  return (
    <div className="text-[#17171C]" data-testid="admin-opportunities-summary">
      <h1 className="text-[28px] font-bold tracking-[-0.02em] sm:text-[32px]">Oportunidades</h1>
      <p className="mb-5 mt-1.5 text-[16.5px] text-[#5B5B66]">{openLine(data?.d.open ?? null)}</p>
      <OpportunityTabs here="summary" />
      {data ? <Ready {...data} /> : <PageState failed={failed} retry={retry} />}
    </div>
  )
}

function Ready({ d, today, goals }: Read) {
  return (
    <div className="grid grid-cols-1 gap-[18px]">
      <div className="-mb-[18px]"><ColourLegend /></div>
      <Path p={d.path} before={d.path_before} signings={today?.signings ?? null} countries={goals?.path?.countries ?? null} />
      <div className="grid grid-cols-1 items-start gap-[18px] xl:grid-cols-2">
        <Waiting d={d} top={today?.answers?.top_publishers} />
        <div className="grid min-w-0 grid-cols-1 gap-[18px]">
          <Answers a={today?.answers ?? null} d={d} />
          <Supply s={d.supply} />
        </div>
      </div>
    </div>
  )
}

function Path({ p, before, signings, countries }: { p: OpportunitiesData['path']; before: OpportunitiesData['path_before']; signings: TodayData['signings']; countries: number | null }) {
  if (!p) return <Unread label="El camino de una persona" />
  const card = pathCard(p, before)
  const goal = signings ? signingsGoal(signings, countries) : null
  return (
    <TitledCard label="El camino de una persona" title={card.title} explanation={WHY.path} chip={goal && <Chip tone={goal.verdict} against="goal" />}>
      <p className={sub}>Jugadores y entrenadores en 30 días. Cada porcentaje es sobre el paso anterior.</p>
      <CompareTable caption="Hasta dónde llegaron" head={['Paso', 'Personas', 'Avanzan', 'El mes anterior']} rows={card.rows} last={goal && signings
        ? { label: 'Ficharon y lo confirmaron', bar: <Judged value={`Meta: ${n(signings.goal)} antes del 31 de marzo`} tone={goal.verdict} />, n: signings.confirmed }
        : { label: 'Ficharon y lo confirmaron', bar: <span className="text-[#5B5B66]">No se pudo calcular</span> }} />
      <p className={small}>Tuvieron respuesta: al menos una, de cualquier club. La meta cuenta postulaciones y está en “Respuestas en 14 días”. Los pasos del club no llevan color porque los que se postularon hace pocos días todavía esperan.</p>
      {card.unknown && <p className={line}><b>Qué falta saber:</b> {card.unknown}</p>}
    </TitledCard>
  )
}

function Waiting({ d, top }: { d: OpportunitiesData; top: NonNullable<TodayData['answers']>['top_publishers'] | undefined }) {
  const [all, setAll] = useState(false)
  if (!d.waiting) return <Unread label="Quién tiene gente esperando" />
  const card = waitingCard(d.waiting, top, d.read_at)
  const rows = all ? d.waiting.rows : card.first
  const total = d.waiting.total
  return (
    <TitledCard label="Quién tiene gente esperando" title={card.title} explanation={WHY.waiting}>
      {card.detail && <p className={sub}>{card.detail}</p>}
      {rows.length > 0 && (
        <>
          <DataTable caption="Clubes y entrenadores con postulaciones en espera" head={['Nombre', 'Esperan', 'La más antigua', 'Última visita']} wideOnly={[3]} rows={rows.map((row) => ({
            key: row.id,
            cells: [
              <div key="name"><Link to={`/admin/directory?profile=${row.id}`} className="inline-flex min-h-11 items-center break-words leading-snug sm:-my-1.5 font-semibold text-[#17171C] underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9]">{row.name}</Link><span className="block pb-1 text-[14.5px] text-[#5B5B66] sm:hidden">{row.last_visit ? `Última visita: ${lastVisit(row.last_visit, d.today).toLowerCase()}` : 'Sin visitas'}</span></div>,
              <Share key="waiting" part={row.waiting} whole={total} stacked />,
              <Judged key="oldest" value={daysText(waitedDays(row, d.read_at))} tone={waitingTone(row, d.read_at)} />,
              <span key="visit" className="font-normal">{lastVisit(row.last_visit, d.today)}</span>,
            ],
          }))} />
          <p className={small}>Rojo: vence en 3 días o menos. Amarillo: espera hace 4 días o más.</p>
        </>
      )}
      <Todo text={card.todo} />
      {card.rest > 0 && <button type="button" onClick={() => setAll(!all)} aria-expanded={all} className={pillLink}>{all ? 'Ver menos' : `Ver los ${n(d.waiting.rows.length)}`}</button>}
    </TitledCard>
  )
}

function Answers({ a, d }: { a: TodayData['answers']; d: OpportunitiesData }) {
  if (!a) return <Unread label="Respuestas en 14 días" />
  const card = answersSection(a, d.answers_before, d.push)
  const goal = answersGoal(a)
  return (
    <TitledCard label="Respuestas en 14 días" title={card.title} explanation={WHY.answers} chip={<Chip tone={goal.verdict} against="goal" />}>
      {goal.value != null && <Meter value={goal.value} goal={goal.goal} unit="%" whole />}
      {card.detail && <p className={sub}>{card.detail}</p>}
      {card.rows.length > 0
        ? <DataTable caption="Respondidas, con y sin notificaciones" head={['', 'Respondidas']} rows={card.rows.map((row) => ({ key: row.label, cells: [row.label, row.text] }))} />
        : <p className={small}>No se pudo calcular con y sin notificaciones.</p>}
      {card.caution && <p className={line}><b>Cuidado:</b> {card.caution}</p>}
    </TitledCard>
  )
}

function Supply({ s }: { s: OpportunitiesData['supply'] }) {
  if (!s) return <Unread label="Qué falta en Hockia" />
  const card = supplyCard(s)
  // Under 30 in the whole, the plain counts.
  const share = (part: number, whole: number) => (whole < MIN_CASES ? n(part) : percent(part, whole))
  return (
    <TitledCard label="Qué falta en Hockia" title={card.title} explanation={WHY.supply} chip={card.chip && <Chip tone="red" against="goal" say={card.chip} />}>
      {card.average != null && (
        <>
          <DataTable caption="Oportunidades y postulaciones de cada grupo" head={['', 'Abiertas', 'Postulaciones', 'Por cada una']} rows={card.rows.map((row) => ({
            key: row.label,
            cells: [row.label, share(row.roles, s.roles), share(row.applications, s.applications), <Judged key="each" value={n(row.each)} tone={row.tone} />],
          }))} />
          <p className={small}>El promedio de Hockia: {n(card.average)} {card.average === 1 ? 'postulación' : 'postulaciones'} por cada oportunidad abierta.</p>
        </>
      )}
      <Todo text={card.todo} />
    </TitledCard>
  )
}
