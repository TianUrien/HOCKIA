/**
 * Hoy: the first page of the new admin portal (founder approved 2026-12-24).
 * What needs the founder first, four cards against a goal or against our own
 * weeks before, and the plain numbers. One server call (admin_get_today).
 * The page it replaces stays reachable at ?vista=anterior until slice D.
 */
import { Suspense, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { lazyWithRetry } from '@/lib/lazyWithRetry'
import { getToday } from '../api/portalApi'
import {
  answersCard, attentionRows, growthCard, longDay, monthName, n, returnCard, signingsCard, verdict,
  type CardText, type TodayData,
} from '../lib/portal'
import { BlockBars, Card, Chip, InfoButton, Meter, StatusIcon, Unread, type Explanation } from '../components/portal/PortalParts'

const Legacy = lazyWithRetry(() => import('./AdminOverviewLegacy').then((m) => ({ default: m.AdminOverviewLegacy })))

export function AdminOverview() {
  const [params] = useSearchParams()
  const legacy = params.get('vista') === 'anterior'
  // The link to the old summary sits at the foot of Hoy: open it from its top.
  useEffect(() => { if (legacy) window.scrollTo(0, 0) }, [legacy])
  if (legacy) {
    return <Suspense fallback={null}><Legacy /></Suspense>
  }
  return <Today />
}

type State = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; data: TodayData }

function Today() {
  const [state, setState] = useState<State>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => { document.title = 'Hoy | Hockia Admin' }, [])
  useEffect(() => {
    let live = true
    setState({ status: 'loading' })
    getToday(attempt > 0).then(
      (data) => { if (live) setState({ status: 'ready', data }) },
      () => { if (live) setState({ status: 'failed' }) },
    )
    return () => { live = false }
  }, [attempt])

  return (
    <div className="text-[#17171C]" data-testid="admin-today">
      <h1 className="text-[28px] font-bold tracking-[-0.02em] sm:text-[32px]">Hoy</h1>
      <p className="mb-6 mt-1.5 text-[16.5px] text-[#5B5B66]">
        {state.status === 'ready' ? `${longDay(state.data.today)}. ` : ''}Lo pendiente es de ahora. Los demás datos llegan hasta ayer.
      </p>

      {state.status === 'loading' && <Card><p className="text-[15.5px] text-[#5B5B66]" role="status">Cargando los números de hoy.</p></Card>}

      {state.status === 'failed' && (
        <Card>
          <p className="text-[21px] font-bold tracking-[-0.015em]">No se pudo calcular</p>
          <p className="mt-1 text-[15.5px] text-[#5B5B66]">No se pudieron leer los números de hoy. Nada se perdió.</p>
          <button type="button" onClick={() => setAttempt((a) => a + 1)} className="mt-4 inline-flex h-11 items-center rounded-full bg-[#F1EAFD] px-5 text-[15.5px] font-semibold text-[#6C2BD9] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9]">Probar de nuevo</button>
        </Card>
      )}

      {state.status === 'ready' && <Ready data={state.data} />}
    </div>
  )
}

