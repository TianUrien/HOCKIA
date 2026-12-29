/** Clubes, leagues: give a league to several clubs, and correct, add or delete a league or a region. */
import { useEffect, useState, type ReactNode } from 'react'
import { WorldCrest } from '@/components/world/WorldUi'
import { createWorldLeague, createWorldProvince, deleteWorldLeague, deleteWorldProvince, updateWorldLeague, updateWorldProvince } from '../../api/adminApi'
import { assignLeague, clubsToAssign, moveLeague } from '../../api/clubsApi'
import { assignedText, canTake, clubsText, elsewhereText, leaguePlace, placeError, whyInUse, type ClubToAssign, type League, type LeaguesData, type Region } from '../../lib/clubsPage'
import { countryName } from '../../lib/people'
import { n } from '../../lib/portal'
import { FIELD, LINK_BUTTON as LINK, PRIMARY_BUTTON as PRIMARY, TONAL_BUTTON } from '../../lib/portalStyles'
import { Ask, Labelled, Pick, type Option } from './PortalFields'
import { PageState } from './PortalParts'
import { SidePanel } from './SidePanel'

const RED = LINK.replace('text-[#6C2BD9]', 'text-[#B01818]')
interface Common { onClose: () => void; /** Something changed: what to say, and read again. */ onDone: (text: string) => void }
const WHO = [['both', 'Mujeres y hombres'], ['women', 'Solo mujeres'], ['men', 'Solo hombres']] as const

function Footer({ error, busy, yes, disabled, onSave, onClose }: { error: string | null; busy: boolean; yes: string; disabled: boolean; onSave: () => void; onClose: () => void }) {
  return (
    <>
      {error && <p role="alert" className="mb-3 text-[15.5px] font-semibold text-[#B01818]">{error}</p>}
      <div className="flex flex-wrap items-center justify-end gap-3">
        <button type="button" disabled={busy} onClick={onClose} className={TONAL_BUTTON}>Cancelar</button>
        <button type="button" disabled={busy || disabled} onClick={onSave} className={PRIMARY}>{busy ? 'Guardando' : yes}</button>
      </div>
    </>
  )
}

export function AssignPanel({ country, leagues, onClose, onDone }: Common & { country: { id: number; code: string }; leagues: League[] }) {
  const options = leagues.filter((l) => l.country_id === country.id)
  const [clubs, setClubs] = useState<ClubToAssign[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [again, setAgain] = useState(0)
  const [league, setLeague] = useState<League | null>(options.length === 1 ? options[0] : null)
  const [who, setWho] = useState<'both' | 'women' | 'men'>('both')
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    setFailed(false)
    clubsToAssign(country.id).then((c) => { if (live) setClubs(c) }, () => { if (live) setFailed(true) })
    return () => { live = false }
  }, [country.id, again])
  const women = who !== 'men'; const men = who !== 'women'
  const place = league && clubs ? canTake(clubs, league, women, men) : { here: [], nowhere: [], elsewhere: 0 }
  const list = [...place.here, ...place.nowhere]
  const allHere = place.here.every((c) => chosen.has(c.id))
  // Only what is on screen counts: another league or part changes the list.
  const picked = list.filter((c) => chosen.has(c.id)).map((c) => c.id)
  const toggle = (id: string) => setChosen((was) => { const next = new Set(was); if (!next.delete(id)) next.add(id); return next })
  const setAll = (group: ClubToAssign[], on: boolean) => setChosen((was) => { const next = new Set(was); group.forEach((c) => (on ? next.add(c.id) : next.delete(c.id))); return next })
  const rows = (group: ClubToAssign[]) => (
    <ul>
      {group.map((c) => (
        <li key={c.id} className="border-b border-[#ECECF1] last:border-0">
          <label className="flex min-h-[60px] items-center gap-3.5 py-2 text-[16.5px]"><input type="checkbox" checked={chosen.has(c.id)} onChange={() => toggle(c.id)} className="h-5 w-5 flex-none accent-[#6C2BD9]" /><WorldCrest src={c.crest} /><b className="min-w-0 flex-1 break-words">{c.name}</b></label>
        </li>
      ))}
    </ul>
  )
  const save = async () => {
    if (!league) return
    setBusy(true); setError(null)
    try { onDone(assignedText(await assignLeague(league.id, women, men, picked), picked.length, league.name)); onClose() } catch { setError('No se pudo asignar. No cambió nada. Prueba otra vez.'); setBusy(false) }
  }
  return (
    <SidePanel title={`Asignar liga en ${countryName(country.code)}`} onClose={onClose} busy={busy} testId="assign-league" footer={clubs && <Footer error={error} busy={busy} yes={picked.length === 0 ? 'Asignar' : `Asignar a ${clubsText(picked.length)}`} disabled={picked.length === 0} onSave={() => void save()} onClose={onClose} />}>
      {!clubs || failed ? <div className="mt-5"><PageState failed={failed} retry={() => setAgain((a) => a + 1)} /></div> : (
        <>
          <Pick label="Liga" none="Elige una liga" empty="Sin ligas cargadas aquí" value={league?.id ?? null} options={options.map((l) => ({ id: l.id, name: l.region ? `${l.name}, ${l.region}` : l.name }))} onPick={(id) => setLeague(options.find((l) => l.id === id) ?? null)} />
          <fieldset className="mt-5">
            <legend className="mb-1 text-[16px] font-bold">¿Para quién?</legend>
            {WHO.map(([key, label]) => <label key={key} className="flex min-h-11 items-center gap-3 text-[16px]"><input type="radio" name="assign-who" checked={who === key} onChange={() => setWho(key)} className="h-5 w-5 flex-none accent-[#6C2BD9]" />{label}</label>)}
          </fieldset>
          {league && (
            <fieldset className="mt-5 border-t border-[#ECECF1] pt-5">
              <legend className="float-left w-full text-[16px] font-bold">Clubes</legend>
              <p className="clear-both pt-1 text-[16px] text-[#5B5B66]">Solo los que no tienen liga de {who === 'both' ? 'mujeres ni de hombres' : who === 'women' ? 'mujeres' : 'hombres'}.</p>
              {list.length === 0 && <p className="mt-3 text-[16px]">Ningún club de ese lugar la necesita.</p>}
              {place.here.length > 0 && (
                <>
                  {league.region && <h4 className="mt-4 text-[16px] font-bold">En {league.region}</h4>}
                  <button type="button" onClick={() => setAll(place.here, !allHere)} className={LINK}>{allHere ? 'No elegir ninguno' : place.here.length === 1 ? 'Elegirlo' : `Elegir los ${n(place.here.length)}`}</button>
                  {rows(place.here)}
                </>
              )}
              {place.nowhere.length > 0 && (
                <>
                  <h4 className="mt-5 text-[16px] font-bold">Sin región</h4>
                  {/* No button for all of them: most may be from the rest of the country. */}
                  <p className="text-[16px] text-[#5B5B66]">Si eliges uno, queda en {league.region}. Marca solo los que son de ahí.</p>
                  {rows(place.nowhere)}
                </>
              )}
              {place.elsewhere > 0 && <p className="mt-4 text-[15.5px] text-[#5B5B66]">{elsewhereText(place.elsewhere, league)}</p>}
            </fieldset>
          )}
        </>
      )}
    </SidePanel>
  )
}

