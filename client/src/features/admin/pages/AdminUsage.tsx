/**
 * Uso (new admin portal, slice C; founder approved the page 2026-12-24 and
 * its percentages 2026-12-26): what members do and whether they come back.
 * Counts only, never what anyone wrote.
 */
import { Link } from 'react-router-dom'
import { getToday, getUsage } from '../api/portalApi'
import { MIN_CASES, blockLabels, n, type TodayData } from '../lib/portal'
import { USAGE_EXPLAIN as WHY, aiSection, chatsSection, deletedSection, doingSection, openedLine, pushSection, weeksSection, type UsageData } from '../lib/usagePage'
import { otherRateNote } from '../lib/usageDetails'
import { Chip, ColourLegend, CompareTable, PageState, RateBars, RowBars, ShareBars, TitledCard, Todo, Unread, pillLink } from '../components/portal/PortalParts'
import { Before, ReturnCard } from '../components/portal/ReturnCard'
import { GoToSpot } from '../components/portal/GoToSpot'
import { usePortalRead } from '../hooks/usePortalRead'

const sub = 'mt-1 text-[16px] leading-[1.45] text-[#5B5B66]'
const line = 'mt-4 border-t border-[#ECECF1] pt-4 text-[16px] leading-[1.45]'

interface Read { d: UsageData; today: TodayData | null }

/** Hoy's numbers only complete one sentence of the first card. */
async function read(): Promise<Read> {
  const [d, today] = await Promise.all([getUsage(), getToday().catch(() => null)])
  return { d, today }
}

export function AdminUsage() {
  const { data, failed, retry } = usePortalRead(read, 'Uso')
  return (
    <div className="text-[#17171C]" data-testid="admin-usage">
      <h1 className="text-[28px] font-bold tracking-[-0.02em] sm:text-[32px]">Uso</h1>
      <p className="mb-5 mt-1.5 text-[16.5px] text-[#5B5B66]">{openedLine(data?.d.doing ?? null)}</p>
      <GoToSpot read={data ? 'ready' : failed ? 'failed' : 'loading'} />
      {data ? <Ready {...data} /> : <PageState failed={failed} retry={retry} />}
    </div>
  )
}

function Ready({ d, today }: Read) {
  const pair = 'grid grid-cols-1 items-stretch gap-[18px] lg:grid-cols-2 [&>section]:h-full'
  return (
    <>
      <ColourLegend />
      <div className="grid grid-cols-1 gap-[18px]">
        <ReturnCard rows={d.return} pending={today?.return ?? null} more="/admin/usage/retention" under={otherRateNote(today?.return ?? null)} />
        <div className={pair}><Weeks weeks={d.weeks} /><Chats c={d.chats} /></div>
        <DoingCard d={d.doing} before={d.doing_before} />
        <div className={pair}><Push p={d.push} /><Ai a={d.ai} opened={d.doing?.ai ?? null} /></div>
        <Deleted x={d.deleted} />
      </div>
      <Link to="/admin/settings?seccion=uso" className={pillLink}>Ver las páginas anteriores</Link>
    </>
  )
}

function Weeks({ weeks }: { weeks: UsageData['weeks'] }) {
  if (!weeks) return <Unread label="Cuántos entran cada semana" />
  const card = weeksSection(weeks)
  const labels = blockLabels(weeks.map((w) => w.starts))
  return (
    <TitledCard label="Cuántos entran cada semana" title={card.title} explanation={WHY.weeks} chip={<Before card={card} />}>
      <RateBars groups={weeks.map((w, i) => ({ label: labels[i], bars: [{ rate: card.rates[i], tone: i === weeks.length - 1 ? card.verdict : null, now: i === weeks.length - 1, said: `${n(w.opened)} de ${n(w.members)}` }] }))} />
      {card.average != null && <p className="mt-3 text-[15px] text-[#5B5B66]">El promedio de las 4 semanas anteriores: {card.average}%.</p>}
      <Link to="/admin/usage/active" className={pillLink}>Ver los que más entran</Link>
    </TitledCard>
  )
}

function Chats({ c }: { c: UsageData['chats'] }) {
  if (!c) return <Unread label="Mensajes" />
  const card = chatsSection(c)
  return (
    <TitledCard label="Mensajes" title={card.title} explanation={WHY.chats} chip={<Before card={card} />}>
      <ShareBars rows={card.rows} />
      {card.caution && <p className={line}><b>Cuidado:</b> {card.caution}</p>}
      <Link to="/admin/usage/messages" className={pillLink}>Ver quién le escribe a quién</Link>
    </TitledCard>
  )
}

function DoingCard({ d, before }: { d: UsageData['doing']; before: UsageData['doing_before'] }) {
  if (!d) return <Unread label="Qué hacen cuando entran" />
  const card = doingSection(d, before)
  return (
    <TitledCard label="Qué hacen cuando entran" title={card.title} explanation={WHY.doing}>
      <p className={sub}>{d.opened === 1 ? 'Del miembro que entró' : `De los ${n(d.opened)} miembros que entraron`} en 30 días.</p>
      <CompareTable caption="Qué hicieron los miembros que entraron" head={['', 'Miembros', 'Porcentaje', 'El mes anterior']} rows={card.rows} />
    </TitledCard>
  )
}

function Push({ p }: { p: UsageData['push'] }) {
  if (!p) return <Unread label="Notificaciones del teléfono" spot="notificaciones" />
  const card = pushSection(p)
  return (
    <TitledCard spot="notificaciones" label="Notificaciones del teléfono" title={card.title} explanation={WHY.push} chip={card.chip && <Chip tone={card.chip.tone} against="before" say={card.chip.say} brief={card.chip.brief} />}>
      <p className={sub}>De los que usaron la app en 30 días.{card.all != null && ` En todo Hockia: ${card.all}%.`}</p>
      <ShareBars rows={card.rows.map((r) => ({ label: r.name, part: r.part, whole: r.whole, rate: r.rate, tone: r.tone }))} />
      <Todo text={card.todo} />
    </TitledCard>
  )
}

function Ai({ a, opened }: { a: UsageData['ai']; opened: number | null }) {
  if (!a) return <Unread label="Hockia AI" spot="hockia-ai" />
  const card = aiSection(a, opened)
  return (
    <TitledCard spot="hockia-ai" label="Hockia AI" title={card.title} explanation={WHY.ai} chip={<Before card={card} />}>
      {card.detail && <p className={sub}>{card.detail}</p>}
      {card.news && <p className="mt-3 text-[16px] leading-[1.45] text-[#5B5B66]">{card.news}</p>}
    </TitledCard>
  )
}

function Deleted({ x }: { x: UsageData['deleted'] }) {
  if (!x) return <Unread label="Cuentas eliminadas" spot="eliminadas" />
  const card = deletedSection(x)
  const half = Math.ceil(card.rows.length / 2)
  const max = Math.max(1, ...card.rows.map((r) => r.n))
  const of = x.total >= MIN_CASES ? x.total : undefined
  return (
    <TitledCard spot="eliminadas" label="Cuentas eliminadas" title={card.title} explanation={WHY.deleted} chip={<Chip tone={null} against="before" />}>
      <p className={sub}>{card.detail}</p>
      <div className="grid grid-cols-1 gap-x-12 lg:grid-cols-2">
        {[card.rows.slice(0, half), card.rows.slice(half)].map((rows, i) => rows.length > 0 && <RowBars key={i} rows={rows} of={of} max={max} />)}
      </div>
    </TitledCard>
  )
}
