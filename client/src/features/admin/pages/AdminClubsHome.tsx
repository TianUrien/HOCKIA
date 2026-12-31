/** Clubes: what waits for a decision, missing crests, clubs to invite, and the directory. */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Search } from 'lucide-react'
import { WorldCrest } from '@/components/world/WorldUi'
import { updateWorldClub } from '../api/adminApi'
import { crestProblem, dropUnsavedCrest, getClubsPage, keepCrestColours, listClubs, uploadCrest, type ClubFilters } from '../api/clubsApi'
import { ClubPanel } from '../components/portal/ClubPanel'
import { CrestNoticePanel } from '../components/portal/CrestNoticePanel'
import { GoToSpot } from '../components/portal/GoToSpot'
import { Card, Chip, InfoButton, PageState, TitledCard, Unread, pillLink } from '../components/portal/PortalParts'
import { CLUBS_EXPLAIN as WHY, couldNotRead, crestsCard, headLine, inviteTitle, members, rangeText, todoRows, type ClubRow, type ClubsData, type CrestNotice, type TodoKey } from '../lib/clubsPage'
import { countryName } from '../lib/people'
import { n } from '../lib/portal'
import { FIELD, LINK_BUTTON as LINK, PRIMARY_BUTTON as PRIMARY, SELECT, TONAL_BUTTON } from '../lib/portalStyles'

const PAGE = 25
const ALL: ClubFilters = { search: '', country: null, owned: null, crest: null, invite: false }
const WHERE: Record<Exclude<TodoKey, 'uk' | 'notice'>, string> = { claims: '/admin/world/claims', pairs: '/admin/world/pairs', outside: '/admin/world/accounts' }

export function AdminClubsHome() {
  const [data, setData] = useState<ClubsData | null>(null)
  const [failed, setFailed] = useState(false)
  const [filters, setFilters] = useState<ClubFilters>(ALL)
  /** Undefined: closed. Null: adding. */
  const [open, setOpen] = useState<string | null | undefined>(undefined)
  const [tell, setTell] = useState<CrestNotice | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const directory = useRef<HTMLHeadingElement>(null)

  useEffect(() => { document.title = 'Clubes | Hockia Admin' }, [])
  const load = useCallback(async () => {
    setFailed(false)
    try { setData(await getClubsPage()) } catch { setFailed(true) }
  }, [])
  useEffect(() => { void load() }, [load])

  const changed = (text: string) => { setNotice(text); setVersion((v) => v + 1); void load() }
  const showInDirectory = (f: Partial<ClubFilters>) => {
    setFilters({ ...ALL, ...f })
    directory.current?.focus({ preventScroll: true })
    directory.current?.scrollIntoView?.({ behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })
  }

  return (
    <div className="text-[#17171C]" data-testid="admin-clubs">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div className="min-w-0 flex-1 basis-[320px]">
          <h1 className="text-[28px] font-bold tracking-[-0.02em] sm:text-[32px]">Clubes</h1>
          <p className="mt-1.5 text-[16.5px] text-[#5B5B66]">{data?.head ? headLine(data.head) : 'El directorio de World.'}</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link to="/admin/world/changes" className={TONAL_BUTTON}>Ver cambios</Link>
          <button type="button" onClick={() => setOpen(null)} className={TONAL_BUTTON}>Agregar un club</button>
        </div>
      </div>
      <GoToSpot read={data ? 'ready' : failed ? 'failed' : 'loading'} />
      <p role="status" className={notice ? 'mb-4 rounded-2xl bg-[#F1EAFD] px-5 py-3.5 text-[16px]' : 'sr-only'}>{notice}</p>
      {!data ? <PageState failed={failed} retry={() => void load()} /> : (
        <div className="grid grid-cols-1 gap-[18px]">
          <Waiting d={data} onNotice={setTell} onUk={(country) => showInDirectory({ country })} />
          <div className="grid grid-cols-1 items-start gap-[18px] lg:grid-cols-2">
            <Crests c={data.crests} onOpen={setOpen} onDone={changed} onAll={() => showInDirectory({ crest: false })} />
            <Invite i={data.invite} onAll={() => showInDirectory({ invite: true })} />
          </div>
        </div>
      )}
      <h2 ref={directory} tabIndex={-1} className="mb-3 mt-9 scroll-mt-20 text-[23px] font-bold tracking-[-0.015em] outline-none">Directorio</h2>
      <Directory head={data?.head ?? null} filters={filters} onFilters={setFilters} version={version} onOpen={setOpen} />
      <p className="mt-6 text-[15.5px]"><Link to="/admin/world/colours" className={LINK}>Colores de los escudos</Link></p>
      {open !== undefined && <ClubPanel key={open ?? 'new'} clubId={open} onClose={() => setOpen(undefined)} onChanged={changed} onNotice={(x) => { setOpen(undefined); setTell(x) }} />}
      {tell && <CrestNoticePanel notice={tell} onLater={() => { setTell(null); void load() }} onWritten={(text) => { setTell(null); changed(text) }} />}
    </div>
  )
}

