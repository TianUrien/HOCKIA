/** Clubes > Cambios: what was corrected in the directory, and taking it back. */
import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { MapPin, Trophy } from 'lucide-react'
import { crestInUse, deleteReplacedCrest } from '../api/adminApi'
import { getDirectoryChanges, undoDirectoryChange } from '../api/portalApi'
import { blockText, changeLines, changeTitle, whoAndWhen, type DirectoryChange, type DirectoryChanges } from '../lib/clubs'
import { n } from '../lib/portal'
import { WorldCrest } from '@/components/world/WorldUi'
import { Ask } from '../components/portal/PortalFields'
import { Card, PageState, pillLink } from '../components/portal/PortalParts'

const PAGE = 25
const NO_CLUB = '00000000-0000-0000-0000-000000000000'
const COLUMNS = 'gap-x-4 lg:grid-cols-[44px_minmax(0,1.2fr)_minmax(0,1.2fr)_minmax(0,1fr)_150px]'
const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** One list, newest first. A change made meanwhile moves the pages, so each row counts once. */
function join(parts: DirectoryChanges[]): DirectoryChanges {
  const rows = new Map(parts.flatMap((p) => p.rows).map((r) => [r.id, r]))
  return { total: parts[parts.length - 1].total, rows: [...rows.values()].sort((a, b) => b.id - a.id) }
}

export function AdminClubChanges() {
  const [params] = useSearchParams()
  const asked = params.get('club')
  const club = asked && UUID_RE.test(asked) ? asked : null
  const [data, setData] = useState<DirectoryChanges | null>(null)
  const [failed, setFailed] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [busy, setBusy] = useState<number | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => { document.title = 'Cambios | Hockia Admin' }, [])
  // Reads again as many as are on screen. The server gives 100 at most each time.
  const load = useCallback(async (shown = PAGE) => {
    setFailed(false)
    try {
      const parts = await Promise.all(Array.from({ length: Math.ceil(shown / 100) }, (_, i) => getDirectoryChanges(club, Math.min(shown - i * 100, 100), i * 100)))
      setData(join(parts))
    } catch { setFailed(true) }
  }, [club])
  useEffect(() => { void load() }, [load])

  const more = async () => {
    if (!data) return
    setLoadingMore(true); setFailed(false)
    try { setData(join([data, await getDirectoryChanges(club, PAGE, data.rows.length)])) } catch { setFailed(true) } finally { setLoadingMore(false) }
  }

  const undo = async (c: DirectoryChange) => {
    setBusy(c.id); setNotice(null)
    try {
      const result = await undoDirectoryChange(c.id)
      setNotice(result.done ? `Listo. ${c.name} volvió a como estaba.` : `No se deshizo. ${blockText(result.block ?? null) ?? 'Vuelve a cargar la página'}.`)
      await load(Math.max(PAGE, data?.rows.length ?? 0))
    } catch {
      setNotice('No se pudo deshacer. No cambió nada. Prueba otra vez.')
    } finally { setBusy(null) }
  }

  /** Legal, 2026-12-26: after a complaint the unused crest does not wait 12 months. */
  const dropCrest = async (c: DirectoryChange) => {
    setBusy(c.id); setNotice(null)
    try {
      // Somebody may have taken it since the page was read, the club that stayed
      // too: no club is left out of the question.
      if (await crestInUse(c.spare_crest!, NO_CLUB)) { setNotice('No se borró: ahora alguien lo usa.'); return }
      if (!(await deleteReplacedCrest(c.spare_crest!))) throw new Error('not deleted')
      setNotice(`Listo. El escudo que tenía ${c.name} se borró.`)
      await load(Math.max(PAGE, data?.rows.length ?? 0))
    } catch { setNotice('No se pudo borrar el escudo. Prueba otra vez.') } finally { setBusy(null) }
  }

  return (
    <div className="text-[#17171C]" data-testid="admin-club-changes">
      <Link to="/admin/world" className="mb-3 inline-flex min-h-11 items-center text-[16px] font-semibold text-[#6C2BD9] hover:underline">‹ Clubes</Link>
      <h1 className="text-[28px] font-bold tracking-[-0.02em] sm:text-[32px]">Cambios</h1>
      <p className="mb-6 mt-1.5 text-[16.5px] text-[#5B5B66]">Todo lo que se corrige en el directorio queda anotado. Si te equivocas, lo deshaces aquí.</p>
      <p role="status" className={notice ? 'mb-4 rounded-2xl bg-[#F1EAFD] px-5 py-3.5 text-[16px]' : 'sr-only'}>{notice}</p>
      {!data ? <PageState failed={failed} retry={() => void load()} /> : (
        <Card>
          <h2 className="text-[15.5px] font-semibold text-[#5B5B66]">{club ? `Cambios de ${data.rows[0]?.name ?? 'este club'}` : 'Últimos cambios'}</h2>
          {failed && <p className="mt-3 text-[16px] text-[#B91C1C]">No se pudo actualizar la lista.</p>}
          {data.rows.length === 0 ? <p className="py-6 text-[16.5px]">Todavía no hay cambios anotados.</p> : (
            <>
            <div className={`${COLUMNS} hidden border-b border-[#DEDEE4] pb-2.5 pt-3 text-[14.5px] font-semibold text-[#5B5B66] lg:grid`} aria-hidden="true"><span className="col-span-2">Qué</span><span>Antes y después</span><span>Quién y cuándo</span></div>
            <ul>{data.rows.map((c) => <Change key={c.id} c={c} busy={busy != null} onUndo={() => void undo(c)} onDropCrest={() => void dropCrest(c)} />)}</ul>
            </>
          )}
          {data.total > data.rows.length && <button type="button" disabled={loadingMore} onClick={() => void more()} className={`${pillLink} disabled:opacity-50`}>Ver más</button>}
          <p className="mt-4 border-t border-[#ECECF1] pt-4 text-[16px] leading-[1.45]"><b>Se guardan 12 meses.</b>{data.total > 0 && ` Hay ${data.total === 1 ? '1 cambio' : `${n(data.total)} cambios`}.`}</p>
        </Card>
      )}
    </div>
  )
}

