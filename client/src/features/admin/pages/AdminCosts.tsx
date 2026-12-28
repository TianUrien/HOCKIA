/**
 * Gastos: what Hockia costs, who is paid, what renews next and which plan
 * limit could stop Hockia. Turquoise only here (founder, 2026-12-24).
 */
import { useCallback, useEffect, useState } from 'react'
import { confirmCosts, getCosts } from '../api/costsApi'
import { CostPanel } from '../components/portal/CostPanel'
import { GoToSpot } from '../components/portal/GoToSpot'
import { LimitPanel } from '../components/portal/LimitPanel'
import { Card, RowBars, StatusIcon, TitledCard } from '../components/portal/PortalParts'
import { COSTS_EXPLAIN, aboutUsd, limitRows, monthCard, monthly, needsConfirming, nextText, sourceLabel, usd, type Cost, type CostLimit, type CostsData, type LimitRow } from '../lib/costs'
import { TONE_FILL, dayAndMonth, monthName, n, type Verdict } from '../lib/portal'
import { PortalAccent, TURQUOISE } from '../lib/portalAccent'
import { COST_PRIMARY, COST_TONAL } from '../lib/portalStyles'

type State = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; data: CostsData }
type Open = { what: 'cost'; cost: Cost | null } | { what: 'limit'; limit: CostLimit | null } | null

export function AdminCosts() {
  const [state, setState] = useState<State>({ status: 'loading' })
  const [open, setOpen] = useState<Open>(null)

  useEffect(() => { document.title = 'Gastos | Hockia Admin' }, [])
  const load = useCallback(() => getCosts().then((data) => setState({ status: 'ready', data }), () => setState({ status: 'failed' })), [])
  useEffect(() => { void load() }, [load])
  const close = useCallback(() => setOpen(null), [])
  const saved = useCallback(() => { setOpen(null); void load() }, [load])

  const data = state.status === 'ready' ? state.data : null
  return (
    <PortalAccent.Provider value={TURQUOISE}>
      <div className="text-[#17171C]" data-testid="admin-costs">
        <div className="mb-6 flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div className="min-w-0">
            <h1 className="text-[28px] font-bold tracking-[-0.02em] sm:text-[32px]">Gastos</h1>
            <p className="mt-1.5 text-[16.5px] text-[#5B5B66]">
              Lo que cuesta tener Hockia funcionando, en dólares.{data?.confirmed_on ? ` Confirmado el ${dayAndMonth(data.confirmed_on)}.` : ''}
            </p>
          </div>
          {data && <button type="button" onClick={() => setOpen({ what: 'cost', cost: null })} className={COST_PRIMARY}>Agregar un gasto</button>}
        </div>
        <GoToSpot read={state.status} />
        {state.status === 'loading' && <Card><p className="text-[15.5px] text-[#5B5B66]" role="status">Cargando los gastos.</p></Card>}
        {state.status === 'failed' && (
          <Card>
            <p className="text-[21px] font-bold tracking-[-0.015em]">No pudimos leer los gastos</p>
            <p className="mb-4 mt-1 text-[15.5px] text-[#5B5B66]">Nada se perdió.</p>
            <button type="button" onClick={() => { setState({ status: 'loading' }); void load() }} className={COST_TONAL}>Probar de nuevo</button>
          </Card>
        )}
        {data && <Ready data={data} onOpen={setOpen} reload={load} />}
        {open?.what === 'cost' && <CostPanel cost={open.cost} onClose={close} onSaved={saved} />}
        {open?.what === 'limit' && <LimitPanel limit={open.limit} onClose={close} onSaved={saved} />}
      </div>
    </PortalAccent.Provider>
  )
}