function Waiting({ d, onUk, onNotice }: { d: ClubsData; onNotice: (n: CrestNotice) => void; onUk: (country: number) => void }) {
  const { rows, failed } = todoRows(d)
  return (
    <Card>
      <div className="flex min-h-[44px] items-center gap-3">
        <h2 className="flex-1 text-[15.5px] font-semibold text-[#5B5B66]">Para resolver</h2>
        <InfoButton explanation={WHY.todo} />
      </div>
      {rows.length === 0 && failed.length === 0 && <p className="text-[21px] font-bold tracking-[-0.015em]">Nada espera en el directorio</p>}
      <ul>
        {rows.map((r, i) => {
          const look = i === 0 ? PRIMARY : TONAL_BUTTON
          return (
            <li key={r.notice?.id ?? r.key} className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-[#ECECF1] py-4 last:border-0 last:pb-1">
              <div className="min-w-0 flex-1 basis-[260px]"><p className="text-[18px] font-bold leading-snug">{r.title}</p><p className="text-[16px] text-[#5B5B66]">{r.detail}</p></div>
              {r.late && <Chip tone="red" against="goal" say="Atrasado" />}
              {r.key === 'notice' ? <button type="button" onClick={() => onNotice(r.notice!)} className={look}>{r.action}</button> : r.key === 'uk' ? <button type="button" onClick={() => onUk(d.uk!.country_id)} className={look}>{r.action}</button> : <Link to={WHERE[r.key]} className={look}>{r.action}<span className="sr-only">: {r.title}</span></Link>}
            </li>
          )
        })}
      </ul>
      {failed.length > 0 && <p className="mt-3 text-[16px] text-[#B01818]">{couldNotRead(failed)}</p>}
    </Card>
  )
}

function Row({ r, children }: { r: ClubRow; children: ReactNode }) {
  return (
    <li className="flex items-center gap-3.5 border-b border-[#ECECF1] py-3 last:border-0">
      <WorldCrest src={r.crest} />
      <span className="min-w-0 flex-1"><b className="block break-words text-[17px] leading-snug">{r.name}</b><span className="text-[15.5px] text-[#5B5B66]">{members(r.members)}. {countryName(r.country)}</span></span>
      {children}
    </li>
  )
}

function Crests({ c, onOpen, onDone, onAll }: { c: ClubsData['crests']; onOpen: (id: string) => void; onDone: (text: string) => void; onAll: () => void }) {
  const picker = useRef<HTMLInputElement>(null)
  const target = useRef<ClubRow | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  if (!c) return <Unread label="Escudos" spot="escudos" />
  const card = crestsCard(c)

  const upload = async (file: File) => {
    const club = target.current
    if (!club) return
    const problem = crestProblem(file)
    if (problem) { setError(problem); return }
    setBusy(club.id); setError(null)
    let url: string | null = null
    try {
      url = await uploadCrest(club.id, file)
      await updateWorldClub(club.id, { avatar_url: url })
      void keepCrestColours(club.id, null, url, file)
      onDone(`Listo. ${club.name} ya tiene su escudo. Si te equivocaste, lo deshaces en Cambios.`)
    } catch {
      if (url) void dropUnsavedCrest(url)
      setError(`No se pudo subir el escudo de ${club.name}. Prueba otra vez.`)
    } finally { setBusy(null) }
  }
  return (
    <TitledCard spot="escudos" label="Escudos" title={card.title} explanation={WHY.crests} chip={card.tone && <span className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1"><Chip tone={card.tone} against="goal" short /><span className="text-[15.5px] font-semibold text-[#5B5B66]">Meta: {n(c.goal)}%</span></span>}>
      {card.detail && <p className="mt-1.5 text-[16px] text-[#5B5B66]">{card.detail}</p>}
      {error && <p role="alert" className="mt-3 text-[15.5px] font-semibold text-[#B01818]">{error}</p>}
      <ul className="mt-2">
        {c.rows.map((r) => (
          <Row key={r.id} r={r}>
            {/* With an account, the crest also changes its photo: the panel says so before saving. */}
            <button type="button" disabled={busy != null} onClick={() => { if (r.owned) onOpen(r.id); else { target.current = r; picker.current?.click() } }} aria-label={`Subir el escudo de ${r.name}`} className={LINK}>{busy === r.id ? 'Subiendo' : 'Subir'}</button>
          </Row>
        ))}
      </ul>
      <input ref={picker} type="file" accept="image/jpeg,image/png" className="hidden" aria-label="Archivo del escudo" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f) }} />
      {c.rows.length > 0 && <button type="button" onClick={onAll} className={`${LINK} mt-2`}>Ver todos los que faltan</button>}
    </TitledCard>
  )
}

