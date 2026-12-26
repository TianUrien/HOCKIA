/**
 * Clubes: the panel to correct a club or add one. On a phone it fills the
 * screen. The account that runs the club changes at once, on its own; the rest
 * waits for "Guardar".
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { WorldCrest } from '@/components/world/WorldUi'
import { createWorldClub, deleteReplacedCrest, deleteWorldClub, getAllCountries, getWorldLeagues, getWorldProvinces, updateWorldClub } from '../../api/adminApi'
import { crestProblem, dropUnsavedCrest, findClubAccounts, getClub, removeCrestForGood, setClubOwner, similarClubs, uploadCrest } from '../../api/clubsApi'
import { CREST_REASONS, members, ownerBlock, saveError, whyNotDelete, type ClubAccount, type ClubDetail, type CrestNotice, type CrestReason, type SimilarClub } from '../../lib/clubsPage'
import { countryName } from '../../lib/people'
import { FIELD, LINK_BUTTON as LINK, PRIMARY_BUTTON as PRIMARY, SELECT, TONAL_BUTTON } from '../../lib/portalStyles'
import { PageState } from './PortalParts'
import { SidePanel } from './SidePanel'

const RED = LINK.replace('text-[#6C2BD9]', 'text-[#B01818]')

interface Form { name: string; country: number | null; region: number | null; women: number | null; men: number | null }
interface Option { id: number; name: string }
const EMPTY: Form = { name: '', country: null, region: null, women: null, men: null }
const formOf = (c: ClubDetail): Form => ({ name: c.name, country: c.country_id, region: c.region_id, women: c.women_league_id, men: c.men_league_id })

/** The saved choice stays in its list even when the list did not load. */
const withSaved = (options: Option[] | null, id: number | null, name: string | null) => (options == null ? (id == null ? null : [{ id, name: name ?? 'La guardada' }]) : id != null && !options.some((o) => o.id === id) ? [{ id, name: name ?? 'La guardada' }, ...options] : options)