function Ready({ data }: { data: TodayData }) {
  return (
    <>
      <Attention data={data} />

      <div className="mb-3.5 mt-8 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <h2 className="text-xl font-bold tracking-[-0.01em]">Cómo estamos</h2>
        <div className="flex items-center gap-5 text-[15px] text-[#3F3F49]">
          <span className="flex items-center gap-[7px]"><StatusIcon tone="green" />Bien</span>
          <span className="flex items-center gap-[7px]"><StatusIcon tone="yellow" />Regular</span>
          <span className="flex items-center gap-[7px]"><StatusIcon tone="red" />Mal</span>
        </div>
      </div>
      <div className="grid gap-[18px] lg:grid-cols-2">
        {data.answers
          ? <GoalCard label="Respuestas en 14 días" text={answersCard(data.answers)} goal={data.answers.goal} explanation={EXPLAIN.answers(data)} />
          : <Unread label="Respuestas en 14 días" />}
        {data.signings
          ? <GoalCard label="Fichajes" text={signingsCard(data.signings)} goal={data.signings.goal} explanation={EXPLAIN.signings(data)} />
          : <Unread label="Fichajes" />}
        {data.return
          ? <GoalCard label="Vuelven después de un mes" text={returnCard(data.return)} goal={data.return.goal} explanation={EXPLAIN.back(data)} empty="Aún no se mide" />
          : <Unread label="Vuelven después de un mes" />}
        {data.growth ? <GrowthCard growth={data.growth} explanation={EXPLAIN.growth(data)} /> : <Unread label="Crecimiento" />}
      </div>

      <h2 className="mb-3.5 mt-8 text-xl font-bold tracking-[-0.01em]">Los números de siempre</h2>
      {data.numbers ? (
        <div className="grid grid-cols-1 gap-[18px] sm:grid-cols-2 xl:grid-cols-4">
          <Plain label="Miembros" value={data.numbers.members} detail={`${n(data.numbers.members_new_7d)} más que hace 7 días`} />
          <Plain label="Abrieron Hockia en 7 días" value={data.numbers.opened} before={data.numbers.opened_before} unit=" por semana" explanation={EXPLAIN.opened} />
          <Plain label="Oportunidades abiertas" value={data.numbers.open_opportunities} before={data.numbers.open_opportunities_before} />
          <Plain label="Postulaciones en 7 días" value={data.numbers.applications} before={data.numbers.applications_before} unit=" por semana" />
        </div>
      ) : <Unread label="Los números de siempre" />}

      <p className="mt-[18px] text-[15.5px] leading-[1.45] text-[#5B5B66]">
        Verde: llega a la meta o mejora. Amarillo: le falta hasta un cuarto. Rojo: le falta más. “Antes” es el promedio de las 4 semanas anteriores.
      </p>
      <p className="mt-3 text-[15.5px] text-[#5B5B66]">
        <Link to="/admin/overview?vista=anterior" className="font-semibold text-[#6C2BD9] underline-offset-2 hover:underline">Ver el resumen anterior</Link>
      </p>
    </>
  )
}

function Attention({ data }: { data: TodayData }) {
  if (!data.attention) return <Unread label="Necesita tu atención" />
  const rows = attentionRows(data.attention, data.read_at)
  return (
    <Card>
      <h2 className="mb-3.5 text-lg font-bold">Necesita tu atención</h2>
      {rows.length === 0 && <p className="text-[15.5px] text-[#5B5B66]">No hay nada pendiente.</p>}
      {rows.map((row, i) => (
        <div key={row.key} className={`flex flex-wrap items-center gap-x-4 gap-y-3 py-3.5 ${i === 0 ? 'pt-0' : 'border-t border-[#ECECF1]'} ${i === rows.length - 1 ? 'pb-0' : ''}`}>
          <StatusIcon tone={row.tone} size={26} />
          <div className="min-w-[12rem] flex-1">
            <p className="text-[17px] font-bold">{row.title}</p>
            <p className="mt-[3px] text-[15.5px] text-[#5B5B66]">{row.detail}</p>
          </div>
          {/* One solid action per card: the first row. */}
          <Link to={row.to} className={`inline-flex h-11 flex-none items-center rounded-full px-5 text-[15.5px] font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9] focus-visible:ring-offset-2 ${i === 0 ? 'bg-[#6C2BD9] text-white' : 'bg-[#F1EAFD] text-[#6C2BD9]'}`}>{row.action}</Link>
        </div>
      ))}
    </Card>
  )
}

function CardHead({ label, children, explanation }: { label: string; children: React.ReactNode; explanation?: Explanation }) {
  return (
    <div className="flex min-h-[30px] items-center gap-3">
      <span className="text-[15.5px] font-semibold text-[#5B5B66]">{label}</span>
      <span className="flex-1" />
      {children}
      {explanation && <InfoButton explanation={explanation} />}
    </div>
  )
}

