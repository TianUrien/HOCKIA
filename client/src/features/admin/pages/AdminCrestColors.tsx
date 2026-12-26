/**
 * Clubes, the colours of the crests: the covers of opportunities use them.
 * Computed here and not in the database, with the same extractor as the app.
 */
import { useState } from 'react'
import { extractCrestColors } from '@/lib/crestColor'
import { getImageUrl } from '@/lib/imageUrl'
import { logger } from '@/lib/logger'
import { listCrestsWithoutColours, saveCrestColours } from '../api/clubsApi'
import { ClubsListPage } from '../components/portal/ClubsListPage'
import { Card } from '../components/portal/PortalParts'
import { some } from '../lib/clubsPage'
import { n } from '../lib/portal'
import { TONAL_BUTTON } from '../lib/portalStyles'
import { useList } from '../lib/useList'

export function AdminCrestColors() {
  const { data, failed, load } = useList(listCrestsWithoutColours)
  const [at, setAt] = useState<number | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const run = async () => {
    if (!data) return
    setNotice(null)
    let saved = 0
    for (const [i, c] of data.entries()) {
      setAt(i + 1)
      try {
        const colours = await extractCrestColors(getImageUrl(c.crest_url, 'avatar-md') ?? c.crest_url)
        if (colours) { await saveCrestColours(c, colours); saved++ }
      } catch (err) { logger.debug('[AdminCrestColors] not saved', err) }
    }
    setAt(null)
    setNotice(`Listo. ${some(saved, 'escudo', 'escudos')} con sus colores.${saved < data.length ? ` En ${n(data.length - saved)} no se pudo.` : ''}`)
    void load()
  }
  return (
    <ClubsListPage title="Colores de los escudos" intro="La portada de cada oportunidad usa los colores del escudo del club. Si no están guardados, cada teléfono los calcula y la portada tarda un momento en tomar el color." notice={notice} error={null} ready={data != null} failed={failed} retry={() => void load()} testId="admin-crest-colours">
      <Card>
        <p className="text-[21px] font-bold tracking-[-0.015em]">{data?.length ? `${some(data.length, 'escudo', 'escudos')} sin sus colores` : 'Todos los escudos tienen sus colores'}</p>
        {Boolean(data?.length) && <button type="button" disabled={at != null} onClick={() => void run()} className={`${TONAL_BUTTON} mt-4`}>{at != null ? `Calculando ${n(at)} de ${n(data!.length)}` : 'Calcular y guardar'}</button>}
      </Card>
    </ClubsListPage>
  )
}