function Invite({ i, onAll }: { i: ClubsData['invite']; onAll: () => void }) {
  const [copied, setCopied] = useState<{ id: string; ok: boolean } | null>(null)
  if (!i) return <Unread label="Para invitar" />
  const copy = async (r: ClubRow) => {
    try { await navigator.clipboard.writeText(`https://inhockia.com/world/clubs/${r.id}`); setCopied({ id: r.id, ok: true }) } catch { setCopied({ id: r.id, ok: false }) }
  }
  return (
    <TitledCard label="Para invitar" title={inviteTitle(i.n)} explanation={WHY.invite}>
      {i.n > 0 && <p className="mt-1.5 text-[16px] text-[#5B5B66]">Copia el enlace de su página y envíalo al club.</p>}
      <ul className="mt-2">
        {i.rows.map((r) => <Row key={r.id} r={r}><button type="button" onClick={() => void copy(r)} aria-label={`Copiar el enlace de ${r.name}`} className={LINK}>{copied?.id !== r.id ? <>Copiar<span className="max-sm:hidden">&nbsp;enlace</span></> : copied.ok ? 'Copiado' : 'No se copió'}</button></Row>)}
      </ul>
      <p role="status" className="sr-only">{copied ? (copied.ok ? 'Enlace copiado' : 'No se pudo copiar el enlace') : ''}</p>
      {i.n > i.rows.length && <button type="button" onClick={onAll} className={`${LINK} mt-2`}>Ver los {n(i.n)}</button>}
    </TitledCard>
  )
}

const GRID = 'gap-x-4 lg:grid-cols-[40px_minmax(0,1.3fr)_minmax(0,1.4fr)_90px_90px_60px]'
const PICK = `${SELECT} min-h-12 sm:w-auto sm:flex-none`
const bool = (v: string) => (v === '' ? null : v === 'si')
const text = (v: boolean | null) => (v == null ? '' : v ? 'si' : 'no')