/** The end of the panel: delete what nobody uses, or say why not. */
function Removal({ what, name, why, busy, onDelete, children }: { what: 'liga' | 'región'; name: string; why: string | null; busy: boolean; onDelete: () => void; children?: ReactNode }) {
  const [ask, setAsk] = useState(false)
  return (
    <div className="mt-7 border-t border-[#ECECF1] pt-6">
      <h3 className="text-[16px] font-bold">¿Hay que sacarla de la lista?</h3>
      {why ? <><p className="mt-1 text-[16px] text-[#5B5B66]">{why}</p>{children}</>
        : ask ? <Ask text={`¿Eliminar ${name}? No la usa nadie. Durante 12 meses puedes recuperarla en Cambios.`} yes="Eliminar" busy={busy} onYes={onDelete} onNo={() => setAsk(false)} />
          : <button type="button" disabled={busy} onClick={() => setAsk(true)} className={RED}>Eliminar la {what}</button>}
    </div>
  )
}

const LEVELS: Option[] = [1, 2, 3, 4, 5].map((id) => ({ id, name: String(id) }))

export function LeaguePanel({ league, startIn, data, countries, onClose, onDone }: Common & { /** Null: add one. */ league: League | null; startIn: number | null; data: LeaguesData; countries: Option[] }) {
  const [name, setName] = useState(league?.name ?? '')
  const [tier, setTier] = useState<number | null>(league?.tier ?? null)
  const [country, setCountry] = useState<number | null>(league?.country_id ?? startIn)
  const [region, setRegion] = useState<number | null>(league?.region_id ?? null)
  const [to, setTo] = useState<number | null>(null)
  const [moving, setMoving] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const why = league ? (league.under > 0 ? 'No se puede eliminar porque hay otra liga por debajo de esta.' : whyInUse('liga', league)) : null
  const run = async (work: () => Promise<string>, fail: (e: unknown) => string) => {
    setBusy(true); setError(null)
    try { onDone(await work()); onClose() } catch (e) { setError(fail(e)); setBusy(false) }
  }
  const save = () => {
    if (!name.trim()) { setError('Escribe el nombre de la liga.'); return }
    if (country == null) { setError('Elige el país.'); return }
    void run(async () => {
      if (league) await updateWorldLeague(league.id, { name, tier, ...(why ? {} : { country_id: country, province_id: region }) })
      else await createWorldLeague({ name, tier, country_id: country, province_id: region })
      return `Listo. ${name.trim()} quedó ${league ? 'corregida' : 'agregada'}.`
    }, placeError)
  }
  const others = league ? data.leagues.filter((l) => l.id !== league.id && l.country_id === league.country_id && l.region_id === league.region_id) : []
  const target = others.find((l) => l.id === to)
  const dirty = !league || name.trim() !== league.name || tier !== league.tier || country !== league.country_id || region !== league.region_id
  return (
    <SidePanel title={league ? league.name : 'Agregar una liga'} onClose={onClose} busy={busy} testId="league-panel" footer={<Footer error={error} busy={busy} yes={league ? 'Guardar' : 'Agregar'} disabled={!dirty} onSave={save} onClose={onClose} />}>
      {league && <p className="mt-1 text-[16px] text-[#5B5B66]">{leaguePlace(league)}. {clubsText(league.clubs)}.</p>}
      <Labelled label="Nombre" note={league ? 'Si lo corriges, cambia también en los perfiles que la muestran.' : undefined}>{(p) => <input {...p} type="text" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} className={FIELD} />}</Labelled>
      <Pick label="Nivel" none="Sin nivel" empty="" value={tier} options={tier != null && tier > 5 ? [...LEVELS, { id: tier, name: String(tier) }] : LEVELS} onPick={setTier} />
      {why ? <p className="mt-5 text-[16px] text-[#5B5B66]">El país y la región se pueden cambiar solo cuando nadie la usa.</p> : (
        <div className="grid gap-x-4 sm:grid-cols-2">
          <Pick label="País" none="Elige un país" empty="Cargando" value={country} options={countries} onPick={(id) => { setCountry(id); setRegion(null) }} />
          <Pick label="Región" none="Todo el país" empty={country == null ? 'Elige primero el país' : 'Sin regiones en este país'} value={region} options={data.regions.filter((r) => r.country_id === country)} onPick={setRegion} />
        </div>
      )}
      {league && (
        <Removal what="liga" name={league.name} why={why} busy={busy} onDelete={() => void run(async () => { await deleteWorldLeague(league.id); return `Listo. ${league.name} se eliminó. Puedes recuperarla en Cambios.` }, () => 'No se pudo eliminar. Puede que ahora alguien la use.')}>
          {league.under === 0 && (others.length === 0 ? <p className="mt-1 text-[16px] text-[#5B5B66]">No hay otra liga en ese lugar para pasarlos.</p> : (
            <>
              <Pick label="Pasar todo a otra liga" none="Elige una liga" empty="" value={to} options={others} onPick={(id) => { setTo(id); setMoving(false) }} />
              {target && (moving
                ? <Ask text={`¿Pasar todo de ${league.name} a ${target.name}? Cambia en los clubes y en los perfiles, en el momento. Después puedes eliminar ${league.name}.`} yes="Pasarlos" plain busy={busy} onNo={() => setMoving(false)} onYes={() => void run(async () => {
                  const r = await moveLeague(league.id, target.id)
                  if (!r.done) throw new Error('not moved')
                  return `Listo. ${clubsText(r.clubs ?? 0)} de ${league.name} ${r.clubs === 1 ? 'pasó' : 'pasaron'} a ${target.name}.`
                }, () => 'No se pudieron pasar. No cambió nada. Prueba otra vez.')} />
                : <button type="button" disabled={busy} onClick={() => setMoving(true)} className={`${TONAL_BUTTON} mt-3`}>Pasar a {target.name}</button>)}
            </>
          ))}
        </Removal>
      )}
    </SidePanel>
  )
}