export function ClubPanel({ clubId, onClose, onChanged, onNotice }: { /** Null: add a club. */ clubId: string | null; onClose: () => void; /** The club has to be told that its photo is gone. Closes this panel. */ onNotice: (n: CrestNotice) => void; /** Something was saved: what to say, and read the page again. */ onChanged: (notice: string) => void }) {
  const [id, setId] = useState(clubId)
  const [club, setClub] = useState<ClubDetail | null>(null)
  const [failed, setFailed] = useState(false)
  const [form, setForm] = useState<Form>(EMPTY)
  const [saved, setSaved] = useState<Form>(EMPTY)
  const [file, setFile] = useState<File | null>(null)
  /** The crest to save: an address, null for none. */
  const [crest, setCrest] = useState<string | null>(null)
  const [dropOld, setDropOld] = useState(false)
  const [reason, setReason] = useState<CrestReason | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [ask, setAsk] = useState<'close' | 'delete' | 'owner' | null>(null)
  const [cleared, setCleared] = useState(false)
  const [countries, setCountries] = useState<{ id: number; code: string; name: string }[]>([])
  /** Null: loading. */
  const [regions, setRegions] = useState<Option[] | null>([])
  const [leagues, setLeagues] = useState<Option[] | null>([])
  const [lists, setLists] = useState(true)
  const [similar, setSimilar] = useState<SimilarClub[]>([])
  const pickerRef = useRef<HTMLInputElement>(null)

  const load = useCallback(async (which: string) => {
    setFailed(false)
    try {
      const c = await getClub(which)
      setClub(c); setForm(formOf(c)); setSaved(formOf(c)); setCrest(c.crest); setFile(null); setDropOld(false); setReason(null); setCleared(false)
    } catch { setFailed(true) }
  }, [])
  useEffect(() => { if (id) void load(id) }, [id, load])

  useEffect(() => {
    getAllCountries().then((all) => setCountries(all.map((c) => ({ id: c.id, code: c.code, name: countryName(c.code) })).sort((a, b) => a.name.localeCompare(b.name, 'es'))), () => setLists(false))
  }, [])
  useEffect(() => {
    if (form.country == null) { setRegions([]); return }
    let live = true
    setRegions(null)
    getWorldProvinces(form.country).then((r) => { if (live) setRegions(r) }, () => { if (live) { setRegions([]); setLists(false) } })
    return () => { live = false }
  }, [form.country])
  useEffect(() => {
    if (form.country == null) { setLeagues([]); return }
    let live = true
    setLeagues(null)
    getWorldLeagues(form.country, form.region).then((l) => { if (live) setLeagues(l) }, () => { if (live) { setLeagues([]); setLists(false) } })
    return () => { live = false }
  }, [form.country, form.region])

  // Adding: a club that looks the same may already be there.
  const adding = id == null
  useEffect(() => {
    if (!adding || form.country == null || form.name.trim().length < 3) { setSimilar([]); return }
    let live = true
    const timer = window.setTimeout(() => { similarClubs(form.name.trim(), form.country!).then((s) => { if (live) setSimilar(s) }, () => { if (live) setSimilar([]) }) }, 350)
    return () => { live = false; window.clearTimeout(timer) }
  }, [adding, form.name, form.country])

  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file])
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])
  const shown = preview ?? crest
  const dirty = JSON.stringify(form) !== JSON.stringify(saved) || file != null || crest !== (club?.crest ?? null)
  /** The crest that leaves, and whether it is also the photo of the account. */
  const oldCrest = club?.crest && shown !== club.crest && club.crest.includes('/world-club-logos/') ? club.crest : null

  const close = useCallback(() => { if (dirty) setAsk('close'); else onClose() }, [dirty, onClose])

  const setCountry = (country: number | null) => {
    setCleared(!adding && (form.region != null || form.women != null || form.men != null))
    setForm({ ...form, country, region: null, women: null, men: null })
  }

  const save = async () => {
    if (!form.name.trim()) { setError('Escribe el nombre del club.'); return }
    if (form.country == null) { setError('Elige el país.'); return }
    const forGood = oldCrest != null && dropOld
    if (forGood && club?.crest_use === 'account' && !reason) { setError('Elige por qué borras la imagen.'); return }
    setBusy(true); setError(null)
    let uploaded: string | null = null
    try {
      const fields = { club_name: form.name.trim(), country_id: form.country, province_id: form.region, women_league_id: form.women, men_league_id: form.men }
      if (adding) {
        const created = await createWorldClub(fields)
        if (!file) { onChanged(`Listo. ${fields.club_name} está en el directorio.`); onClose(); return }
        try {
          uploaded = await uploadCrest(created.id, file)
          await updateWorldClub(created.id, { avatar_url: uploaded })
          onChanged(`Listo. ${fields.club_name} está en el directorio.`); onClose()
        } catch {
          // The club exists now: from here on this panel corrects it.
          if (uploaded) void dropUnsavedCrest(uploaded)
          onChanged(`${fields.club_name} está en el directorio, sin escudo.`)
          setId(created.id); setError('El club se agregó, pero el escudo no se pudo subir. Prueba otra vez.')
        }
        return
      }
      if (file) uploaded = await uploadCrest(id, file)
      const next = uploaded ?? crest
      const notice = `Listo. ${fields.club_name} quedó corregido.`
      await updateWorldClub(id, { ...fields, ...(!forGood && next !== club?.crest ? { avatar_url: next } : {}) })
      if (forGood) {
        const partly = async (text: string) => { onChanged(notice); await load(id); setError(text) }
        let result: Awaited<ReturnType<typeof removeCrestForGood>>
        try { result = await removeCrestForGood(id, oldCrest, next, reason) } catch { result = { done: false } }
        if (!result.done) {
          if (uploaded) void dropUnsavedCrest(uploaded)
          await partly('Los datos se guardaron, pero el escudo sigue igual. Prueba otra vez.')
          return
        }
        const deleted = result.delete ? await deleteReplacedCrest(oldCrest) : false
        if (result.notice) { onChanged(deleted ? notice : `${notice} El archivo anterior no se borró: avísale a ingeniería.`); onNotice(result.notice); return }
        if (!deleted) {
          await partly(result.delete ? 'El club se guardó, pero el archivo del escudo anterior no se borró. Avísale a ingeniería.'
            : 'El club se guardó, pero el archivo no se borró: una cuenta lo usa como foto y no sabemos quién lo subió. Escríbele para explicarle el motivo y pedirle que la cambie. Si puede ser de un menor o un delito grave, no le escribas y sigue la guía de casos graves en Seguridad.')
          return
        }
      }
      onChanged(notice); onClose()
    } catch (e) {
      if (uploaded) void dropUnsavedCrest(uploaded)
      setError(saveError(e))
    } finally { setBusy(false) }
  }

  const remove = async () => {
    if (!id || !club) return
    setBusy(true); setError(null)
    try {
      await deleteWorldClub(id)
      onChanged(`Listo. ${club.name} se eliminó. Puedes recuperarlo en Cambios.`); onClose()
    } catch {
      setAsk(null); setError('No se pudo eliminar. Puede que ahora alguien lo use.'); await load(id)
    } finally { setBusy(false) }
  }

  const changeOwner = async (profile: string | null, name: string) => {
    if (!id) return
    setBusy(true); setError(null)
    try {
      const result = await setClubOwner(id, profile)
      if (!result.done) { setError(ownerBlock(result.block, result.club)); return }
      setAsk(null)
      onChanged(profile ? `Listo. ${name} administra el club.` : `Listo. ${name} ya no administra el club.`)
      // What is typed above and not saved yet stays.
      const fresh = await getClub(id)
      setClub(fresh)
    } catch { setError('No se pudo cambiar la cuenta. No cambió nada. Prueba otra vez.') } finally { setBusy(false) }
  }

  const ready = adding || club != null
  const why = club ? whyNotDelete(club) : null
  const noLeagues = form.country == null ? 'Elige primero el país' : 'Sin ligas cargadas aquí'
  const account = club?.crest_use === 'account'
  return (
    <SidePanel title={adding ? 'Agregar un club' : club?.name ?? 'Club'} onClose={close} busy={busy} testId="club-panel" footer={ready && (
      <>
            {error && <p role="alert" className="mb-3 text-[15.5px] font-semibold leading-[1.4] text-[#B01818]">{error}</p>}
            {ask === 'close' ? (
              <Ask text="Hay cambios sin guardar. ¿Salir y perderlos?" yes="Salir sin guardar" busy={busy} onYes={onClose} onNo={() => setAsk(null)} no="Seguir editando" />
            ) : (
              <div className="flex flex-wrap items-center justify-end gap-3">
                {club && <Link to={`/admin/world/changes?club=${club.id}`} className={`${LINK} mr-auto max-sm:hidden`}>Ver cambios de este club</Link>}
                <button type="button" onClick={close} disabled={busy} className={TONAL_BUTTON}>Cancelar</button>
                <button type="button" onClick={() => void save()} disabled={busy || !dirty} className={PRIMARY}>{busy ? 'Guardando' : adding ? 'Agregar' : 'Guardar'}</button>
              </div>
            )}
      </>
    )}>
          {!ready ? <div className="mt-5"><PageState failed={failed} retry={() => { if (id) void load(id) }} /></div> : (
            <>
              <p className="mt-1 text-[16px] text-[#5B5B66]">{club ? (club.members === 0 ? 'Ningún miembro de Hockia juega o entrena aquí.' : `${members(club.members)} de Hockia ${club.members === 1 ? 'juega o entrena' : 'juegan o entrenan'} aquí.`) : 'Aparece en el directorio de World para todos.'}</p>

              <div className="mt-5 flex items-center gap-4">
                <span className={`flex-none rounded-[20px] ${shown ? '' : '[&>*]:bg-[#F1F0F5]'}`}><WorldCrest key={shown ?? 'none'} src={shown} large /></span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                    <button type="button" disabled={busy} onClick={() => pickerRef.current?.click()} className={TONAL_BUTTON}>{shown ? 'Cambiar el escudo' : 'Subir el escudo'}</button>
                    {shown && <button type="button" disabled={busy} onClick={() => { setFile(null); setCrest(null) }} className={LINK} aria-label="Quitar el escudo">Quitar</button>}
                    {!shown && club?.owner?.photo && club.owner.photo !== club.crest && <button type="button" disabled={busy} onClick={() => setCrest(club.owner!.photo)} className={LINK}>Usar la foto de la cuenta</button>}
                  </div>
                  <p className="mt-1 text-[15px] text-[#5B5B66]">{club?.crest && !shown ? 'El club queda sin escudo.' : club?.owner && shown && shown !== club.crest && shown !== club.owner.photo ? `También cambia la foto de la cuenta que lo administra.${account && dropOld ? '' : ' Al club no se le avisa.'}` : 'JPG o PNG, hasta 5 MB. Se ve entero.'}</p>
                </div>
                <input ref={pickerRef} type="file" accept="image/jpeg,image/png" className="hidden" aria-label="Archivo del escudo" onChange={(e) => {
                  const picked = e.target.files?.[0]
                  e.target.value = ''
                  if (!picked) return
                  const problem = crestProblem(picked)
                  setError(problem)
                  if (!problem) setFile(picked)
                }} />
              </div>
              {oldCrest && (
                <>
                  <div className="mt-4 rounded-2xl border border-[#DEDEE4] p-4 text-[16px] leading-[1.4]">
                    <label className="flex items-start gap-3">
                      <input type="checkbox" checked={dropOld} onChange={(e) => { setDropOld(e.target.checked); setReason(null) }} className="mt-0.5 h-5 w-5 flex-none accent-[#6C2BD9]" />
                      <span><b className="block">Borrar ahora el archivo del escudo anterior</b><span className="text-[#5B5B66]">Márcalo si alguien se quejó de esa imagen, si muestra a una persona o si es ofensiva.{account ? '' : ' Si una cuenta todavía la usa como foto, no se borra.'} No se puede deshacer.</span></span>
                    </label>
                    {dropOld && account && (
                      <>
                        <fieldset className="mt-4 border-t border-[#ECECF1] pt-4">
                          <legend className="float-left mb-1 w-full font-bold">¿Por qué la borras?</legend>
                          {CREST_REASONS.map(([key, label]) => (
                            <label key={key} className="clear-both flex min-h-11 items-center gap-3"><input type="radio" name="crest-reason" checked={reason === key} onChange={() => setReason(key)} className="h-5 w-5 flex-none accent-[#6C2BD9]" />{label}</label>
                          ))}
                        </fieldset>
                        <p className="mt-3 border-t border-[#ECECF1] pt-4 text-[#5B5B66]"><b className="text-[#17171C]">{shown ? 'También cambia en la cuenta del club,' : 'También se quita de la cuenta del club,'}</b> que la tiene como foto. Después te damos un texto para avisarle.</p>
                      </>
                    )}
                  </div>
                  <p className="mt-3 text-[15.5px] text-[#5B5B66]">Si puede ser un delito grave, no la borres: sigue la guía de casos graves en Seguridad.</p>
                </>
              )}

              <Labelled label="Nombre" note={adding ? undefined : 'Si lo corriges, cambia también en el perfil y la trayectoria de sus miembros.'}>
                {(p) => <input {...p} type="text" value={form.name} maxLength={120} onChange={(e) => setForm({ ...form, name: e.target.value })} className={FIELD} />}
              </Labelled>
              {similar.length > 0 && (
                <div role="status" className="mt-3 rounded-2xl bg-[#FFF1BF] p-4 text-[15.5px] text-[#4A3500]">
                  <b className="block">{similar.length === 1 ? 'Ya hay un club parecido' : 'Ya hay clubes parecidos'}</b>
                  <ul>{similar.map((s) => <li key={s.id}>{s.name}, {countryName(s.country)}. <button type="button" onClick={() => { setSimilar([]); setId(s.id) }} className="min-h-11 font-semibold underline">Abrirlo<span className="sr-only">: {s.name}</span></button></li>)}</ul>
                </div>
              )}
              <div className="grid gap-x-4 sm:grid-cols-2">
                <Labelled label="País">
                  {(p) => (
                    <select {...p} value={form.country ?? ''} onChange={(e) => setCountry(e.target.value ? Number(e.target.value) : null)} className={SELECT}>
                      <option value="">Elige un país</option>
                      {countries.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  )}
                </Labelled>
                <Pick label="Región" none="Sin región" empty={form.country == null ? 'Elige primero el país' : 'Sin regiones en este país'} value={form.region} options={withSaved(regions, form.region, club?.region ?? null)} onPick={(region) => { setCleared(!adding && (form.women != null || form.men != null)); setForm({ ...form, region, women: null, men: null }) }} />
                {cleared && <p role="status" className="mt-3 rounded-2xl bg-[#FFF1BF] p-4 text-[15.5px] text-[#4A3500] sm:col-span-2">Las ligas eran del lugar anterior y quedaron vacías. Elígelas otra vez antes de guardar.</p>}
                <Pick label="Liga de mujeres" none="Sin liga" empty={noLeagues} value={form.women} options={withSaved(leagues, form.women, club?.women ?? null)} onPick={(women) => setForm({ ...form, women })} />
                <Pick label="Liga de hombres" none="Sin liga" empty={noLeagues} value={form.men} options={withSaved(leagues, form.men, club?.men ?? null)} onPick={(men) => setForm({ ...form, men })} />
              </div>
              {!lists && <p className="mt-3 text-[15.5px] text-[#B01818]">No se pudieron cargar todas las listas. Lo guardado sigue igual.</p>}

              {club && (
                <>
                  <div className="mt-7 border-t border-[#ECECF1] pt-6">
                    <h3 className="text-[16px] font-bold">Cuenta que lo administra</h3>
                    {club.owner ? (
                      <div className="mt-2 flex flex-wrap items-center gap-x-5 rounded-2xl border border-[#D9D9E0] px-4 py-1">
                        <span className="min-w-0 flex-1 break-words py-2 text-[16px]">{club.owner.name ?? 'Cuenta sin nombre'}</span>
                        <Link to={`/admin/directory?profile=${club.owner.id}`} className={LINK}>Abrir</Link>
                        <button type="button" disabled={busy} onClick={() => setAsk('owner')} className={RED}>Quitar</button>
                      </div>
                    ) : <FindAccount club={club.name} busy={busy} onPick={(a) => void changeOwner(a.id, a.name ?? 'Esa cuenta')} />}
                    {ask === 'owner' && club.owner && (
                      <Ask text={`¿Quitarle ${club.name} a ${club.owner.name ?? 'esta cuenta'}? La cuenta sigue en Hockia, sin club en el directorio. Se cambia en el momento.`} yes="Quitar" busy={busy} onYes={() => void changeOwner(null, club.owner?.name ?? 'La cuenta')} onNo={() => setAsk(null)} />
                    )}
                  </div>
                  <div className="mt-6">
                    <h3 className="text-[16px] font-bold">¿Hay que sacarlo de la lista?</h3>
                    {why ? <p className="mt-1 text-[16px] text-[#5B5B66]">{why}</p>
                      : ask === 'delete' ? <Ask text={`¿Eliminar ${club.name}? No lo usa nadie. Durante 12 meses puedes recuperarlo en Cambios.`} yes="Eliminar" busy={busy} onYes={() => void remove()} onNo={() => setAsk(null)} />
                        : <button type="button" disabled={busy} onClick={() => setAsk('delete')} className={RED}>Eliminar el club</button>}
                  </div>
                  <Link to={`/admin/world/changes?club=${club.id}`} className={`${LINK} mt-4 sm:hidden`}>Ver cambios de este club</Link>
                </>
              )}
            </>
          )}
    </SidePanel>
  )
}