function Directory({ head, filters, onFilters, version, onOpen }: { head: ClubsData['head']; filters: ClubFilters; onFilters: (f: ClubFilters) => void; version: number; onOpen: (id: string) => void }) {
  const [typed, setTyped] = useState(filters.search)
  const [offset, setOffset] = useState(0)
  const [page, setPage] = useState<{ total: number; rows: ClubRow[] } | null>(null)
  const [failed, setFailed] = useState(false)
  const [again, setAgain] = useState(0)
  const latest = useRef(filters); latest.current = filters
  useEffect(() => { setTyped(filters.search) }, [filters.search])
  useEffect(() => {
    if (typed === filters.search) return
    const timer = window.setTimeout(() => onFilters({ ...latest.current, search: typed }), 300)
    return () => window.clearTimeout(timer)
  }, [typed, filters.search, onFilters])
  // Other filters start at the first page.
  const asked = JSON.stringify(filters)
  const [shownFor, setShownFor] = useState(asked)
  if (shownFor !== asked) { setShownFor(asked); setOffset(0) }
  useEffect(() => {
    let live = true
    setFailed(false)
    listClubs(JSON.parse(asked) as ClubFilters, PAGE, offset).then((p) => { if (live) setPage(p) }, () => { if (live) setFailed(true) })
    return () => { live = false }
  }, [asked, offset, version, again])

  const countries = (head?.countries ?? []).map((c) => ({ ...c, name: countryName(c.code) })).sort((a, b) => a.name.localeCompare(b.name, 'es'))
  return (
    <Card>
      <div className="flex flex-wrap gap-2.5">
        <span aria-current="page" className="inline-flex h-11 items-center rounded-full bg-[#F1EAFD] px-5 text-[15.5px] font-semibold text-[#6C2BD9]">Clubes{head && <span className="hidden sm:inline">, {n(head.clubs)}</span>}</span>
        {([['leagues', 'Ligas', head?.leagues], ['leagues#regiones', 'Regiones', head?.regions]] as const).map(([page, label, count]) => <Link key={page} to={`/admin/world/${page}`} className="inline-flex h-11 items-center rounded-full border border-[#DEDEE4] px-5 text-[15.5px] font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9]">{label}{count != null && <span className="hidden sm:inline">, {n(count)}</span>}</Link>)}
      </div>
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <span className="relative min-w-0 sm:flex-1 sm:basis-[240px]">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#5B5B66]" aria-hidden="true" />
          <input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Buscar un club" aria-label="Buscar un club" className={`${FIELD} pl-11`} />
        </span>
        <select aria-label="País" value={filters.country ?? ''} onChange={(e) => onFilters({ ...filters, country: e.target.value ? Number(e.target.value) : null })} className={PICK}>
          <option value="">Todos los países</option>
          {countries.map((c) => <option key={c.id} value={c.id}>{c.name}, {n(c.n)}</option>)}
        </select>
        <select aria-label="Reclamado" value={text(filters.owned)} onChange={(e) => onFilters({ ...filters, owned: bool(e.target.value) })} className={PICK}>
          <option value="">Reclamados o no</option><option value="si">Reclamados</option><option value="no">Sin reclamar</option>
        </select>
        <select aria-label="Escudo" value={text(filters.crest)} onChange={(e) => onFilters({ ...filters, crest: bool(e.target.value) })} className={PICK}>
          <option value="">Con y sin escudo</option><option value="si">Con escudo</option><option value="no">Sin escudo</option>
        </select>
      </div>
      {filters.invite && <p className="mt-3 text-[16px]">Solo los clubes para invitar. <button type="button" onClick={() => onFilters(ALL)} className={LINK}>Ver todos</button></p>}

      {failed ? (
        <div className="py-6"><p className="text-[16.5px] font-semibold">No se pudo leer el directorio.</p><button type="button" onClick={() => setAgain((a) => a + 1)} className={pillLink}>Probar de nuevo</button></div>
      ) : !page ? <p role="status" className="py-6 text-[16px] text-[#5B5B66]">Cargando.</p> : (
        <>
          <div className={`${GRID} mt-5 hidden border-b border-[#DEDEE4] pb-2.5 text-[14.5px] font-semibold text-[#5B5B66] lg:grid`} aria-hidden="true"><span className="col-span-2">Club</span><span>Ligas</span><span className="text-right">Miembros</span><span>Reclamado</span><span /></div>
          <ul data-testid="clubs-list">
            {page.rows.map((r) => (
              <li key={r.id} className={`${GRID} grid grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-y-1 border-b border-[#ECECF1] py-3.5`}>
                <WorldCrest src={r.crest} />
                <span className="min-w-0"><b className="block break-words text-[17px] leading-snug">{r.name}</b><span className="text-[15.5px] text-[#5B5B66]">{countryName(r.country)}<span className="lg:hidden">. {members(r.members)}{r.owned ? '. Reclamado' : ''}</span></span></span>
                <span className="col-span-2 col-start-2 row-start-2 text-[15.5px] leading-snug lg:col-span-1 lg:col-start-auto lg:row-start-auto">
                  {r.women && <span className="block">Mujeres: {r.women}</span>}{r.men && <span className="block">Hombres: {r.men}</span>}
                  {!r.women && !r.men && <span className="text-[#5B5B66]">Sin liga cargada</span>}
                </span>
                <b className="hidden text-right text-[17px] lg:block" aria-label={members(r.members)}>{n(r.members)}</b>
                <span className="hidden lg:block">{r.owned ? <Chip tone="green" against="goal" say="Sí" /> : <Chip tone={null} against="goal" empty="No" />}</span>
                <button type="button" onClick={() => onOpen(r.id)} aria-label={`Editar ${r.name}`} className={`${LINK} col-start-3 row-start-1 justify-self-end lg:col-start-auto lg:row-start-auto`}>Editar</button>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 pt-3">
            <p className="flex-1 basis-[220px] text-[16px] text-[#5B5B66]" role="status">{rangeText(offset, page.rows.length, page.total)}</p>
            {offset > 0 && <button type="button" onClick={() => setOffset(Math.max(0, offset - PAGE))} className={LINK}>Anterior</button>}
            {offset + page.rows.length < page.total && <button type="button" onClick={() => setOffset(offset + PAGE)} className={LINK}>Siguiente</button>}
          </div>
        </>
      )}
    </Card>
  )
}