export function RegionPanel({ region, countries, onClose, onDone }: Common & { region: Region | null; countries: Option[] }) {
  const [name, setName] = useState(region?.name ?? '')
  const [country, setCountry] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (work: () => Promise<string>, fail: (e: unknown) => string) => {
    setBusy(true); setError(null)
    try { onDone(await work()); onClose() } catch (e) { setError(fail(e)); setBusy(false) }
  }
  const save = () => {
    if (!name.trim()) { setError('Escribe el nombre de la región.'); return }
    if (!region && country == null) { setError('Elige el país.'); return }
    void run(async () => {
      if (region) await updateWorldProvince(region.id, { name })
      else await createWorldProvince({ name, country_id: country! })
      return `Listo. ${name.trim()} quedó ${region ? 'corregida' : 'agregada'}.`
    }, placeError)
  }
  return (
    <SidePanel title={region ? region.name : 'Agregar una región'} onClose={onClose} busy={busy} testId="region-panel" footer={<Footer error={error} busy={busy} yes={region ? 'Guardar' : 'Agregar'} disabled={region != null && name.trim() === region.name} onSave={save} onClose={onClose} />}>
      {region && <p className="mt-1 text-[16px] text-[#5B5B66]">{countryName(region.country)}. {clubsText(region.clubs)}.</p>}
      <Labelled label="Nombre">{(p) => <input {...p} type="text" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} className={FIELD} />}</Labelled>
      {!region && <Pick label="País" none="Elige un país" empty="Cargando" value={country} options={countries} onPick={setCountry} />}
      {region && <Removal what="región" name={region.name} why={whyInUse('región', region)} busy={busy} onDelete={() => void run(async () => { await deleteWorldProvince(region.id); return `Listo. ${region.name} se eliminó. Puedes recuperarla en Cambios.` }, () => 'No se pudo eliminar. Puede que ahora alguien la use.')} />}
    </SidePanel>
  )
}