function Ready({ data, onOpen, reload }: { data: CostsData; onOpen: (open: Open) => void; reload: () => Promise<void> }) {
  const card = monthCard(data)
  const edit = (cost: Cost) => onOpen({ what: 'cost', cost })
  const byPeriod = (...periods: Cost['period'][]) => data.costs.filter((c) => periods.includes(c.period))
  const free = byPeriod('free', 'once')
  return (
    <>
      {needsConfirming(data) && <Confirm month={monthName(data.today)} reload={reload} />}
      {data.costs.length === 0 ? (
        <Card>
          <p className="text-[21px] font-bold tracking-[-0.015em]">Todavía no hay gastos cargados</p>
          <p className="mt-1 text-[16px] text-[#5B5B66]">Agrega el primero para ver cuánto cuesta Hockia por mes.</p>
        </Card>
      ) : (
        <TitledCard spot="por-mes" label="Por mes" explanation={COSTS_EXPLAIN.month}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
            <p><span className="text-[42px] font-extrabold leading-[1.05] tracking-[-0.03em]">{n(Math.round(card.total))}</span> <span className="ml-1 text-[16.5px] text-[#5B5B66]">USD por mes</span></p>
            <p className="text-[16.5px] font-semibold">{card.year}</p>
          </div>
          {card.title && <p className="mt-3 text-[21px] font-bold leading-snug tracking-[-0.015em]">{card.title}</p>}
          {card.moved && <p className="mt-1 text-[16px] leading-[1.45] text-[#5B5B66]">{card.moved}</p>}
          <div className="mt-2"><RowBars fit rows={card.bars} /></div>
          {/* Fixed text while Hockia charges nobody: it must come from data before the first payment. */}
          <p className="mt-4 border-t border-[#ECECF1] pt-4 text-[16px] leading-[1.45]">{card.perMember} Ingresos hasta hoy: 0 USD.</p>
        </TitledCard>
      )}

      <div data-portal-spot="limites" className="mb-3.5 mt-8 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <h2 className="text-xl font-bold tracking-[-0.01em]">Límites de cada plan</h2>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[15px] text-[#3F3F49]">
          {(['green', 'yellow', 'red'] as Verdict[]).map((t) => <span key={t} className="flex items-center gap-[7px]"><StatusIcon tone={t} />{t === 'green' ? 'Bien' : t === 'yellow' ? 'Regular' : 'Mal'}</span>)}
        </div>
      </div>
      <Card>
        <ul>{limitRows(data).map((row) => <Limit key={row.key} row={row} onEdit={(limit) => onOpen({ what: 'limit', limit })} />)}</ul>
        {!data.emails && <p className="py-3 text-[16px] text-[#5B5B66]">No pudimos leer cuántos emails se enviaron.</p>}
        <button type="button" onClick={() => onOpen({ what: 'limit', limit: null })} className={`${COST_TONAL} mt-3`}>Agregar un límite</button>
      </Card>

      <Paid title="Se pagan por mes" when="Próximo pago" costs={byPeriod('month')} today={data.today} onEdit={edit} />
      <Paid title="Se pagan por año" when="Se renueva" costs={byPeriod('year')} today={data.today} onEdit={edit} />

      {free.length > 0 && (
        <>
          <h2 className="mb-3.5 mt-8 text-xl font-bold tracking-[-0.01em]">Hoy no se paga nada</h2>
          <Card>
            <ul className="grid gap-x-10 sm:grid-cols-2">
              {free.map((c) => (
                <li key={c.id} className="flex items-center gap-3 border-b border-[#ECECF1] py-2.5 last:border-0 sm:[&:nth-last-child(2):nth-child(odd)]:border-0">
                  <Name cost={c} under={[c.purpose, c.period === 'once' ? `${usd(c.amount)}, una sola vez` : null, c.note].filter(Boolean).join('. ')} />
                  <EditButton name={c.provider} onClick={() => edit(c)} />
                </li>
              ))}
            </ul>
          </Card>
        </>
      )}
    </>
  )
}

