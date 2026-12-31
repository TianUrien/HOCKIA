/**
 * Seguridad: the safety page of the new admin portal (founder approved
 * 2026-12-24). What needs a decision first (reports, then accounts worth a
 * look), then the totals. One server call (admin_get_safety).
 *
 * No names, no message text and no birth dates on this page. A report's
 * detail and the list of accounts are opened on purpose, and each opening is
 * written to the audit log by the server.
 *
 * The page it replaces stays reachable at ?vista=anterior until slice D.
 */
import { Suspense, useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigationType, useSearchParams } from 'react-router-dom'
import { useScrollRestore } from '@/hooks/useScrollRestore'
import { lazyWithRetry } from '@/lib/lazyWithRetry'
import { getWaitingEmails } from '../api/blockApi'
import { getFileHolds, getSafety, getSharedDevices, logSafetyCopy } from '../api/portalApi'
import type { WaitingEmail } from '../lib/blockReasons'
import { n } from '../lib/portal'
import {
  PLACE_LABEL, UNREAD, blockReasons, heldFilesLine, legalTotals, reportRow, reportsTitle, spamTitle, waitingEmailRows, watchRows,
  type FileHolds, type SafetyData, type SharedDevices,
} from '../lib/safety'
import { BlockBars, Card, InfoButton, StatusIcon, type Explanation } from '../components/portal/PortalParts'
import { GoToSpot } from '../components/portal/GoToSpot'
import { ReportReview } from '../components/portal/ReportReview'

const Legacy = lazyWithRetry(() => import('./AdminReportsLegacy').then((m) => ({ default: m.AdminReportsLegacy })))
const WatchAccounts = lazyWithRetry(() => import('../components/portal/WatchAccounts').then((m) => ({ default: m.WatchAccounts })))

export function AdminReports() {
  const [params] = useSearchParams()
  const view = params.get('vista') === 'anterior' ? 'anterior' : params.get('ver') === 'cuentas' ? 'cuentas' : 'seguridad'
  // The links between these views sit far down the page: open each from its top.
  // Going back is not a new opening: useScrollRestore returns to the same place.
  const back = useNavigationType() === 'POP'
  useEffect(() => { if (!back) window.scrollTo(0, 0) }, [view, back])
  if (view === 'anterior') return <Suspense fallback={null}><Legacy /></Suspense>
  if (view === 'cuentas') return <Suspense fallback={null}><WatchAccounts /></Suspense>
  return <Safety />
}

type State = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; data: SafetyData }

const TONAL = 'inline-flex h-11 flex-none items-center justify-center rounded-full bg-[#F1EAFD] px-5 text-[15.5px] font-semibold text-[#6C2BD9] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9]'
const SOLID = 'inline-flex h-11 flex-none items-center justify-center rounded-full bg-[#6C2BD9] px-5 text-[15.5px] font-semibold text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9] focus-visible:ring-offset-2'

