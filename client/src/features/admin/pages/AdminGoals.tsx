/**
 * Objetivos: the goals for 31 March (new admin portal, slice B; founder
 * approved 2026-12-24). Three headlines come from Hoy's answer, so the two
 * pages always agree; the charts and the publishing goal have their own call.
 * If one of the two fails, the cards that need it say so and the rest works.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { getGoals, getToday } from '../api/portalApi'
import { n, type TodayData } from '../lib/portal'
import {
  GOAL_COUNTRIES, answersGoal, answersNote, goalsSummary, publishersBars, publishersGoal, publishersNote, rateBars,
  returnGoal, returnNote, signingsGoal, signingsNote, type Goal, type GoalsData,
} from '../lib/goals'
import { BRAND_PILOT, GOAL_EXPLAIN, PLAYER_PLAN, publishAgainExplanation } from '../lib/goalExplanations'
import { Card, Chip, InfoButton, Meter, MonthBars, RowBars, StatusIcon, Unread, type Explanation } from '../components/portal/PortalParts'

type State = { today: TodayData | null; goals: GoalsData | null } | null

export function AdminGoals() {
  const [state, setState] = useState<State>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => { document.title = 'Objetivos | Hockia Admin' }, [])
  useEffect(() => {
    let live = true
    setState(null)
    const quiet = <T,>(read: Promise<T>) => read.catch(() => null)
    void Promise.all([quiet(getToday(attempt > 0)), quiet(getGoals())]).then(([today, goals]) => { if (live) setState({ today, goals }) })
    return () => { live = false }
  }, [attempt])

  const failed = state != null && !state.today && !state.goals
  return (
    <div className="text-[#17171C]" data-testid="admin-goals">
      <h1 className="text-[28px] font-bold tracking-[-0.02em] sm:text-[32px]">Objetivos</h1>
      {!state && <><p className="mb-6 mt-1.5 text-[16.5px] text-[#5B5B66]">Antes del 31 de marzo.</p><Card><p className="text-[15.5px] text-[#5B5B66]" role="status">Cargando los objetivos.</p></Card></>}
      {failed && (
        <Card className="mt-6">
          <p className="text-[21px] font-bold tracking-[-0.015em]">No se pudo calcular</p>
          <p className="mt-1 text-[15.5px] text-[#5B5B66]">No se pudieron leer los objetivos. Nada se perdió.</p>
          <button type="button" onClick={() => setAttempt((a) => a + 1)} className="mt-4 inline-flex h-11 items-center rounded-full bg-[#F1EAFD] px-5 text-[15.5px] font-semibold text-[#6C2BD9] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9]">Probar de nuevo</button>
        </Card>
      )}
      {state && !failed && <Ready today={state.today} goals={state.goals} />}
    </div>
  )
}

function Ready({ today, goals }: { today: TodayData | null; goals: GoalsData | null }) {
  const signings = today?.signings ? signingsGoal(today.signings, goals?.path?.countries ?? null) : null
  const answers = today?.answers ? answersGoal(today.answers) : null
  const back = today?.return ? returnGoal(today.return) : null
  const publishers = goals?.publishers ? publishersGoal(goals.publishers) : null
  const answerBars = answers && goals?.answers ? rateBars(goals.answers, answers.goal) : null
  const returnBars = back && goals?.return ? rateBars(goals.return, back.goal) : null
  // The explanations read live numbers from Hoy's answer; without it they keep their fixed text.
  const live = today ?? EMPTY

  return (
    <>
      <div className="mb-6 mt-1.5 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <p className="text-[16.5px] text-[#5B5B66]">{goalsSummary([signings, answers, back, publishers].map((g) => g?.verdict ?? null), 2)}</p>
        <div className="flex items-center gap-5 text-[15px] text-[#3F3F49]">
          <span className="flex items-center gap-[7px]"><StatusIcon tone="green" />Bien</span>
          <span className="flex items-center gap-[7px]"><StatusIcon tone="yellow" />Regular</span>
          <span className="flex items-center gap-[7px]"><StatusIcon tone="red" />Mal</span>
        </div>
      </div>

      <div className="grid gap-[18px] lg:grid-cols-2">
        {signings ? (
          <GoalCard label="Jugadores que ficharon por un club" goal={signings} goalNote={`, en ${GOAL_COUNTRIES} países`} explanation={GOAL_EXPLAIN.signings(live)} chart="El camino hasta un fichaje" note={signingsNote(today?.signings?.accepted_unconfirmed ?? 0)}>
            {goals?.path && (
              <RowBars of={goals.path.applications} rows={[
                { label: 'Postulaciones', n: goals.path.applications },
                { label: 'Preseleccionados hoy', n: goals.path.shortlisted },
                { label: 'Ofertas aceptadas', n: goals.path.offers_accepted },
                { label: 'Fichajes confirmados', n: signings.value ?? 0 },
              ]} />
            )}
          </GoalCard>
        ) : <Unread label="Jugadores que ficharon por un club" />}

        {answers ? (
          <GoalCard label="Postulaciones respondidas en 14 días" goal={answers} explanation={GOAL_EXPLAIN.answers(live)} chart="Porcentaje de respondidas, por mes" note={answerBars && answersNote(answerBars)}>
            {answerBars && (answerBars.length > 0 ? <MonthBars bars={answerBars} goal={answers.goal} unit="%" /> : <FewCases />)}
          </GoalCard>
        ) : <Unread label="Postulaciones respondidas en 14 días" />}

        {back ? (
          <GoalCard label="Personas nuevas que vuelven en su cuarta semana" goal={back} explanation={GOAL_EXPLAIN.back(live)} chart="Porcentaje que volvió, por mes de registro" note={returnBars && returnNote(returnBars, today?.return ?? null)}>
            {returnBars && (returnBars.length > 0 ? <MonthBars bars={returnBars} goal={back.goal} unit="%" /> : <FewCases />)}
          </GoalCard>
        ) : <Unread label="Personas nuevas que vuelven en su cuarta semana" />}

        {publishers && goals?.publishers ? (
          <GoalCard label="Clubes y entrenadores que vuelven a publicar" goal={publishers} explanation={publishAgainExplanation(goals.publishers)} chart="Cuántos publicaron cada mes" note={publishersNote(goals.publishers)}>
            <MonthBars bars={publishersBars(goals.publishers, goals.today)} />
          </GoalCard>
        ) : <Unread label="Clubes y entrenadores que vuelven a publicar" />}

        <NotStarted label="Jugadores con plan pago" goal={10} explanation={PLAYER_PLAN} steps={['Precio y contenido del plan', 'Revisión legal', 'Tu aprobación del plan']} />
        <NotStarted label="Marcas que pagan una prueba" goal={2} explanation={BRAND_PILOT} steps={['Una oferta para marcas', 'Revisión legal', 'Tu aprobación']} />
      </div>
    </>
  )
}

const EMPTY: TodayData = { read_at: '', today: '', attention: null, answers: null, signings: null, return: null, growth: null, numbers: null }

function Head({ label, chip, explanation }: { label: string; chip: ReactNode; explanation: Explanation }) {
  return (
    <div className="flex min-h-[44px] items-center gap-3">
      <h2 className="flex-1 text-[15.5px] font-semibold leading-snug text-[#5B5B66]">{label}</h2>
      {chip}
      <InfoButton explanation={explanation} />
    </div>
  )
}

function FewCases() {
  return <p className="mt-2 text-[15.5px] text-[#5B5B66]">Todavía son muy pocos casos para medir por mes.</p>
}

/** `children`: the chart. Missing when only its own read failed: the headline still shows. */
function GoalCard({ label, goal, goalNote, explanation, chart, note, children }: { label: string; goal: Goal; goalNote?: string; explanation: Explanation; chart: string; note: string | null; children: ReactNode }) {
  const sign = goal.percent ? '%' : ''
  const now = `Hoy: ${goal.value == null ? goal.unit : `${n(goal.value)}${sign}`}. Meta: ${n(goal.goal)}${sign}`
  return (
    <Card>
      <Head label={label} chip={<Chip tone={goal.verdict} against="goal" short />} explanation={{ ...explanation, now }} />
      <div className="mt-1 flex flex-wrap items-baseline gap-x-3">
        {goal.value != null && <span className="text-[46px] font-extrabold leading-[1.1] tracking-[-0.03em]">{n(goal.value)}{sign}</span>}
        <span className={goal.value == null ? 'text-[21px] font-bold leading-[2.4]' : 'text-[16px] text-[#5B5B66]'}>{goal.unit}</span>
        <span className="flex-1" />
        {goal.left && <span className="text-[16px] font-bold">{goal.left}</span>}
      </div>
      {goal.value != null && <Meter value={goal.value} goal={goal.goal} bare unit={sign} goalNote={goalNote} />}
      <div className="border-t border-[#ECECF1] pt-4">
        <h3 className="text-[16.5px] font-bold">{chart}</h3>
        {children || <p className="mt-2 text-[15.5px] text-[#5B5B66]">No se pudo calcular. Vuelve a intentar en unos minutos.</p>}
        {children && note && <p className="mt-3 text-[15.5px] leading-[1.45] text-[#5B5B66]">{note}</p>}
      </div>
    </Card>
  )
}

function NotStarted({ label, goal, explanation, steps }: { label: string; goal: number; explanation: Explanation; steps: string[] }) {
  return (
    <Card>
      <Head label={label} chip={<Chip tone={null} against="goal" empty="No empezó" />} explanation={explanation} />
      <p className="mt-1 text-[21px] font-bold tracking-[-0.015em]">Todavía no se vende. Meta: {n(goal)}</p>
      <ul className="mt-2" aria-label="Qué falta antes">
        {steps.map((step) => (
          <li key={step} className="flex items-center gap-3 py-2 text-[16px]"><span className="h-5 w-5 flex-none rounded-full border-2 border-[#B8B8C1]" aria-hidden="true" />{step}</li>
        ))}
      </ul>
    </Card>
  )
}
