/**
 * Seguridad › Cuentas para mirar. Members who write to many people, repeat a
 * message or were blocked, in the last 30 days. Numbers and signals only:
 * never message text, never who blocked. Opening this list is logged by the
 * server. Nothing here is automatic.
 */
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { getWatchAccounts, markWatchAccount } from '../../api/portalApi'
import { n } from '../../lib/portal'
import { UNREAD, roleLabel, watchSentence, watchVerdict, type WatchAccount } from '../../lib/safety'
import { Card, StatusIcon } from './PortalParts'
import { BlockSheet, type BlockTarget } from './BlockSheet'
import { DecisionSheet, type Choice } from './DecisionSheet'

type State = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; rows: WatchAccount[] }

const BLOCK: Choice = { key: 'block', label: 'Bloquear la cuenta', detail: 'Ya no puede entrar y sus sesiones se cierran.', confirm: 'Seguir', opensScreen: true }

/** Two choices. Not sure? Close the sheet: the account stays on the list. */
function choicesFor(account: WatchAccount): Choice[] {
  return watchVerdict(account) === 'not_spam'
    ? [{ key: 'not_spam', label: 'No es spam', detail: 'Sale de la lista. Vuelve si aparece una señal nueva.', confirm: 'Marcar que no es spam' }, BLOCK]
    : [{ key: 'looked', label: 'Ya la miré', detail: 'Sale de la lista. Vuelve si otro miembro la bloquea.', confirm: 'Marcar como mirada' }, BLOCK]
}