function Safety() {
  const [state, setState] = useState<State>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  // ?reporte=<id> (the reminder email about held files) opens that report.
  const [params, setParams] = useSearchParams()
  const [reviewing, setReviewing] = useState<string | null>(() => params.get('reporte'))
  const closeReview = () => {
    setReviewing(null)
    if (params.has('reporte')) setParams((p) => { p.delete('reporte'); return p }, { replace: true })
  }
  const [copied, setCopied] = useState<'idle' | 'done' | 'failed'>('idle')
  // Read apart from the page: it scans the events table. undefined = reading, null = failed.
  /** Emails that did not go out yet. null = could not be read. */
  const [waiting, setWaiting] = useState<WaitingEmail[] | null>([])
  const [shared, setShared] = useState<SharedDevices | null | undefined>(undefined)
  const [holds, setHolds] = useState<FileHolds | null | undefined>(undefined)

  useScrollRestore(state.status !== 'loading')
  useEffect(() => { document.title = 'Seguridad | Hockia Admin' }, [])
  useEffect(() => {
    let live = true
    getSafety().then(
      (data) => { if (live) setState({ status: 'ready', data }) },
      () => { if (live) setState({ status: 'failed' }) },
    )
    getWaitingEmails().then(
      (rows) => { if (live) setWaiting(rows) },
      () => { if (live) setWaiting(null) },
    )
    getFileHolds().then(
      (value) => { if (live) setHolds(value) },
      () => { if (live) setHolds(null) },
    )
    getSharedDevices().then(
      (value) => { if (live) setShared(value) },
      () => { if (live) setShared(null) },
    )
    return () => { live = false }
  }, [attempt])

  const reload = useCallback(() => setAttempt((a) => a + 1), [])

  const copyTotals = async (data: SafetyData) => {
    try {
      await navigator.clipboard.writeText(legalTotals(data, shared ?? null))
      setCopied('done')
      void logSafetyCopy().catch(() => {})
    } catch {
      setCopied('failed')
    }
  }

  return (
    <div className="text-[#17171C]" data-testid="admin-safety">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div>
          <h1 className="text-[28px] font-bold tracking-[-0.02em] sm:text-[32px]">Seguridad</h1>
          <p className="mt-1.5 text-[16.5px] text-[#5B5B66]">Lo que necesita tu atención, primero.</p>
        </div>
        {state.status === 'ready' && (
          <div className="flex flex-col items-start gap-1 sm:items-end">
            <button type="button" onClick={() => void copyTotals(state.data)} className="inline-flex h-11 items-center rounded-full border border-[#E6E6EB] bg-white px-5 text-[15.5px] font-semibold text-[#6C2BD9] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9]">
              Copiar totales para Legal
            </button>
            <span className="text-[14.5px] text-[#5B5B66]" role="status">
              {copied === 'done' ? 'Totales copiados. Sin nombres.' : copied === 'failed' ? 'No se pudo copiar. Vuelve a intentar.' : ''}
            </span>
          </div>
        )}
      </div>

      <GoToSpot read={state.status} />

      {state.status === 'loading' && <Card><p className="text-[15.5px] text-[#5B5B66]" role="status">Cargando Seguridad.</p></Card>}

      {state.status === 'failed' && (
        <Card>
          <p className="text-[21px] font-bold tracking-[-0.015em]">{UNREAD}</p>
          <p className="mt-1 text-[15.5px] text-[#5B5B66]">No se pudieron leer los datos de Seguridad. Nada se perdió.</p>
          <button type="button" onClick={reload} className={`mt-4 ${TONAL}`}>Volver a intentar</button>
        </Card>
      )}

      {state.status === 'ready' && (
        <>
          <Reports data={state.data} onReview={setReviewing} />
          <Watch data={state.data} waiting={waiting} holds={holds} onReview={setReviewing} />
          <div className="mt-4 grid gap-4 lg:grid-cols-2 lg:items-start">
            <div className="grid gap-4">
              <Spam data={state.data} />
              <OtherTotals data={state.data} />
            </div>
            <div className="grid gap-4">
              <Places data={state.data} />
              <Blocks data={state.data} />
              <Controls data={state.data} shared={shared} />
            </div>
          </div>
          <p className="mt-[18px] text-[15.5px] leading-[1.45] text-[#5B5B66]">
            Los plazos de 24 horas y 3 días son metas internas del equipo. Hockia no bloquea a nadie sola: cada decisión la tomas tú, con un motivo que queda guardado.
          </p>
          <p className="mt-3 text-[15.5px] text-[#5B5B66]">
            <Link to="/admin/settings?seccion=seguridad" className="font-semibold text-[#6C2BD9] underline-offset-2 hover:underline">Ver las páginas anteriores de Seguridad</Link>
          </p>
        </>
      )}

      <ReportReview reportId={reviewing} onClose={closeReview} onDone={() => { closeReview(); reload() }} />
    </div>
  )
}

function Unreadable({ label, spot }: { label: string; spot?: string }) {
  return (
    <Card spot={spot}>
      <h2 className="text-[15.5px] font-semibold text-[#5B5B66]">{label}</h2>
      <p className="mt-2 text-[19px] font-bold tracking-[-0.01em]">{UNREAD}</p>
      <p className="mt-1 text-[15.5px] text-[#5B5B66]">Vuelve a intentar en unos minutos.</p>
    </Card>
  )
}

