/** Clubes, club accounts that are not in the directory: check, link or add. */
import { useState, type ReactNode } from 'react'
import { WorldCrest } from '@/components/world/WorldUi'
import { addClubForAccount, listOutsideAccounts, setClubOwner } from '../api/clubsApi'
import { ClubPanel } from '../components/portal/ClubPanel'
import { ClubsListPage } from '../components/portal/ClubsListPage'
import { CrestNoticePanel } from '../components/portal/CrestNoticePanel'
import { Ask } from '../components/portal/PortalFields'
import { Card, Chip, TitledCard } from '../components/portal/PortalParts'
import { SidePanel } from '../components/portal/SidePanel'
import { LISTS_EXPLAIN as WHY, addBlock, ownerBlock, shortDate, type CrestNotice, type OutsideAccount } from '../lib/clubsPage'
import { countryName } from '../lib/people'
import { n } from '../lib/portal'
import { LINK_BUTTON as LINK, PRIMARY_BUTTON, TONAL_BUTTON } from '../lib/portalStyles'
import { useList } from '../lib/useList'

const nameOf = (a: { name: string | null } | null | undefined) => a?.name ?? 'Cuenta sin nombre'

export function AdminClubAccounts() {
  const { data, failed, load } = useList(listOutsideAccounts)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [ask, setAsk] = useState<string | null>(null)
  const [compare, setCompare] = useState<OutsideAccount | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [tell, setTell] = useState<CrestNotice | null>(null)
  const of = (...kinds: OutsideAccount['kind'][]) => (data ?? []).filter((a) => kinds.includes(a.kind))
  const taken = of('taken'); const free = of('free'); const add = of('none', 'similar')

  const run = async (work: () => Promise<{ said: string } | { refused: string }>) => {
    setBusy(true); setError(null); setNotice(null)
    try {
      const r = await work()
      if ('said' in r) setNotice(r.said); else setError(r.refused)
    } catch { setError('No se pudo guardar. No cambió nada. Prueba otra vez.') }
    setAsk(null); await load(); setBusy(false)
  }
  const link = (a: OutsideAccount) => run(async () => {
    const r = await setClubOwner(a.club!.id, a.id)
    return r.done ? { said: `Listo. ${nameOf(a)} administra ${a.club!.name} y aparece en World.` } : { refused: ownerBlock(r.block, r.club) }
  })
  const create = (a: OutsideAccount, apart: boolean) => run(async () => {
    const r = await addClubForAccount(a.id, apart)
    return r.done ? { said: `Listo. ${nameOf(a)} está en el directorio y lo administra su cuenta.` } : { refused: addBlock(r.block) }
  })

  const row = (a: OutsideAccount, note: string, buttons: ReactNode, below?: ReactNode) => (
    <li key={a.id} className="border-b border-[#ECECF1] last:border-0">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 py-3.5">
        <WorldCrest src={a.photo} />
        <div className="min-w-0 flex-1 basis-[200px]"><b className="block break-words text-[17px] leading-snug">{nameOf(a)}</b><span className="text-[15.5px] text-[#5B5B66]">{a.country ? countryName(a.country) : 'Sin país'}. {note}{a.published ? ' Ya publicó oportunidades.' : ''}</span></div>
        <div className="flex flex-wrap gap-2.5">{buttons}</div>
      </div>
      {below && <div className="pb-4">{below}</div>}
    </li>
  )
  const total = data?.length ?? 0
  return (
    <ClubsListPage title="Clubes con cuenta, fuera del directorio" intro={!data ? 'Terminaron su perfil sin elegir su lugar en World.' : total === 1 ? '1 club terminó su perfil sin elegir su lugar. Por eso no aparece en World.' : `${n(total)} clubes terminaron su perfil sin elegir su lugar. Por eso no aparecen en World.`} notice={notice} error={error} ready={data != null} failed={failed} retry={() => void load()} testId="admin-club-accounts">
      {total === 0 && <Card><p className="text-[21px] font-bold tracking-[-0.015em]">Todos los clubes con cuenta están en el directorio</p></Card>}
      {taken.length > 0 && (
        <TitledCard label="Mirar primero" title={taken.length === 1 ? '1 tiene el mismo nombre que un club que ya administra otra cuenta' : `${n(taken.length)} tienen el mismo nombre que un club que ya administra otra cuenta`} explanation={WHY.taken} chip={<Chip tone="red" against="goal" say={`${n(taken.length)} para comprobar`} />}>
          <p className="mt-1.5 text-[16px] text-[#5B5B66]">Puede ser la misma persona con dos cuentas, o alguien que no es del club.</p>
          <ul className="mt-2">{taken.map((a) => row(a, `Otra cuenta ya administra ${a.club!.name}.`, <button type="button" onClick={() => setCompare(a)} aria-label={`Comparar las dos cuentas de ${nameOf(a)}`} className={TONAL_BUTTON}>Comparar las dos cuentas</button>))}</ul>
        </TitledCard>
      )}
      {free.length > 0 && (
        <TitledCard label="Listos para vincular" title={free.length === 1 ? '1 ya tiene su club en la lista, sin reclamar' : `${n(free.length)} ya tienen su club en la lista, sin reclamar`} explanation={WHY.free}>
          <ul className="mt-2">{free.map((a) => row(a, `En la lista: ${a.club!.name}, ${countryName(a.club!.country)}.`, (
            <>
              <button type="button" disabled={busy} onClick={() => setOpen(a.club!.id)} aria-label={`Ver el club ${a.club!.name}`} className={TONAL_BUTTON}>Ver el club</button>
              <button type="button" disabled={busy} onClick={() => setAsk(a.id)} aria-label={`Vincular ${nameOf(a)}`} className={free.length === 1 ? PRIMARY_BUTTON : TONAL_BUTTON}>Vincular</button>
            </>
          ), ask === a.id && <Ask text={`¿Darle ${a.club!.name} a ${nameOf(a)}? Pasa a administrarlo y toma sus ligas y su región. Se cambia en el momento.`} yes="Vincular" plain busy={busy} onYes={() => void link(a)} onNo={() => setAsk(null)} />))}</ul>
        </TitledCard>
      )}
      {add.length > 0 && (
        <TitledCard label="Para agregar" title={add.length === 1 ? '1 no está en la lista' : `${n(add.length)} no están en la lista`} explanation={WHY.add}>
          <p className="mt-1.5 text-[16px] text-[#5B5B66]">Al agregarlos se usan el nombre, el país y la foto de su perfil. Si hay uno parecido, lo miras antes de crear otro.</p>
          <ul className="mt-2">{add.map((a) => (a.kind === 'none' ? row(a, 'Sin un club parecido en su país.', a.country
            ? <button type="button" disabled={busy} onClick={() => setAsk(a.id)} aria-label={`Agregar y vincular ${nameOf(a)}`} className={TONAL_BUTTON}>Agregar y vincular</button> : null,
          ask === a.id && <Ask text={`¿Agregar ${nameOf(a)} en ${countryName(a.country!)}? Aparece en World en el momento, y lo administra esta cuenta.`} yes="Agregar" plain busy={busy} onYes={() => void create(a, false)} onNo={() => setAsk(null)} />)
            : row(a, 'Hay un club parecido: revisa antes.', <button type="button" disabled={busy} aria-expanded={ask === a.id} onClick={() => setAsk(ask === a.id ? null : a.id)} aria-label={`Ver el parecido a ${nameOf(a)}`} className={TONAL_BUTTON}>Ver el parecido</button>,
              ask === a.id && (
                <div role="group" aria-label={`Club parecido a ${nameOf(a)}`} className="rounded-2xl bg-[#F6F6F8] p-4">
                  <div className="flex items-center gap-3"><WorldCrest src={a.club!.crest} /><span className="min-w-0 flex-1 text-[16px]"><b className="block break-words">{a.club!.name}</b><span className="text-[#5B5B66]">{countryName(a.club!.country)}. {a.club!.owner ? `Lo administra ${nameOf(a.club!.owner)}.` : 'Nadie lo administra.'}</span></span></div>
                  <p className="mt-3 text-[16px] font-bold">¿Es el mismo club?</p>
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    {a.club!.owner ? <button type="button" onClick={() => setCompare(a)} className={TONAL_BUTTON}>Sí, comparar las cuentas</button> : <button type="button" disabled={busy} onClick={() => void link(a)} className={PRIMARY_BUTTON}>Sí, vincularlo</button>}
                    {a.country && <button type="button" disabled={busy} onClick={() => void create(a, true)} className={TONAL_BUTTON}>No, agregarlo aparte</button>}
                    <button type="button" onClick={() => setOpen(a.club!.id)} className={LINK}>Ver el club</button>
                  </div>
                </div>
              ))))}</ul>
        </TitledCard>
      )}
      {compare && <Compare a={compare} onClose={() => setCompare(null)} onClub={(id) => { setCompare(null); setOpen(id) }} />}
      {open && <ClubPanel key={open} clubId={open} onClose={() => setOpen(null)} onChanged={(text) => { setNotice(text); void load() }} onNotice={(x) => { setOpen(null); setTell(x) }} />}
      {tell && <CrestNoticePanel notice={tell} onLater={() => setTell(null)} onWritten={(text) => { setTell(null); setNotice(text) }} />}
    </ClubsListPage>
  )
}

