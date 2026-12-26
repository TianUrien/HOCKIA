/** Clubes, claims nobody has looked at: the odd ones first, the rest together. */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { WorldCrest } from '@/components/world/WorldUi'
import { listOpenClaims, reviewClaims, revokeClaim, setClubOwner } from '../api/clubsApi'
import { ClubsListPage } from '../components/portal/ClubsListPage'
import { Ask } from '../components/portal/PortalFields'
import { Card, Chip, TitledCard } from '../components/portal/PortalParts'
import { LISTS_EXPLAIN, claimNote, ownerBlock, shortDate, splitClaims, type OpenClaim } from '../lib/clubsPage'
import { countryName } from '../lib/people'
import { n } from '../lib/portal'
import { LINK_BUTTON as LINK, PRIMARY_BUTTON, RED_BUTTON, TONAL_BUTTON } from '../lib/portalStyles'
import { useList } from '../lib/useList'

const CHANGED = 'Ese reclamo cambió desde que abriste la página. Mira la lista otra vez.'
const RED = LINK.replace('text-[#6C2BD9]', 'text-[#B01818]')
const GRID = 'gap-x-4 lg:grid-cols-[40px_minmax(0,1.3fr)_minmax(0,1.2fr)_130px_auto]'

export function AdminClubClaims() {
  const { data, failed, load } = useList(listOpenClaims)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  /** The claim whose club may be taken away, or all the rest. */
  const [ask, setAsk] = useState<string | null>(null)
  const { first, rest } = splitClaims(data ?? [])

  const run = async (work: () => Promise<string>) => {
    setBusy(true); setError(null); setNotice(null)
    try { setNotice(await work()) } catch (e) { setError(e instanceof Refused ? e.message : 'No se pudo guardar. Prueba otra vez.') }
    setAsk(null); await load(); setBusy(false)
  }
  const fine = (c: OpenClaim) => run(async () => {
    if (c.pending) {
      const r = await setClubOwner(c.club_id, c.account_id)
      if (!r.done) throw new Refused(ownerBlock(r.block, r.club))
      return `Listo. ${c.account ?? 'La cuenta'} administra ${c.club}.`
    }
    if (await reviewClaims([c.id]) === 0) throw new Refused(CHANGED)
    return `Listo. ${c.club} quedó revisado.`
  })
  const takeAway = (c: OpenClaim) => run(async () => {
    if (!(await revokeClaim(c.id)).done) throw new Refused(CHANGED)
    return `Listo. ${c.club} vuelve a estar sin reclamar.`
  })
  const all = () => run(async () => {
    const done = await reviewClaims(rest.map((c) => c.id))
    return done === 1 ? 'Listo. 1 reclamo quedó revisado.' : `Listo. ${n(done)} reclamos quedaron revisados.`
  })
  const question = (c: OpenClaim) => ask === c.id && (
    <div className="col-span-full pb-3"><Ask text={`¿Quitarle ${c.club} a ${c.account ?? 'esta cuenta'}? El club vuelve a quedar sin reclamar. La cuenta no se borra, y puede elegir otro club. Hockia no le avisa.`} yes="Quitar" busy={busy} onYes={() => void takeAway(c)} onNo={() => setAsk(null)} /></div>
  )
  const say = (c: OpenClaim) => `${c.club}, ${c.account ?? 'cuenta sin nombre'}`

  return (
    <ClubsListPage title="Clubes reclamados, sin revisar" intro="Cuando una cuenta de club elige su lugar en el directorio, Hockia se lo da al momento. Aquí compruebas que sea el club de verdad." notice={notice} error={error} ready={data != null} failed={failed} retry={() => void load()} testId="admin-club-claims">
      {data?.length === 0 && <Card><p className="text-[21px] font-bold tracking-[-0.015em]">No hay reclamos para revisar</p></Card>}
      {first.length > 0 && (
        <TitledCard label="Mirar primero" title={first.length === 1 ? '1 reclamo puede no ser del club' : `${n(first.length)} reclamos pueden no ser del club`} explanation={LISTS_EXPLAIN.claims} chip={<Chip tone="red" against="goal" say={`${n(first.length)} para comprobar`} />}>
          <p className="mt-1.5 text-[16px] text-[#5B5B66]">Abre la cuenta antes de decidir. Un nombre distinto puede ser una sigla, o alguien que no es del club.</p>
          <ul className="mt-2">
            {first.map((c) => (
              <li key={c.id} className="border-t border-[#ECECF1]">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-3 py-4">
                  <WorldCrest src={c.crest} />
                  <div className="min-w-0 flex-1 basis-[220px]"><b className="block break-words text-[17px] leading-snug">{c.club}</b><span className="text-[15.5px] text-[#5B5B66]">{countryName(c.country)}. {c.account ?? 'Una cuenta sin nombre'} lo reclamó el {shortDate(c.at)}. {claimNote(c)}</span></div>
                  <div className="flex flex-wrap gap-2.5">
                    <button type="button" disabled={busy} onClick={() => setAsk(c.id)} aria-label={`Quitar: ${say(c)}`} className={RED_BUTTON}>Quitar</button>
                    <Link to={`/admin/directory?profile=${c.account_id}`} aria-label={`Abrir la cuenta: ${say(c)}`} className={TONAL_BUTTON}>Abrir la cuenta</Link>
                    {!(c.pending && c.hidden) && <button type="button" disabled={busy} onClick={() => void fine(c)} aria-label={`${c.pending ? 'Darle el club' : 'Está bien'}: ${say(c)}`} className={first.length === 1 ? PRIMARY_BUTTON : TONAL_BUTTON}>{c.pending ? 'Darle el club' : 'Está bien'}</button>}
                  </div>
                </div>
                {question(c)}
              </li>
            ))}
          </ul>
        </TitledCard>
      )}
      {rest.length > 0 && (
        <Card>
          {/* On a phone the button comes after what it acts on. */}
          <div className="flex flex-col items-start gap-3 sm:flex-row sm:justify-between">
          <div className="min-w-0">
          <h2 className="flex min-h-[44px] items-center text-[15.5px] font-semibold text-[#5B5B66]">El resto</h2>
          <p className="text-[21px] font-bold leading-snug tracking-[-0.015em]">En {n(rest.length)}, el nombre de la cuenta es igual o parecido</p>
          {rest.some((c) => c.match === 'similar') && <p className="mt-1.5 text-[16px] text-[#5B5B66]">Mira los que dicen "Parecido"{rest.length > 1 ? ' antes de marcarlos todos' : ''}.</p>}
          </div>
          {rest.length > 1 && <button type="button" disabled={busy} onClick={() => setAsk('all')} className={TONAL_BUTTON}>Marcar los {n(rest.length)} como revisados</button>}
          </div>
          {ask === 'all' && <Ask text={`¿Marcar los ${n(rest.length)} como revisados? Las cuentas siguen con su club. Quedan anotados en Cambios.`} yes="Marcarlos" plain busy={busy} onYes={() => void all()} onNo={() => setAsk(null)} />}
          <div className={`${GRID} mt-5 hidden border-b border-[#DEDEE4] pb-2.5 text-[14.5px] font-semibold text-[#5B5B66] lg:grid`} aria-hidden="true"><span className="col-span-2">Club</span><span>Cuenta que lo reclamó</span><span>Desde</span><span className="w-[150px]" /></div>
          <ul>
            {rest.map((c) => (
              <li key={c.id} className={`${GRID} grid grid-cols-[40px_minmax(0,1fr)] items-center gap-y-1.5 border-b border-[#ECECF1] py-3.5 last:border-0`}>
                <WorldCrest src={c.crest} />
                <span className="min-w-0"><b className="block break-words text-[17px] leading-snug">{c.club}</b><span className="text-[15.5px] text-[#5B5B66]">{countryName(c.country)}<span className="lg:hidden">. Desde el {shortDate(c.at)}</span></span></span>
                <span className="col-start-2 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 lg:col-start-auto lg:block">
                  <Link to={`/admin/directory?profile=${c.account_id}`} className="inline-flex min-h-11 items-center break-words text-[16px] underline decoration-[#B8B8C1] underline-offset-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9] lg:min-h-0 lg:pb-1.5">{c.account ?? 'Cuenta sin nombre'}</Link>
                  <span className="lg:block"><Chip tone={c.match === 'same' ? 'green' : 'yellow'} against="goal" say={c.match === 'same' ? 'Igual' : 'Parecido'} /></span>
                </span>
                <span className="hidden text-[16px] lg:block">{shortDate(c.at)}</span>
                <span className="col-start-2 flex gap-5 lg:col-start-auto lg:w-[150px] lg:justify-end">
                  <button type="button" disabled={busy} onClick={() => setAsk(c.id)} aria-label={`Quitar: ${say(c)}`} className={RED}>Quitar</button>
                  <button type="button" disabled={busy} onClick={() => void fine(c)} aria-label={`Está bien: ${say(c)}`} className={LINK}>Está bien</button>
                </span>
                {question(c)}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </ClubsListPage>
  )
}
class Refused extends Error {}