function Reports({ data, onReview }: { data: SafetyData; onReview: (id: string) => void }) {
  if (!data.reports) return <Unreadable label="Reportes sin revisar" spot="reportes" />
  const { pending, rows } = data.reports
  return (
    <Card spot="reportes">
      <h2 className="text-[19px] font-bold tracking-[-0.01em]">{reportsTitle(pending)}</h2>
      {pending === 0 ? (
        <p className="mt-1.5 text-[15.5px] text-[#5B5B66]">Cuando llegue uno, aparece aquí con su plazo.</p>
      ) : (
        <ul className="mt-3 divide-y divide-[#ECECF1] border-t border-[#ECECF1]">
          {rows.map((row, index) => {
            const text = reportRow(row, data.read_at)
            return (
              <li key={row.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3.5">
                <div className="min-w-0 flex-1 basis-[260px]">
                  <div className="text-[17px] font-bold leading-snug">{text.title}</div>
                  <div className="mt-0.5 text-[15.5px] leading-[1.4] text-[#5B5B66]">{text.detail}</div>
                </div>
                {text.late ? (
                  <span className="inline-flex h-[30px] flex-none items-center gap-[7px] whitespace-nowrap rounded-full bg-[#FDE4E4] pl-[9px] pr-[13px] text-[14.5px] font-semibold text-[#B01818]">
                    <StatusIcon tone="red" />Fuera de plazo
                  </span>
                ) : (
                  <span className="inline-flex h-[30px] flex-none items-center whitespace-nowrap rounded-full bg-[#DCFCE7] px-[13px] text-[14.5px] font-semibold text-[#14693A]">A tiempo</span>
                )}
                <button type="button" onClick={() => onReview(row.id)} className={index === 0 ? SOLID : TONAL} aria-label={`Revisar el reporte: ${text.title}`}>Revisar</button>
              </li>
            )
          })}
        </ul>
      )}
      {pending > rows.length && (
        <p className="mt-3 text-[15.5px] text-[#5B5B66]">Se muestran los {n(rows.length)} primeros. Al revisarlos aparecen los demás.</p>
      )}
    </Card>
  )
}

function Watch({ data, waiting, holds, onReview }: { data: SafetyData; waiting: WaitingEmail[] | null; holds: FileHolds | null | undefined; onReview: (id: string) => void }) {
  if (!data.watch) return <div className="mt-4"><Unreadable label="Conviene mirar" /></div>
  const rows = [...waitingEmailRows(waiting ?? []), ...watchRows(data.watch)]
  // The held case is the only thing to look at: say it, not "nothing to look at".
  const onlyHeld = rows.length === 0 && waiting !== null && Boolean(holds?.cases)
  const held = holds === undefined ? null : heldFilesLine(holds, onlyHeld)
  const heldReport = holds?.report_id ?? null
  const heldLine = held && (
    <div className="mt-3 flex flex-wrap items-center gap-x-3.5 gap-y-2">
      <p className="min-w-0 flex-1 basis-[240px] text-[15.5px] leading-[1.4] text-[#5B5B66]">{held}</p>
      {heldReport && <button type="button" onClick={() => onReview(heldReport)} className={TONAL} aria-label="Ver el reporte con archivos retenidos">Ver</button>}
    </div>
  )
  return (
    <Card className="mt-4">
      <h2 className="text-[19px] font-bold tracking-[-0.01em]">Conviene mirar</h2>
      {waiting === null && <p className="mt-1.5 text-[15.5px] text-[#5B5B66]">No se pudo leer si falta avisar a alguna cuenta bloqueada.</p>}
      {rows.length === 0 ? waiting !== null && !onlyHeld && (
        <p className="mt-1.5 text-[15.5px] text-[#5B5B66]">No hay nada para mirar ahora.</p>
      ) : (
        <ul className="mt-3 divide-y divide-[#ECECF1] border-t border-[#ECECF1]">
          {rows.map((row) => (
            <li key={row.key} className="flex flex-wrap items-center gap-x-3.5 gap-y-2 py-3.5">
              <StatusIcon tone={row.tone} size={26} />
              <div className="min-w-0 flex-1 basis-[240px]">
                <div className="text-[17px] font-bold leading-snug">{row.title}</div>
                <div className="mt-0.5 text-[15.5px] leading-[1.4] text-[#5B5B66]">{row.detail}</div>
              </div>
              {row.to && <Link to={row.to} state={{ from: 'seguridad' }} className={TONAL} aria-label={`Ver: ${row.title}`}>Ver</Link>}
            </li>
          ))}
        </ul>
      )}
      {onlyHeld && heldLine}
      {data.watch.grey > 0 && (
        <p className="mt-3 text-[15.5px] leading-[1.4] text-[#5B5B66]">
          Además, {data.watch.grey === 1 ? '1 cuenta nueva llegó' : `${n(data.watch.grey)} cuentas nuevas llegaron`} al límite de su primera semana. No parece spam.
        </p>
      )}
      {!onlyHeld && heldLine}
    </Card>
  )
}

function CardHead({ label, explanation, chip }: { label: string; explanation: Explanation; chip?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 className="text-[15.5px] font-semibold text-[#5B5B66]">{label}</h2>
      <div className="flex items-center gap-3">{chip}<InfoButton explanation={explanation} /></div>
    </div>
  )
}

/** A label, a bar scaled to the biggest value of its group, and the number. */
function Bars({ rows }: { rows: { key: string; label: string; n: number; grey?: boolean }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.n))
  return (
    <ul className="mt-2">
      {rows.map((row) => (
        <li key={row.key} className="flex items-center gap-3 py-[7px] text-[16.5px]">
          <span className="min-w-0 flex-1">{row.label}</span>
          <span className="h-[14px] w-[36%] flex-none" aria-hidden="true">
            {row.n > 0 && <span className={`block h-full rounded-[5px] ${row.grey ? 'bg-[#B9B9C4]' : 'bg-[#6C2BD9]'}`} style={{ width: `${Math.max(6, (row.n / max) * 100)}%` }} />}
          </span>
          <span className="w-10 flex-none text-right font-bold tabular-nums">{n(row.n)}</span>
        </li>
      ))}
    </ul>
  )
}

