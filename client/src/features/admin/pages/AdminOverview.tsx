/**
 * Hoy: the first page of the new admin portal (founder approved 2026-12-24).
 * What needs the founder first, four cards against a goal or against our own
 * weeks before, and the plain numbers. One server call (admin_get_today).
 */
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getCampaignAlert } from '../api/campaignsApi'
import { getCosts } from '../api/costsApi'
import { getToday } from '../api/portalApi'
import { campaignAttention } from '../lib/campaigns'
import { costAttention } from '../lib/costs'
import {
  MIN_CASES, answersCard, attentionRows, changeWords, growthCard, longDay, n, noColour, percent, returnCard, signingsCard, versusBefore,
  type AttentionRow, type CardText, type TodayData,
} from '../lib/portal'
import { GoToSpot } from '../components/portal/GoToSpot'
import { GOAL_EXPLAIN } from '../lib/goalExplanations'
import { BlockBars, Card, Chip, ColourLegend, InfoButton, Meter, StatusIcon, Unread, type Explanation } from '../components/portal/PortalParts'

type State = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; data: TodayData }

export function AdminOverview() {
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
      <GoToSpot read={state.status} />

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

      <h2 className="mb-3.5 mt-8 text-xl font-bold tracking-[-0.01em]">Cómo estamos</h2>
      <ColourLegend />
      <div className="grid gap-[18px] lg:grid-cols-2">
        {data.answers
          ? <GoalCard label="Respuestas en 14 días" text={answersCard(data.answers)} goal={data.answers.goal} percent explanation={EXPLAIN.answers(data)} />
          : <Unread label="Respuestas en 14 días" />}
        {data.signings
          ? <GoalCard label="Fichajes" text={signingsCard(data.signings)} goal={data.signings.goal} explanation={EXPLAIN.signings(data)} />
          : <Unread label="Fichajes" />}
        {data.return
          ? <GoalCard label="Vuelven después de un mes" text={returnCard(data.return)} goal={data.return.goal} percent explanation={EXPLAIN.back(data)} empty="Aún no se mide" />
          : <Unread label="Vuelven después de un mes" />}
        {data.growth ? <GrowthCard growth={data.growth} explanation={EXPLAIN.growth(data)} /> : <Unread label="Crecimiento" />}
      </div>

      <h2 className="mb-3.5 mt-8 text-xl font-bold tracking-[-0.01em]">Los números de siempre</h2>
      {data.numbers ? (
        <div className="grid grid-cols-1 gap-[18px] sm:grid-cols-2 xl:grid-cols-4">
          <Plain spot="miembros" label="Miembros" value={data.numbers.members} detail={`${n(data.numbers.members_new_7d)} más que hace 7 días${data.numbers.members - data.numbers.members_new_7d >= MIN_CASES ? ` (${percent(data.numbers.members_new_7d, data.numbers.members - data.numbers.members_new_7d)})` : ''}`} />
          <Plain spot="entraron" label="Abrieron Hockia en 7 días" value={data.numbers.opened} before={data.numbers.opened_before} unit=" por semana" explanation={EXPLAIN.opened} />
          <Plain label="Oportunidades abiertas" value={data.numbers.open_opportunities} before={data.numbers.open_opportunities_before} />
          <Plain label="Postulaciones en 7 días" value={data.numbers.applications} before={data.numbers.applications_before} unit=" por semana" />
        </div>
      ) : <Unread label="Los números de siempre" />}

      <p className="mt-[18px] text-[15.5px] leading-[1.45] text-[#5B5B66]">
        “Antes” es el promedio de las 4 semanas anteriores.
      </p>
      <p className="mt-3 text-[15.5px] text-[#5B5B66]">
        <Link to="/admin/settings?seccion=hoy" className="font-semibold text-[#6C2BD9] underline-offset-2 hover:underline">Ver las páginas de antes</Link>
      </p>
    </>
  )
}