function Labelled({ label, note, children }: { label: string; note?: string; children: (p: { id: string; 'aria-describedby'?: string }) => ReactNode }) {
  const id = useId()
  return (
    <div className="mt-5 min-w-0">
      <label htmlFor={id} className="mb-1.5 block text-[16px] font-bold">{label}</label>
      {children({ id, 'aria-describedby': note ? `${id}n` : undefined })}
      {note && <p id={`${id}n`} className="mt-1.5 text-[15px] text-[#5B5B66]">{note}</p>}
    </div>
  )
}

function Pick({ label, none, empty, value, options, onPick }: { label: string; none: string; /** What to say when there is nothing to choose. */ empty: string; value: number | null; options: Option[] | null; onPick: (id: number | null) => void }) {
  return (
    <Labelled label={label}>
      {(p) => (
        <select {...p} disabled={!options?.length} value={value ?? ''} onChange={(e) => onPick(e.target.value ? Number(e.target.value) : null)} className={SELECT}>
          <option value="">{options == null ? 'Cargando' : options.length === 0 ? empty : none}</option>
          {options?.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      )}
    </Labelled>
  )
}

function Ask({ text, yes, no = 'No', plain = false, busy, onYes, onNo }: { text: string; yes: string; no?: string; /** Nothing is lost: not in red. */ plain?: boolean; busy: boolean; onYes: () => void; onNo: () => void }) {
  return (
    <div role="group" aria-label={text} className="mt-2 rounded-2xl bg-[#F6F6F8] p-4">
      <p className="text-[16px] leading-[1.4]">{text}</p>
      <div className="mt-3 flex flex-wrap gap-3">
        <button type="button" disabled={busy} onClick={onYes} className={plain ? PRIMARY : "inline-flex h-11 items-center rounded-full bg-[#B01818] px-5 text-[15.5px] font-semibold text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#B01818] focus-visible:ring-offset-2 disabled:opacity-50"}>{yes}</button>
        <button type="button" disabled={busy} onClick={onNo} className={TONAL_BUTTON}>{no}</button>
      </div>
    </div>
  )
}

/** Finds a club account by its name. One that runs another club cannot be chosen. */
function FindAccount({ club, busy, onPick }: { club: string; busy: boolean; onPick: (a: ClubAccount) => void }) {
  const [text, setText] = useState('')
  const [chosen, setChosen] = useState<ClubAccount | null>(null)
  const [found, setFound] = useState<ClubAccount[] | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (text.trim().length < 2) { setFound(null); setFailed(false); return }
    let live = true
    const timer = window.setTimeout(() => { findClubAccounts(text.trim()).then((f) => { if (live) { setFound(f); setFailed(false) } }, () => { if (live) { setFound(null); setFailed(true) } }) }, 300)
    return () => { live = false; window.clearTimeout(timer) }
  }, [text])
  return (
    <div className="mt-2">
      <p className="mb-2 text-[16px] text-[#5B5B66]">Nadie lo administra.</p>
      <input type="search" value={text} onChange={(e) => { setText(e.target.value); setChosen(null) }} placeholder="Buscar una cuenta de club por su nombre" aria-label="Buscar una cuenta de club por su nombre" className={FIELD} />
      {failed && <p role="alert" className="mt-2 text-[15.5px] text-[#B01818]">No se pudo buscar. Prueba otra vez.</p>}
      {found?.length === 0 && <p role="status" className="mt-2 text-[15.5px] text-[#5B5B66]">No hay cuentas de club con ese nombre.</p>}
      {found && found.length > 0 && (
        <ul className="mt-1">
          {found.map((a) => (
            <li key={a.id} className="flex items-center gap-3 border-b border-[#ECECF1] py-2 last:border-0">
              <WorldCrest src={a.photo} />
              <span className="min-w-0 flex-1 text-[16px]"><b className="block break-words">{a.name ?? 'Cuenta sin nombre'}</b><span className="text-[15px] text-[#5B5B66]">{a.club ? `Ya administra ${a.club}` : a.country ? countryName(a.country) : 'Sin país'}</span></span>
              {!a.club && <button type="button" disabled={busy} onClick={() => setChosen(a)} aria-label={`Dárselo a ${a.name ?? 'esta cuenta'}`} className={LINK}>Dárselo</button>}
            </li>
          ))}
        </ul>
      )}
      {chosen && <Ask text={`¿Darle ${club} a ${chosen.name ?? 'esta cuenta'}? Pasa a administrarlo y toma sus ligas y su región. Se cambia en el momento.`} yes="Dárselo" plain busy={busy} onYes={() => onPick(chosen)} onNo={() => setChosen(null)} />}
    </div>
  )
}