function Spam({ data }: { data: SafetyData }) {
  if (!data.spam) return <Unreadable label="Spam" spot="spam" />
  const s = data.spam
  const latest = s.blocks[s.blocks.length - 1]?.n ?? 0
  return (
    <Card spot="spam">
      <CardHead
        label="Spam"
        chip={<span className="inline-flex h-[30px] items-center whitespace-nowrap rounded-full bg-[#ECECF1] px-[13px] text-[14.5px] font-semibold text-[#4A4A55]">{latest < 30 ? 'Pocos casos' : 'Sin comparación'}</span>}
        explanation={{
          title: 'Señales de spam',
          now: `${n(s.accounts_30d)} cuentas con alguna señal en 30 días`,
          parts: [
            ['Qué cuenta', 'Cuentas que llegaron al límite diario de chats nuevos, o que mandaron el mismo primer mensaje a muchas personas. Cada cuenta aparece una vez, en la semana de su primera señal.'],
            ['Qué no dice', 'Una señal no es una prueba. Con menos de 30 casos por semana no hay veredicto de color.'],
            ['Qué puedes hacer', 'En “Conviene mirar” están las cuentas que vale la pena revisar. Las demás son, casi siempre, miembros nuevos con ganas de usar Hockia.'],
          ],
        }}
      />
      <p className="mt-2 text-[21px] font-bold leading-snug tracking-[-0.015em]">
        {spamTitle(latest)}
      </p>
      <BlockBars blocks={s.blocks} />
      <p className="mt-3 text-[15.5px] text-[#5B5B66]">En esos 7 días {s.writers_7d === 1 ? 'escribió mensajes 1 persona' : `escribieron mensajes ${n(s.writers_7d)} personas`}.</p>
      <div className="mt-4 border-t border-[#ECECF1] pt-3.5">
        <div className="text-[16px] font-bold">Por qué se marcaron, en 30 días</div>
        <Bars rows={[
          { key: 'limit', label: 'Muchos chats nuevos en un día', n: s.daily_limit_30d },
          { key: 'repeated', label: 'El mismo mensaje a muchos', n: s.repeated_30d },
        ]} />
      </div>
      {s.first_week_only_30d > 0 && (
        <p className="mt-3.5 border-t border-[#ECECF1] pt-3.5 text-[15.5px] leading-[1.42] text-[#3F3F49]">
          <strong className="font-bold text-[#17171C]">Tranquilidad:</strong> {n(s.first_week_only_30d)} de esas {n(s.accounts_30d)} son cuentas nuevas que llegaron al límite de su primera semana. No parece spam.
        </p>
      )}
    </Card>
  )
}