function Note({ note }: { note: CardText['note'] }) {
  if (!note) return null
  return <p className="mt-3.5 border-t border-[#ECECF1] pt-3.5 text-[15.5px] leading-[1.45] text-[#5B5B66]"><b className="text-[#17171C]">{note.label}:</b> {note.text}</p>
}

function GoalCard({ label, text, goal, explanation, empty }: { label: string; text: CardText; goal: number; explanation: Explanation; empty?: string }) {
  return (
    <Card>
      <CardHead label={label} explanation={explanation}><Chip tone={text.verdict} against="goal" empty={empty} /></CardHead>
      <p className="my-2 text-[21px] font-bold leading-[1.28] tracking-[-0.015em]">{text.title}</p>
      {text.value != null && <Meter value={text.value} goal={goal} />}
      {text.detail && <p className="text-[15.5px] leading-[1.45] text-[#5B5B66]">{text.detail}</p>}
      <Note note={text.note} />
    </Card>
  )
}

function GrowthCard({ growth, explanation }: { growth: NonNullable<TodayData['growth']>; explanation: Explanation }) {
  const text = growthCard(growth)
  return (
    <Card>
      <CardHead label="Crecimiento" explanation={explanation}><Chip tone={text.verdict} against="before" /></CardHead>
      <p className="my-2 text-[21px] font-bold leading-[1.28] tracking-[-0.015em]">{text.title}</p>
      <BlockBars blocks={growth.blocks} />
      {text.detail && <p className="mt-2 text-[15.5px] leading-[1.45] text-[#5B5B66]">{text.detail}</p>}
      <Note note={text.note} />
    </Card>
  )
}

function Plain({ label, value, detail, before, unit = '', explanation }: { label: string; value: number; detail?: string; before?: number | null; unit?: string; explanation?: Explanation }) {
  const compared = before !== undefined
  return (
    <Card>
      {/* Four in a row: room for two lines, so the numbers line up when one label wraps. */}
      <div className="flex items-start xl:min-h-[2.9rem] justify-between gap-2 text-[15px] font-semibold leading-snug text-[#5B5B66]">
        <span>{label}</span>
        {explanation && <InfoButton explanation={explanation} />}
      </div>
      <p className="mb-1.5 mt-1 text-[42px] font-extrabold leading-[1.05] tracking-[-0.03em]">{n(value)}</p>
      <p className="mb-3 text-[15.5px] text-[#5B5B66]">{compared ? (before == null ? 'Sin semanas anteriores para comparar' : `Antes: ${n(before)}${unit}`) : detail}</p>
      {compared && <Chip tone={verdict(value, before)} against="before" />}
    </Card>
  )
}

/** The colour rule said with the goal's own numbers. */
function colourRule(goal: number, counted = false): string {
  if (!counted) return `Verde: llega a ${n(goal)}. Amarillo: le falta hasta un cuarto, desde ${n(goal * 0.75)}. Rojo: menos de ${n(goal * 0.75)}.`
  // Things that are counted one by one: whole numbers only.
  const from = Math.ceil(goal * 0.75)
  const yellow = from >= goal - 1 ? n(from) : from === goal - 2 ? `${n(from)} o ${n(goal - 1)}` : `de ${n(from)} a ${n(goal - 1)}`
  return `Verde: llega a ${n(goal)}. Amarillo: ${yellow}. Rojo: menos de ${n(from)}.`
}

