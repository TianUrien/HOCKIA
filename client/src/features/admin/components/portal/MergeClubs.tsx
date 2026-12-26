/** The question before two clubs become one: what moves, what stays, what is lost. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { BottomSheet } from '@/components/ui/BottomSheet'
import { mergeClubs, previewMerge } from '../../api/clubsApi'
import { crestText, leaguesText, lostText, mergeBlock, mergedText, type ClubPair, type MergePlan } from '../../lib/clubPairs'
import { countryName } from '../../lib/people'
import { n } from '../../lib/portal'
import { LINK_BUTTON, PRIMARY_BUTTON, TONAL_BUTTON } from '../../lib/portalStyles'
import { RadioCard } from './PortalFields'

export function MergeClubs({ pair, kept: keptId, onClose, onDone }: { pair: ClubPair; kept: string; onClose: () => void; onDone: (text: string) => void }) {
  const [kept, gone] = pair.a.id === keptId ? [pair.a, pair.b] : [pair.b, pair.a]
  const [plan, setPlan] = useState<MergePlan | null>(null)
  /** Marked at once; the rest follows when the server answers. */
  const [chosen, setChosen] = useState<string | null>(null)
  const asked = useRef(0)
  const [failed, setFailed] = useState(false)
  const [reading, setReading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const read = useCallback(async (place: string | null) => {
    const mine = ++asked.current
    setChosen(place); setReading(true); setFailed(false); setError(null)
    try {
      const next = await previewMerge(kept.id, gone.id, place)
      if (mine === asked.current) setPlan(next)
    } catch { if (mine === asked.current) setFailed(true) } finally { if (mine === asked.current) setReading(false) }
  }, [kept.id, gone.id])
  useEffect(() => { void read(null) }, [read])

  const go = async () => {
    setBusy(true); setError(null)
    try {
      const r = await mergeClubs(kept.id, gone.id, plan!.place)
      if (r.done) onDone(mergedText(kept.name, r.counts!))
      else setError(mergeBlock(r.block))
    } catch { setError('No se pudieron unir. No cambió nada. Prueba otra vez.') } finally { setBusy(false) }
  }
  const leagues = plan && !plan.block ? leaguesText(plan, kept) : null
  const crest = plan && !plan.block ? crestText(plan) : null
  return (
    <BottomSheet open onClose={() => { if (!busy) onClose() }} ariaLabel={`Unir ${kept.name}`} initialFocus="panel">
      <div className="px-6 pb-6 pt-1 text-[#17171C] sm:px-8" data-testid="merge-clubs">
        <h2 className="break-words text-[23px] font-bold leading-tight tracking-[-0.02em]">Unir {kept.name}</h2>
        <p className="mt-1.5 text-[16px] text-[#5B5B66]">{kept.owned ? 'Queda el que tiene cuenta. ' : ''}Todo lo del otro pasa a este.</p>
        {failed ? <p role="alert" className="mt-4 text-[16px]">No se pudo leer qué se mueve. <button type="button" onClick={() => void read(chosen)} className={LINK_BUTTON}>Probar de nuevo</button></p>
          : !plan ? <p role="status" className="py-6 text-[16px] text-[#5B5B66]">Cargando.</p>
            : plan.block ? <p role="alert" className="mt-4 text-[16px]">{mergeBlock(plan.block)}</p> : (
              <>
                <dl className="mt-4 grid grid-cols-3 gap-2 sm:gap-2.5">
                  {([[plan.counts.profiles, 'perfil', 'perfiles'], [plan.counts.careers, 'trayectoria', 'trayectorias'], [plan.counts.opportunities, 'oportunidad', 'oportunidades']] as const).map(([count, one, many]) => (
                    <div key={many} className="flex min-w-0 flex-col-reverse justify-end rounded-2xl bg-[#F6F6F8] px-2.5 py-3 sm:px-4 sm:py-3.5"><dt className="text-[14px] text-[#5B5B66] sm:text-[15.5px]">{count === 1 ? one : many}</dt><dd className="text-[23px] font-bold leading-tight">{n(count)}</dd></div>
                  ))}
                </dl>
                {plan.choose && (
                  <fieldset className="mt-5" disabled={busy}>
                    <legend className="mb-2 text-[16px] font-bold">{plan.choose === 'country' ? '¿Qué país queda?' : '¿Qué región queda?'}</legend>
                    {/* Region names are longer: one under the other on a phone. */}
                    <div className={`grid gap-2.5 sm:grid-cols-2 ${plan.choose === 'country' ? 'grid-cols-2' : 'grid-cols-1'}`}>
                      {[kept, gone].map((c) => <RadioCard key={c.id} name="merge-place" checked={(chosen ?? plan.place) === c.id} disabled={busy} onPick={() => void read(c.id)} title={plan.choose === 'country' ? countryName(c.country) : c.region ?? 'Sin región'} />)}
                    </div>
                  </fieldset>
                )}
                <h3 className="mt-5 text-[16px] font-bold">Ligas</h3>
                {leagues && <p className="mt-1 text-[16px] text-[#5B5B66]">{leagues}</p>}
                {plan.lost.map((l) => <p key={l.name} className="mt-1 text-[16px] font-semibold text-[#B01818]">{lostText(l)}</p>)}
                {plan.account && <p className="mt-1 text-[16px] text-[#5B5B66]">También cambian en el perfil de la cuenta. El club no recibe ningún aviso.</p>}
                {crest && <><h3 className="mt-5 text-[16px] font-bold">Escudo</h3><p className="mt-1 text-[16px] text-[#5B5B66]">{crest}</p></>}
                <p className="mt-5 rounded-2xl bg-[#FFF4D6] px-4 py-3.5 text-[16px] leading-[1.45]">No hay un botón para deshacerlo. Queda guardado qué se movió: si fue un error, ingeniería lo puede volver atrás.</p>
              </>
            )}
        {error && <p role="alert" className="mt-4 text-[16px] font-semibold text-[#B01818]">{error}</p>}
        <div className="mt-5 flex flex-wrap justify-end gap-3">
          <button type="button" disabled={busy} onClick={onClose} className={TONAL_BUTTON}>Cancelar</button>
          <button type="button" disabled={busy || reading || failed || !plan || Boolean(plan.block)} onClick={() => void go()} className={PRIMARY_BUTTON}>{busy ? 'Uniendo' : 'Unir los dos'}</button>
        </div>
      </div>
    </BottomSheet>
  )
}