function Places({ data }: { data: SafetyData }) {
  if (!data.places) return <Unreadable label="Qué se reporta" />
  const places = data.places
  const rows = PLACE_LABEL
    .filter(([place]) => place !== 'offer' || places.offer > 0)
    .map(([place, label]) => ({ key: place, label, n: places[place] ?? 0 }))
  return (
    <Card>
      <CardHead label="Qué se reporta" explanation={{
        title: 'Qué se reporta',
        parts: [
          ['Qué cuenta', 'Todos los reportes desde el inicio, según dónde estaba la persona cuando reportó.'],
          ['Chats', 'Cuando reportan un chat, solo ves lo que escribió quien reporta. Nunca los mensajes del chat.'],
        ],
      }} />
      <Bars rows={rows} />
      <p className="mt-2.5 text-[15.5px] leading-[1.42] text-[#5B5B66]">Desde el inicio. Si reportan un chat, solo ves lo que escribió quien reporta.</p>
    </Card>
  )
}

function Row({ title, detail, value, to, arrows = false }: { title: string; detail?: string; value: string; to?: string; arrows?: boolean }) {
  // A number sits big on the right. Words ("Todavía no se mide") go under the
  // title, so a narrow screen never squeezes the title into a column.
  const isNumber = /^[\d.,\s]+( de [\d.,\s]+)?$/.test(value)
  const body = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block text-[17px] font-bold leading-snug">{title}</span>
        {detail && <span className="mt-0.5 block text-[15.5px] text-[#5B5B66]">{detail}</span>}
        {!isNumber && <span className="mt-0.5 block text-[15.5px] font-semibold text-[#3F3F49]">{value}</span>}
      </span>
      {isNumber && <span className="flex-none text-right text-[21px] font-extrabold tabular-nums tracking-[-0.01em]">{value}</span>}
      {to
        ? <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="#5B5B66" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className="flex-none" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
        : arrows ? <span className="w-5 flex-none" aria-hidden="true" /> : null}
    </>
  )
  return (
    <li className="border-t border-[#ECECF1] first:border-t-0">
      {to
        ? <Link to={to} className="flex min-h-[56px] items-center gap-3 py-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9]">{body}</Link>
        : <div className="flex min-h-[56px] items-center gap-3 py-3">{body}</div>}
    </li>
  )
}

function Blocks({ data }: { data: SafetyData }) {
  if (!data.blocks) return <Unreadable label="Bloqueos" spot="bloqueos" />
  const b = data.blocks
  const reasons = blockReasons(b.reasons)
  return (
    <Card spot="bloqueos">
      <CardHead label="Bloqueos" explanation={{
        title: 'Bloqueos',
        parts: [
          ['Cuentas que bloqueaste', 'Cuentas que el equipo bloqueó desde este portal. No pueden entrar.'],
          ['Entre miembros', 'Un miembro puede bloquear a otro. Aquí ves cuántas cuentas fueron bloqueadas, nunca quién las bloqueó.'],
          ['Los motivos', 'Desde el 7 de diciembre de 2026 Hockia pregunta el motivo al bloquear, y se puede saltar la pregunta.'],
        ],
      }} />
      <ul className="mt-1.5">
        <Row arrows title="Cuentas que bloqueaste" detail={b.by_admin === 0 ? undefined : `${n(b.by_admin_with_reason)} con motivo guardado`} value={n(b.by_admin)} to="/admin/directory?status=blocked" />
        <Row arrows title="Miembros bloqueados por otros miembros" detail={`${n(b.member_blocked_accounts_30d)} en los últimos 30 días`} value={n(b.member_blocked_accounts)} to="/admin/member-blocks" />
      </ul>
      {reasons.length > 0 && (
        <div className="mt-2 border-t border-[#ECECF1] pt-3.5">
          <div className="text-[16px] font-bold">Por qué bloquearon</div>
          <Bars rows={reasons} />
        </div>
      )}
    </Card>
  )
}

