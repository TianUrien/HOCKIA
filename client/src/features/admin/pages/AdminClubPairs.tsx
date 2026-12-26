/** Clubes, two that look like the same one: choose which stays and merge, or say they are two. */
import { useState } from 'react'
import { WorldCrest } from '@/components/world/WorldUi'
import { getClubPairs, setClubsApart } from '../api/clubsApi'
import { ClubsListPage } from '../components/portal/ClubsListPage'
import { MergeClubs } from '../components/portal/MergeClubs'
import { RadioCard } from '../components/portal/PortalFields'
import { TitledCard } from '../components/portal/PortalParts'
import { PAIRS_EXPLAIN, clubLine, pairKey, pairsIntro, pairsTitle, placeLine, suggested, type ClubPair } from '../lib/clubPairs'
import { LINK_BUTTON as LINK, TONAL_BUTTON } from '../lib/portalStyles'
import { useList } from '../lib/useList'

export function AdminClubPairs() {
  const { data, failed, load } = useList(getClubPairs)
  const [picked, setPicked] = useState<Record<string, string>>({})
  const [merge, setMerge] = useState<{ pair: ClubPair; kept: string } | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  /** Just marked as different: the notice can take it back. */
  const [back, setBack] = useState<ClubPair | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [showApart, setShowApart] = useState(false)
  const pairs = data?.pairs ?? []
  const apart = data?.apart ?? []

  const mark = async (p: ClubPair, different: boolean) => {
    setBusy(true); setError(null); setNotice(null); setBack(null)
    try {
      await setClubsApart(p.a.id, p.b.id, different)
      setNotice(different ? `Listo. ${p.a.name} y ${p.b.name} no se vuelven a comparar.` : `Listo. ${p.a.name} y ${p.b.name} están otra vez en la lista.`)
      setBack(different ? p : null)
      await load()
    } catch { setError('No se pudo guardar. No cambió nada. Prueba otra vez.') } finally { setBusy(false) }
  }

  return (
    <ClubsListPage
      title="Clubes que parecen repetidos" intro={data ? pairsIntro(pairs.length) : pairsIntro(0)} testId="admin-club-pairs"
      notice={notice && <span className="flex flex-col items-start sm:flex-row sm:items-center sm:gap-4"><span>{notice}</span>{back && <button type="button" disabled={busy} onClick={() => void mark(back, false)} className={LINK}>Deshacer</button>}</span>}
      error={error} ready={data != null} failed={failed} retry={() => void load()}
    >
      <TitledCard label="Pares para comparar" title={pairsTitle(pairs)} explanation={PAIRS_EXPLAIN}>
        <ul className="mt-3">
          {pairs.map((p) => {
            const key = pairKey(p)
            const kept = picked[key] ?? suggested(p)
            const both = p.a.owned && p.b.owned
            return (
              <li key={key} className="border-t border-[#ECECF1] py-5">
                {/* Choose first, act after: also for the keyboard. On a wide screen the buttons sit at the top right. */}
                <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
                  <p className="min-w-0 text-[16px] text-[#5B5B66]">{placeLine(p)}</p>
                  <div role="radiogroup" aria-label={`Cuál queda: ${p.a.name} o ${p.b.name}`} className="grid grid-cols-1 gap-3 lg:col-span-2 lg:row-start-2 lg:grid-cols-2">
                    {[p.a, p.b].map((c) => {
                      const other = c === p.a ? p.b : p.a
                      return (
                        <RadioCard key={c.id} name={key} checked={kept === c.id} disabled={both || (other.owned && !c.owned)} onPick={() => setPicked((x) => ({ ...x, [key]: c.id }))} lead={<WorldCrest src={c.crest} />}
                          title={c.name} detail={clubLine(c, p)} note={other.owned && !c.owned ? 'No se puede elegir: el otro tiene cuenta.' : undefined} />
                      )
                    })}
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-x-5 gap-y-1 lg:col-start-2 lg:row-start-1">
                    <button type="button" disabled={busy} onClick={() => void mark(p, true)} aria-label={`No son el mismo: ${p.a.name} y ${p.b.name}`} className={LINK}>No son el mismo</button>
                    <button type="button" disabled={busy || !kept || both} onClick={() => setMerge({ pair: p, kept: kept! })} aria-label={`Unir ${p.a.name} y ${p.b.name}`} className={TONAL_BUTTON}>Unir</button>
                  </div>
                </div>
                {both && <p className="mt-3 text-[16px] text-[#5B5B66]">Los dos tienen cuenta. Quítale el club a una de las dos antes de unirlos.</p>}
              </li>
            )
          })}
        </ul>
        {pairs.length > 0 && <p className="border-t border-[#ECECF1] pt-4 text-[16px] leading-[1.45]"><b>Si tocas Unir:</b> los perfiles, las trayectorias y las oportunidades pasan al club que elegiste, y el otro desaparece. Antes te muestra cuántos se mueven.</p>}
        {apart.length > 0 && (
          <div className="mt-3">
            <button type="button" aria-expanded={showApart} onClick={() => setShowApart((v) => !v)} className={LINK}>{showApart ? 'Ocultar los que marcaste como distintos' : 'Ver los que marcaste como distintos'}</button>
            {showApart && (
              <ul className="mt-1">
                {apart.map((p) => (
                  <li key={pairKey(p)} className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-[#ECECF1] py-3">
                    <p className="min-w-0 flex-1 basis-[220px] text-[16.5px]"><b>{p.a.name}</b> y <b>{p.b.name}</b><span className="block text-[15.5px] text-[#5B5B66]">{placeLine(p)}</span></p>
                    <button type="button" disabled={busy} onClick={() => void mark(p, false)} aria-label={`Volver a comparar: ${p.a.name} y ${p.b.name}`} className={LINK}>Volver a comparar</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </TitledCard>
      {merge && <MergeClubs {...merge} onClose={() => setMerge(null)} onDone={(text) => { setMerge(null); setBack(null); setError(null); setNotice(text); void load() }} />}
    </ClubsListPage>
  )
}