// The explanations. The three goals use the panels approved for Objetivos,
// with today's numbers read from the same answer as the card.
const EXPLAIN = {
  answers: (d: TodayData): Explanation => ({
    title: 'Postulaciones que los clubes responden en 14 días',
    parts: [
      ['Qué mide', 'Cuántas postulaciones reciben una decisión o un mensaje del club en 14 días.'],
      ['Por qué importa', 'Sin respuesta no hay fichaje. Un jugador al que nadie contesta puede dejar de postularse.'],
      ['Qué valida', 'Que los clubes participan, y no solo publican.'],
      ['Qué no demuestra', 'Que la respuesta sea positiva. Un “esta vez no” también cuenta. Además, pocos clubes mueven mucho este número.'],
      ['Por qué 60', 'Para que recibir respuesta sea lo normal.'],
      ['Cuándo cambia de color', colourRule(60)],
      ['Cómo se calcula', `Postulaciones enviadas hace 14 a 44 días.${d.answers ? ` Hoy: ${n(d.answers.answered)} respondidas de ${n(d.answers.sent)}.` : ''} Los cierres automáticos no cuentan.`],
    ],
  }),
  signings: (d: TodayData): Explanation => ({
    title: 'Jugadores que ficharon por un club',
    parts: [
      ['Qué mide', 'Fichajes que un club marcó en Hockia y que el jugador confirmó.'],
      ['Por qué importa', 'Es el motivo por el que existe Hockia. Todo lo demás es un paso previo a que un jugador encuentre club.'],
      ['Qué valida', 'Que Hockia logra fichajes reales, y no solo visitas o mensajes.'],
      ['Qué no demuestra', 'Que sea fácil de repetir a gran escala. Y si alguien ficha y no lo confirma, no se cuenta.'],
      ['Por qué 10', 'Uno puede ser casualidad. Diez, en 3 países o más, muestran que funciona en lugares distintos.'],
      ['Cuándo cambia de color', colourRule(10, true)],
      ['Cómo se calcula', `Total de fichajes confirmados por las dos partes desde el inicio.${d.signings ? ` Hoy: ${n(d.signings.confirmed)}.` : ''}`],
    ],
  }),
  back: (d: TodayData): Explanation => ({
    title: 'Personas nuevas que vuelven en su cuarta semana',
    parts: [
      ['Qué mide', 'Cuántas personas nuevas abren Hockia entre 21 y 27 días después de registrarse.'],
      ['Por qué importa', 'Registrarse una vez es curiosidad. Volver casi un mes después indica que les sirve.'],
      ['Qué valida', 'Que Hockia mantiene el interés. Si la gente no vuelve, sumar usuarios no alcanza.'],
      ['Qué no demuestra', 'Por qué vuelven, ni si seguirán dentro de seis meses.'],
      ['Por qué 40', 'La meta es sostener 40 aunque entre mucha más gente.'],
      ['Cuándo cambia de color', colourRule(40)],
      ['Cómo se calcula', `Por mes de registro.${d.return?.month && d.return.measurable != null && d.return.returned != null ? ` Hoy: ${n(d.return.returned)} de ${n(d.return.measurable)} personas de ${monthName(d.return.month)}${d.return.month_complete ? '' : ', un mes que todavía no está completo'}.` : ''}`],
    ],
  }),
  growth: (d: TodayData): Explanation => ({
    title: 'Crecimiento',
    parts: [
      ['Qué mide', 'Personas y clubes que terminaron su registro en los últimos 7 días.'],
      ['Cómo se calcula', 'No cuenta cuentas de prueba, bloqueadas ni de menores de 18.'],
      // The note about December stops once December has left the 4 weeks before.
      ['Cuándo cambia de color', `Se compara con el promedio de las 4 semanas anteriores.${d.today < '2027-02-05' ? ' Diciembre fue excepcional: en enero puede ponerse en rojo aunque entre mucha gente.' : ''}`],
    ],
  }),
  opened: {
    title: 'Abrieron Hockia',
    parts: [
      ['Qué mide', 'Miembros que entraron al menos una vez en 7 días.'],
      ['Cómo se calcula', 'Cada persona cuenta una sola vez.'],
      ['Cuándo cambia de color', 'Se compara con las 4 semanas anteriores.'],
    ],
  } satisfies Explanation,
}