function Confirm({ month, reload }: { month: string; reload: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const confirm = async () => {
    setBusy(true); setFailed(false)
    try { await confirmCosts(); await reload() } catch { setFailed(true) } finally { setBusy(false) }
  }
  return (
    <Card className="mb-[18px]">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <StatusIcon tone="yellow" size={26} />
        <div className="min-w-[12rem] flex-1">
          <p className="text-[17px] font-bold">¿Los importes de {month} siguen igual?</p>
          <p className="mt-[3px] text-[15.5px] text-[#5B5B66]" role={failed ? 'alert' : undefined}>{failed ? 'No se pudo guardar. Prueba de nuevo.' : 'Si alguno cambió, corrígelo antes de confirmar.'}</p>
        </div>
        <button type="button" disabled={busy} onClick={() => void confirm()} className={COST_TONAL}>Sí, confirmar</button>
      </div>
    </Card>
  )
}

const CHIP: Record<Verdict | 'none', string> = { green: 'bg-[#DCFCE7] text-[#14693A]', yellow: 'bg-[#FFF1BF] text-[#6B4B00]', red: 'bg-[#FDE4E4] text-[#B01818]', none: 'bg-[#ECECF1] text-[#4A4A55]' }

function Limit({ row, onEdit }: { row: LimitRow; onEdit: (limit: CostLimit) => void }) {
  return (
    <li className="border-b border-[#ECECF1] py-4 first:pt-0">
      <div className="flex items-center gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h3 className="min-w-0 break-words text-[17px] font-bold">{row.name}</h3>
          <span className={`inline-flex min-h-[30px] items-center gap-[7px] rounded-full py-0.5 pr-[13px] text-[14.5px] font-semibold ${row.tone ? 'pl-[9px]' : 'pl-[13px]'} ${CHIP[row.tone ?? 'none']}`}>
            {row.tone && <StatusIcon tone={row.tone} />}{row.chip}
            <span className="sr-only">, {row.tone === 'green' ? 'bien' : row.tone === 'yellow' ? 'regular' : row.tone === 'red' ? 'mal' : 'sin revisar'}</span>
          </span>
        </div>
        {row.limit && <EditButton name={row.name} onClick={() => onEdit(row.limit as CostLimit)} />}
      </div>
      <div className="mt-2.5 h-3 overflow-hidden rounded-full bg-[#ECECF1]" aria-hidden="true">
        {row.fill > 0 && <div className="h-full rounded-full" style={{ width: `${row.fill * 100}%`, minWidth: 6, background: row.tone ? TONE_FILL[row.tone] : '#B8B8C1' }} />}
      </div>
      <p className="mt-2.5 text-[16px] leading-[1.45] text-[#5B5B66]">{row.detail}{row.todo && <b className="text-[#17171C]"> Qué hacer: {row.todo}</b>}</p>
    </li>
  )
}

const COLUMNS = 'sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1.1fr)_minmax(0,0.9fr)_minmax(0,0.9fr)_44px]'

/** A list, not a table: on a phone each payment is a row of its own. */
function Paid({ title, when, costs, today, onEdit }: { title: string; when: string; costs: Cost[]; today: string; onEdit: (cost: Cost) => void }) {
  if (costs.length === 0) return null
  return (
    <>
      <h2 className="mb-3.5 mt-8 text-xl font-bold tracking-[-0.01em]">{title}</h2>
      <Card>
        <div aria-hidden="true" className={`hidden gap-x-4 border-b border-[#DEDEE4] pb-2.5 text-[14.5px] font-semibold text-[#5B5B66] sm:grid ${COLUMNS}`}>
          <span>Proveedor</span><span>Importe</span><span>{when}</span><span>De dónde sale</span>
        </div>
        <ul>
          {costs.map((c) => {
            const under = c.note || (c.period === 'year' ? `${aboutUsd(monthly(c))} por mes` : '')
            return (
              <li key={c.id} className={`grid grid-cols-[minmax(0,1fr)_auto_44px] items-center gap-x-3 border-b border-[#ECECF1] py-3 last:border-0 sm:gap-x-4 ${COLUMNS}`}>
                <Name cost={c} under={c.purpose} />
                <div className="min-w-0 max-w-[9.5rem] text-right sm:max-w-none sm:text-left">
                  <p className="text-[16.5px] font-bold">{usd(c.amount)}</p>
                  {under && <p className="mt-0.5 break-words text-[14.5px] leading-snug text-[#5B5B66]">{under}</p>}
                </div>
                <p className="order-last col-span-3 mt-1 text-[14.5px] text-[#5B5B66] sm:order-none sm:col-span-1 sm:mt-0 sm:text-[16px] sm:text-[#17171C]"><span className="sm:sr-only">{when}: </span><span className="max-sm:hidden">{nextText(c, today)}</span><span className="sm:hidden">{nextText(c, today).replace(/^[A-Z]/, (x) => x.toLowerCase())}. {sourceLabel(c.source)}</span></p>
                <p className="hidden text-[15.5px] text-[#5B5B66] sm:block"><span className="sr-only">De dónde sale: </span>{sourceLabel(c.source)}</p>
                <EditButton name={c.provider} onClick={() => onEdit(c)} />
              </li>
            )
          })}
        </ul>
      </Card>
    </>
  )
}

function Name({ cost, under }: { cost: Cost; under: string }) {
  return (
    <div className="min-w-0 flex-1">
      <p className="break-words text-[16.5px] font-bold leading-snug">{cost.provider}</p>
      {under && <p className="mt-0.5 break-words text-[14.5px] leading-snug text-[#5B5B66]">{under}</p>}
    </div>
  )
}

function EditButton({ name, onClick }: { name: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={`Editar ${name}`} className="-mr-2 flex h-11 w-11 flex-none justify-self-end items-center justify-center rounded-full hover:bg-[#D8F3F7] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#037C91]">
      <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={TURQUOISE} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20l.9-4L16 4.9a2.1 2.1 0 0 1 3 3L8 19.1 4 20zM14 7l3 3" /></svg>
    </button>
  )
}