function Compare({ a, onClose, onClub }: { a: OutsideAccount; onClose: () => void; onClub: (id: string) => void }) {
  const club = a.club!
  return (
    <SidePanel title="Comparar las dos cuentas" onClose={onClose} testId="compare-accounts">
      <p className="mt-1.5 text-[16px] text-[#5B5B66]">Las dos se llaman casi igual. Solo una administra {club.name}.</p>
      {([['Administra el club', club.owner!, club.owner!.hidden], ['Fuera del directorio', a, false]] as const).map(([label, x, hidden]) => (
        <section key={x.id} className="mt-5 rounded-2xl border border-[#DEDEE4] p-4" aria-label={label}>
          <h3 className="text-[15.5px] font-semibold text-[#5B5B66]">{label}</h3>
          <div className="mt-2 flex items-center gap-3"><WorldCrest src={x.photo} /><b className="min-w-0 flex-1 break-words text-[17px]">{nameOf(x)}</b></div>
          <p className="mt-2 text-[16px]">En Hockia desde el {shortDate(x.since)}. {x.published ? 'Ya publicó oportunidades.' : 'No publicó oportunidades.'}</p>
          <div className="mt-1 flex flex-wrap gap-x-6">
            <a href={`/admin/directory?profile=${x.id}`} target="_blank" rel="noopener" aria-label={`Abrir la cuenta: ${label}`} className={LINK}>Abrir la cuenta</a>
            {hidden ? <span className="flex min-h-11 items-center text-[16px] text-[#5B5B66]">Está bloqueada: no se le puede escribir.</span> : <a href={`/messages?new=${x.id}`} target="_blank" rel="noopener" aria-label={`Abrir el chat: ${label}`} className={LINK}>Abrir el chat</a>}
          </div>
        </section>
      ))}
      <p className="mt-5 text-[16px] leading-[1.45] text-[#5B5B66]">Si es la misma persona, pregúntale con cuál se queda. Si el club es de la otra cuenta, ábrelo, quítaselo a la primera y dáselo.</p>
      <button type="button" onClick={() => onClub(club.id)} className={`${TONAL_BUTTON} mt-4`}>Abrir el club</button>
    </SidePanel>
  )
}