function Change({ c, busy, onUndo, onDropCrest }: { c: DirectoryChange; busy: boolean; onUndo: () => void; onDropCrest: () => void }) {
  const [asking, setAsking] = useState(false)
  const lines = changeLines(c)
  const why = blockText(c.block)
  // A club that went: its own crest, the one that can be deleted. Never the one of the club that stayed.
  const crest = c.merged_into ? c.spare_crest ?? null : c.crest
  const Mark = c.kind === 'league' ? Trophy : MapPin
  return (
    <li className={`${COLUMNS} grid grid-cols-[44px_minmax(0,1fr)] items-center gap-y-2 border-b border-[#ECECF1] py-4 last:border-0`}>
      {c.kind === 'club' || c.kind === 'claim'
        ? <WorldCrest key={crest ?? 'none'} src={crest} />
        : <span className="flex h-10 w-10 items-center justify-center rounded-[10px] bg-surface-muted text-ink-2" aria-hidden="true"><Mark className="h-5 w-5" strokeWidth={1.5} /></span>}
      <div className="min-w-0">
        <p className="break-words text-[16.5px] font-bold">{c.name}</p>
        <p className="text-[15px] text-[#5B5B66]">{changeTitle(c)}</p>
      </div>
      <div className="col-start-2 grid min-w-0 gap-2.5 text-[16px] lg:col-start-auto">
        {c.action === 'deleted' && <p className="text-[#5B5B66]">{c.merged_into ? 'Todo lo suyo pasó al otro club' : 'No lo usaba nadie'}</p>}
        {lines.map((l) => (
          <p key={l.label} className="break-words">
            {lines.length > 1 && <span className="block text-[14.5px] text-[#5B5B66]">{l.label}</span>}
            <span className="block text-[#5B5B66]"><span className="sr-only">Antes: </span>{l.before}</span>
            <b className="block"><span className="sr-only">Después: </span>{l.after}</b>
          </p>
        ))}
      </div>
      <p className="col-start-2 text-[15.5px] lg:col-start-auto">{whoAndWhen(c)}</p>
      <div className="col-start-2 lg:col-start-auto lg:text-right">
        {c.block == null
          ? <button type="button" disabled={busy} onClick={onUndo} aria-label={`${c.action === 'deleted' ? 'Recuperar' : 'Deshacer'}: ${c.name}, ${changeTitle(c)}`} className="min-h-11 text-[16px] font-semibold text-[#6C2BD9] hover:underline disabled:opacity-50">{c.action === 'deleted' ? 'Recuperar' : 'Deshacer'}</button>
          : why && <span className="text-[15px] text-[#5B5B66]">{why}</span>}
        {c.spare_crest && !asking && <button type="button" disabled={busy} onClick={() => setAsking(true)} aria-label={`Borrar el escudo que tenía ${c.name}`} className="block min-h-11 whitespace-nowrap text-left text-[16px] font-semibold text-[#6C2BD9] hover:underline disabled:opacity-50 lg:ml-auto lg:text-right">Borrar su escudo</button>}
      </div>
      {c.merged_from && c.block == null && <p className="col-start-2 text-[15px] leading-snug text-[#5B5B66] lg:col-span-4 lg:col-start-2 lg:text-right">Vuelven solo estos datos. Los perfiles se quedan en este club.</p>}
      {c.spare_crest && asking && (
        <div className="col-start-2 lg:col-span-4 lg:col-start-2">
          <Ask text="El escudo que quedó sin usar se guarda 12 meses. Bórralo ahora si alguien se quejó, si muestra a una persona o si puede resultar ofensivo. No se puede recuperar. Si puede ser un delito grave, no lo borres: sigue la guía de casos graves." lead={<WorldCrest src={crest} />} yes="Borrar el escudo" no="Dejarlo" busy={busy} onYes={onDropCrest} onNo={() => setAsking(false)} />
        </div>
      )}
    </li>
  )
}
