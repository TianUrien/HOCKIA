/**
 * Oportunidades > Resumen (new admin portal, slice C; founder approved
 * 2026-12-24): from interest to a signing, and who has people waiting. What
 * Hoy already says is read from Hoy's answer, so the pages agree.
 */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { getGoals, getOpportunitiesSummary, getToday } from '../api/portalApi'
import { signingsGoal, type GoalsData } from '../lib/goals'
import { n, type TodayData } from '../lib/portal'
import {
  OPPORTUNITY_EXPLAIN as WHY, daysText, lastVisit, openLine, pathCard, pushCard, supplyCard, waitedDays, waitingCard, waitingTone,
  type OpportunitiesData,
} from '../lib/opportunitiesPage'
import { OpportunityTabs } from '../components/portal/OpportunityTabs'
import { Chip, DataTable, Judged, PageState, RowBars, TitledCard, Todo, Unread, pillLink } from '../components/portal/PortalParts'
import { usePortalRead } from '../hooks/usePortalRead'

const sub = 'mt-1 text-[16px] leading-[1.45] text-[#5B5B66]'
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
      <Path p={d.path} signings={today?.signings ?? null} countries={goals?.path?.countries ?? null} />
      <div className="grid grid-cols-1 items-start gap-[18px] lg:grid-cols-2">
        <Waiting d={d} top={today?.answers?.top_publishers} />
        <div className="grid min-w-0 grid-cols-1 gap-[18px]">
          <Supply s={d.supply} />
          <Push p={d.push} />
        </div>
      </div>
    </div>
  )
}

function Path({ p, signings, countries }: { p: OpportunitiesData['path']; signings: TodayData['signings']; countries: number | null }) {
  if (!p) return <Unread label="El camino de una persona" />
  const card = pathCard(p)
  const goal = signings ? signingsGoal(signings, countries) : null
  return (
    <TitledCard label="El camino de una persona" title={card.title} explanation={WHY.path} chip={goal && <Chip tone={goal.verdict} against="goal" />}>
      {card.detail && <p className={sub}>{card.detail}</p>}
      <div className="mt-2">
        <RowBars rows={card.rows} of={p.viewed} />
        <dl>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-[9px] text-[16px] sm:flex-nowrap">
            <dt className="w-full flex-none leading-snug sm:w-[40%]">Ficharon y lo confirmaron</dt>
            {goal && signings ? (
              <dd className="flex flex-1 items-center justify-between gap-3">
                <Judged value={`Meta: ${n(signings.goal)} antes del 31 de marzo`} tone={goal.verdict} />
                <span className="font-bold">{n(signings.confirmed)}</span>
              </dd>
            ) : <dd className="flex-1 text-[#5B5B66]">No se pudo calcular</dd>}
          </div>
        </dl>
      </div>
      {card.unknown && <p className={line}><b>Qué falta saber:</b> {card.unknown}</p>}
    </TitledCard>
  )
}

function Waiting({ d, top }: { d: OpportunitiesData; top: NonNullable<TodayData['answers']>['top_publishers'] | undefined }) {
  const [all, setAll] = useState(false)
  if (!d.waiting) return <Unread label="Quién tiene gente esperando" />
  const card = waitingCard(d.waiting, top, d.read_at)
  const rows = all ? d.waiting.rows : card.first
  return (
    <TitledCard label="Quién tiene gente esperando" title={card.title} explanation={WHY.waiting}>
      {rows.length > 0 && (
        <>
          <DataTable caption="Clubes y entrenadores con postulaciones en espera" head={['Nombre', 'Esperan', 'La más antigua', 'Última visita']} minWidth={440} rows={rows.map((row) => ({
            key: row.id,
            cells: [
              <Link key="name" to={`/admin/directory?profile=${row.id}`} className="-my-1.5 inline-flex min-h-11 items-center break-words font-semibold text-[#17171C] underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9]">{row.name}</Link>,
              n(row.waiting),
              <Judged key="oldest" value={daysText(waitedDays(row, d.read_at))} tone={waitingTone(row, d.read_at)} />,
              <span key="visit" className="font-normal">{lastVisit(row.last_visit, d.today)}</span>,
            ],
          }))} />
          <p className="mt-3 text-[15px] leading-[1.45] text-[#5B5B66]">Rojo: vence en 3 días o menos. Amarillo: espera hace 4 días o más.</p>
        </>
      )}
      <Todo text={card.todo} />
      {card.rest > 0 && <button type="button" onClick={() => setAll(!all)} aria-expanded={all} className={pillLink}>{all ? 'Ver menos' : `Ver los ${n(d.waiting.rows.length)}`}</button>}
    </TitledCard>
  )
}

function Supply({ s }: { s: OpportunitiesData['supply'] }) {
  if (!s) return <Unread label="Qué falta en Hockia" />
  const card = supplyCard(s)
  return (
    <TitledCard label="Qué falta en Hockia" title={card.title} explanation={WHY.supply}>
      {card.average != null && <><p className={sub}>Postulaciones por cada oportunidad abierta. El promedio es {n(card.average)}.</p><RowBars rows={card.rows} /></>}
      <Todo text={card.todo} />
    </TitledCard>
  )
}

function Push({ p }: { p: OpportunitiesData['push'] }) {
  if (!p) return <Unread label="Notificaciones y respuestas" />
  const card = pushCard(p)
  return (
    <TitledCard label="Notificaciones y respuestas" title={card.title} explanation={WHY.push}>
      <p className={sub}>Postulaciones respondidas en 14 días. La meta es {p.goal}%.</p>
      <RowBars rows={card.rows.map((row) => ({ label: row.label, n: row.rate ?? 0, text: row.text, tone: row.tone ?? 'muted' }))} />
      {card.caution && <p className={line}><b>Cuidado:</b> {card.caution}</p>}
    </TitledCard>
  )
}