function Attention({ data }: { data: TodayData }) {
  // Gastos and the brand campaigns add their own rows. Each its own call: a failure must not hide the rest.
  const [costs, setCosts] = useState<AttentionRow[] | 'failed' | null>(null)
  const [campaigns, setCampaigns] = useState<AttentionRow[] | 'failed' | null>(null)
  useEffect(() => {
    let live = true
    getCosts().then((d) => { if (live) setCosts(costAttention(d)) }, () => { if (live) setCosts('failed') })
    getCampaignAlert().then((a) => { if (live) setCampaigns(campaignAttention(a)) }, () => { if (live) setCampaigns('failed') })
    return () => { live = false }
  }, [data])
  if (!data.attention) return <Unread label="Necesita tu atención" spot="atencion" />
  const all = [...attentionRows(data.attention, data.read_at), ...(Array.isArray(campaigns) ? campaigns : []), ...(Array.isArray(costs) ? costs : [])]
  const rows = [...all.filter((r) => r.tone === 'red'), ...all.filter((r) => r.tone !== 'red')]
  return (
    <Card spot="atencion">
      <h2 className="mb-3.5 text-lg font-bold">Necesita tu atención</h2>
      {rows.length === 0 && Array.isArray(costs) && Array.isArray(campaigns) && <p className="text-[15.5px] text-[#5B5B66]">No hay nada pendiente.</p>}
      {campaigns === 'failed' && <p className="mb-3 text-[15.5px] text-[#5B5B66]">No pudimos leer las campañas de marcas.</p>}
      {costs === 'failed' && <p className="mb-3 text-[15.5px] text-[#5B5B66]">No pudimos leer los gastos.</p>}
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

function GoalCard({ label, text, goal, percent = false, explanation, empty }: { label: string; text: CardText; goal: number; percent?: boolean; explanation: Explanation; empty?: string }) {
  return (
    <Card>
      <CardHead label={label} explanation={explanation}><Chip tone={text.verdict} against="goal" empty={empty} /></CardHead>
      <p className="my-2 text-[21px] font-bold leading-[1.28] tracking-[-0.015em]">{text.title}</p>
      {text.value != null && <Meter value={text.value} goal={goal} unit={percent ? '%' : ''} whole={percent} />}
      {text.detail && <p className="text-[15.5px] leading-[1.45] text-[#5B5B66]">{text.detail}</p>}
      <Note note={text.note} />
    </Card>
  )
}

function GrowthCard({ growth, explanation }: { growth: NonNullable<TodayData['growth']>; explanation: Explanation }) {
  const text = growthCard(growth)
  return (
    <Card>
      <CardHead label="Crecimiento" explanation={explanation}><Chip tone={text.verdict} against="before" empty={noColour(growth.before)} /></CardHead>
      <p className="my-2 text-[21px] font-bold leading-[1.28] tracking-[-0.015em]">{text.title}</p>
      <BlockBars blocks={growth.blocks} />
      {text.detail && <p className="mt-2 text-[15.5px] leading-[1.45] text-[#5B5B66]">{text.detail}</p>}
      <Note note={text.note} />
    </Card>
  )
}

function Plain({ spot, label, value, detail, before, unit = '', explanation }: { spot?: string; label: string; value: number; detail?: string; before?: number | null; unit?: string; explanation?: Explanation }) {
  const compared = before !== undefined
  const change = changeWords(value, before)
  return (
    <Card spot={spot}>
      {/* Four in a row: room for two lines, so the numbers line up when one label wraps. */}
      <div className="flex items-start xl:min-h-[2.9rem] justify-between gap-2 text-[15px] font-semibold leading-snug text-[#5B5B66]">
        <h3>{label}</h3>
        {explanation && <InfoButton explanation={explanation} />}
      </div>
      <p className="mb-1.5 mt-1 text-[42px] font-extrabold leading-[1.05] tracking-[-0.03em]">{n(value)}</p>
      <p className="mb-3 text-[15.5px] text-[#5B5B66]">{compared ? (before == null ? 'Sin semanas anteriores para comparar' : change ? `${change} (${n(before)}${unit})` : `Antes: ${n(before)}${unit}`) : detail}</p>
      {compared && <Chip tone={versusBefore(value, before)} against="before" empty={noColour(before)} />}
    </Card>
  )
}

// The three goals use the panels approved for Objetivos (lib/goalExplanations).
const EXPLAIN = {
  ...GOAL_EXPLAIN,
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