function OtherTotals({ data }: { data: SafetyData }) {
  if (!data.totals) return <Unreadable label="Otros totales" />
  const t = data.totals
  const legal = data.legal
  return (
    <Card>
      <CardHead label="Otros totales" explanation={{
        title: 'Otros totales',
        parts: [
          ['Menores', 'Solo el número. Sin nombres, sin lista y sin enlace.'],
          ['Términos', `Miembros con el registro terminado que todavía no aceptaron la versión actual${t.terms_version ? ` (${t.terms_version})` : ''}. La app se lo pide al entrar.`],
          ['Revisados a tiempo', 'Reportes que se revisaron dentro de su plazo: 24 horas los graves, 3 días el resto.'],
        ],
      }} />
      <ul className="mt-1.5">
        <Row title="Contenido que bajaste en 90 días" value={n(t.takedowns_90d)} />
        <Row title="Menores de 18 frenados" detail="Solo el número, sin nombres" value={n(t.frozen_minors)} />
        <Row title="Menores en lista de espera" detail="Solo el número, sin nombres" value={n(t.waitlist)} />
        <Row title="No aceptaron los Términos actuales" value={n(t.terms_not_accepted)} />
        <Row title="Reportes revisados a tiempo" value={!legal ? UNREAD : legal.reviewed === 0 ? 'Ninguno revisado' : `${n(legal.reviewed_in_time)} de ${n(legal.reviewed)}`} />
        <Row title="Reportes por amenaza o violencia" value={legal ? n(legal.violence_reports) : UNREAD} />
        <Row title="Reportes que dicen que hay un menor" detail="Lo que eligió quien reportó, no casos confirmados" value={legal?.minor_reports === undefined ? UNREAD : n(legal.minor_reports)} />
      </ul>
    </Card>
  )
}

function Controls({ data, shared }: { data: SafetyData; shared: SharedDevices | null | undefined }) {
  if (!data.controls) return <Unreadable label="Otros controles" spot="controles" />
  const c = data.controls
  return (
    <Card spot="controles">
      <CardHead label="Otros controles" explanation={{
        title: 'Otros controles',
        parts: [
          ['Sin verificar', 'Clubes y entrenadores con una oportunidad abierta que el equipo todavía no verificó.'],
          ['Mismo dispositivo', 'Cuentas sin bloquear que usaron el mismo dispositivo que una cuenta que bloqueaste. La misma red dice poco: la comparten clubes y familias.'],
          ['Mala experiencia', 'Personas que eliminaron su cuenta y eligieron ese motivo.'],
        ],
      }} />
      <ul className="mt-1.5">
        <Row arrows title="Clubes y entrenadores sin verificar" detail="Tienen una oportunidad abierta" value={`${n(c.publishers_unverified)} de ${n(c.publishers_open)}`} />
        <Row
          arrows
          title="Comparten dispositivo con una cuenta bloqueada"
          detail={shared && shared.network_only > 0 ? (shared.network_only === 1 ? 'Otra comparte solo la red, una señal débil' : `Otras ${n(shared.network_only)} comparten solo la red, una señal débil`) : undefined}
          value={shared === undefined ? 'Leyendo' : shared === null ? UNREAD : n(shared.same_device)}
          to="/admin/member-blocks"
        />
        <Row arrows title="Se fueron por una mala experiencia con otro miembro" detail="En los últimos 90 días" value={n(c.left_bad_experience_90d)} />
      </ul>
    </Card>
  )
}