export function WatchAccounts() {
  const [state, setState] = useState<State>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [reviewing, setReviewing] = useState<WatchAccount | null>(null)
  const [blocking, setBlocking] = useState<BlockTarget | null>(null)
  const navigate = useNavigate()
  // Opened from Seguridad: the arrow goes back to the same place on it.
  const fromSafety = (useLocation().state as { from?: string } | null)?.from === 'seguridad'

  useEffect(() => { document.title = 'Cuentas para mirar | Hockia Admin' }, [])
  useEffect(() => {
    let live = true
    getWatchAccounts().then(
      (data) => { if (live) setState({ status: 'ready', rows: data.rows }) },
      () => { if (live) setState({ status: 'failed' }) },
    )
    return () => { live = false }
  }, [attempt])

  const rows = state.status === 'ready' ? state.rows : []
  const red = rows.filter((r) => r.tier === 'red')
  const yellow = rows.filter((r) => r.tier === 'yellow')
  const grey = rows.filter((r) => r.tier === 'grey')
  const greyPublishers = grey.filter((r) => (r.role === 'club' || r.role === 'coach') && r.open_opportunities > 0).length

  return (
    <div className="text-[#17171C]" data-testid="admin-watch-accounts">
      <p className="text-[15.5px]"><Link to="/admin/reports" onClick={(e) => { if (fromSafety && !e.metaKey && !e.ctrlKey) { e.preventDefault(); navigate(-1) } }} className="font-semibold text-[#6C2BD9] underline-offset-2 hover:underline">‹ Seguridad</Link></p>
      <h1 className="mt-2 text-[28px] font-bold tracking-[-0.02em] sm:text-[32px]">Cuentas para mirar</h1>
      <p className="mb-6 mt-1.5 text-[16.5px] text-[#5B5B66]">Miembros que escriben demasiado o repiten mensajes en 30 días, o que otros miembros bloquearon.</p>

      {state.status === 'loading' && <Card><p className="text-[15.5px] text-[#5B5B66]" role="status">Cargando la lista.</p></Card>}
      {state.status === 'failed' && (
        <Card>
          <p className="text-[21px] font-bold tracking-[-0.015em]">{UNREAD}</p>
          <p className="mt-1 text-[15.5px] text-[#5B5B66]">No se pudo leer la lista. Nada se perdió.</p>
          <button type="button" onClick={() => setAttempt((a) => a + 1)} className="mt-4 inline-flex h-11 items-center rounded-full bg-[#F1EAFD] px-5 text-[15.5px] font-semibold text-[#6C2BD9] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9]">Volver a intentar</button>
        </Card>
      )}

      {state.status === 'ready' && (
        <>
          {red.length === 0 && yellow.length === 0 && (
            <Card><p className="text-[17px] font-bold">No hay cuentas para mirar ahora.</p></Card>
          )}
          {red.length > 0 && (
            <Group tone="red" title={red.length === 1 ? '1 cuenta puede estar molestando' : `${n(red.length)} cuentas pueden estar molestando`} rows={red} onReview={setReviewing} />
          )}
          {yellow.length > 0 && (
            <Group tone="yellow" title={`${n(yellow.length)} ${yellow.length === 1 ? 'cuenta' : 'cuentas'} para tener en cuenta`} rows={yellow} onReview={setReviewing} />
          )}

          <Card className="mt-4">
            <div className="flex items-center justify-between gap-3">
              <div className="text-[15.5px] font-semibold text-[#5B5B66]">Cuentas nuevas en el límite</div>
              <span className="inline-flex h-[30px] items-center whitespace-nowrap rounded-full bg-[#ECECF1] px-[13px] text-[14.5px] font-semibold text-[#4A4A55]">No parece spam</span>
            </div>
            <p className="mt-2 text-[21px] font-bold leading-snug tracking-[-0.015em]">
              {grey.length === 0 ? 'Ningún miembro llegó al límite en su primera semana' : grey.length === 1 ? '1 miembro llegó al límite en su primera semana' : `${n(grey.length)} miembros llegaron al límite en su primera semana`}
            </p>
            {grey.length > 0 && (
              <p className="mt-1.5 text-[15.5px] leading-[1.42] text-[#3F3F49]">
                Son gente con ganas de usar Hockia.{greyPublishers > 0 ? ` ${greyPublishers === 1 ? '1 es un club o entrenador' : `${n(greyPublishers)} son clubes o entrenadores`} con una oportunidad abierta.` : ''}
              </p>
            )}
            <p className="mt-1.5 text-[15.5px] leading-[1.42] text-[#5B5B66]">El límite de la primera semana se queda en 5 para todos. Protege a los miembros de las cuentas falsas.</p>
          </Card>

          <Card className="mt-4">
            <div className="text-[15.5px] font-semibold text-[#5B5B66]">El límite de hoy</div>
            <p className="mt-1.5 text-[15.5px] text-[#3F3F49]">A cuántas personas nuevas puede escribir cada uno por día. Responder no cuenta.</p>
            <table className="mt-3 w-full text-left text-[16.5px]">
              <thead>
                <tr className="text-[14.5px] text-[#5B5B66]"><th scope="col" className="pb-1.5 font-semibold">Quién</th><th scope="col" className="pb-1.5 text-right font-semibold">Personas por día</th></tr>
              </thead>
              <tbody className="divide-y divide-[#ECECF1] border-t border-[#ECECF1]">
                <tr><td className="py-2.5">Primera semana, todos</td><td className="py-2.5 text-right font-bold tabular-nums">5</td></tr>
                <tr><td className="py-2.5">Después, clubes y entrenadores que buscan</td><td className="py-2.5 text-right font-bold tabular-nums">30</td></tr>
                <tr><td className="py-2.5">Después, el resto</td><td className="py-2.5 text-right font-bold tabular-nums">15</td></tr>
              </tbody>
            </table>
          </Card>

          <p className="mt-[18px] text-[15.5px] leading-[1.45] text-[#5B5B66]">
            Revisar muestra los números y las señales, nunca los mensajes. Se puede marcar que no es spam o bloquear la cuenta, siempre con un motivo. Hockia no bloquea a nadie sola.
          </p>
        </>
      )}

      <DecisionSheet
        open={reviewing !== null}
        title={reviewing ? reviewing.name || 'Cuenta sin nombre' : 'Cuenta'}
        choices={reviewing ? choicesFor(reviewing) : []}
        onClose={(afterFailure) => { setReviewing(null); if (afterFailure) setAttempt((a) => a + 1) }}
        onConfirm={async (choice, reason) => {
          if (!reviewing) return
          if (choice === 'block') { setBlocking({ profileId: reviewing.profile_id }); setReviewing(null); return }
          await markWatchAccount(reviewing.profile_id, choice as 'not_spam' | 'looked', reason)
          setReviewing(null)
          setAttempt((a) => a + 1)
        }}
      >
        {reviewing && (
          <div className="text-[16px] leading-[1.45]">
            <p className="text-[#5B5B66]">{roleLabel(reviewing.role)}</p>
            <p className="mt-2 text-[#3F3F49]">{watchSentence(reviewing)}</p>
            <p className="mt-3">
              <Link to={`/admin/directory?profile=${reviewing.profile_id}`} className="font-semibold text-[#6C2BD9] underline-offset-2 hover:underline">Abrir el perfil</Link>
            </p>
            <p className="mt-2 text-[15px] text-[#5B5B66]">Aquí no se muestran mensajes ni quién bloqueó.</p>
          </div>
        )}
      </DecisionSheet>
      <BlockSheet target={blocking} onClose={(changed) => { setBlocking(null); if (changed) setAttempt((a) => a + 1) }} />
    </div>
  )
}

function Group({ tone, title, rows, onReview }: { tone: 'red' | 'yellow'; title: string; rows: WatchAccount[]; onReview: (row: WatchAccount) => void }) {
  return (
    <Card className="mt-4 first:mt-0">
      <div className="flex items-center gap-3">
        <StatusIcon tone={tone} size={26} />
        <h2 className="text-[19px] font-bold tracking-[-0.01em]">{title}</h2>
      </div>
      <ul className="mt-3 divide-y divide-[#ECECF1] border-t border-[#ECECF1]">
        {rows.map((row) => (
          <li key={row.profile_id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3.5">
            <div className="min-w-0 flex-1 basis-[260px]">
              <div className="text-[17px] font-bold leading-snug">{row.name || 'Cuenta sin nombre'} <span className="font-normal text-[#5B5B66]">({roleLabel(row.role)})</span></div>
              <div className="mt-0.5 text-[15.5px] leading-[1.4] text-[#5B5B66]">{watchSentence(row)}</div>
            </div>
            <button type="button" onClick={() => onReview(row)} aria-label={`Revisar a ${row.name || 'esta cuenta'}`} className="inline-flex h-11 flex-none items-center justify-center rounded-full bg-[#F1EAFD] px-5 text-[15.5px] font-semibold text-[#6C2BD9] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9]">Revisar</button>
          </li>
        ))}
      </ul>
    </Card>
  )
}
