/**
 * Seguridad: reviewing one report. Shows what the reporter wrote and where
 * the report points, never a private chat. Opening it is logged by the server.
 */
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { profilePathForRole } from '@/lib/feedPaths'
import { supabase } from '@/lib/supabase'
import { actOnReport, getReportDetail } from '../../api/portalApi'
import { categoryLabel, filesDeletedOn, heldInReport, placeSentence, takedownDetail, roleLabel, type ReportAction, type ReportDetail, type ReportedContent } from '../../lib/safety'
import { BlockSheet, type BlockTarget } from './BlockSheet'
import { DecisionSheet, type Choice } from './DecisionSheet'

type State = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; detail: ReportDetail }

/** Where the reported content can be opened, in a new tab, as a member sees it. */
function contentLink(detail: ReportDetail, content: ReportedContent): { to: string; label: string } | null {
  const comment = detail.content_type.includes('comment')
  if (content.post_id) return { to: `/post/${content.post_id}`, label: comment ? 'Abrir el comentario' : 'Abrir la publicación' }
  if (content.profile_id && content.profile_role) return { to: profilePathForRole(content.profile_role as never, content.profile_id), label: 'Abrir el perfil' }
  return null
}

/** The photo they reported, when the profile shows another one now. It loads only when asked. */
function ReportedPhoto({ path }: { path: string }) {
  const [shown, setShown] = useState<'no' | 'yes' | 'failed'>('no')
  return (
    <div className="mt-4">
      <p>La foto de perfil cambió después de este reporte.</p>
      {shown === 'no' && <button type="button" onClick={() => setShown('yes')} className="min-h-[44px] font-semibold text-[#6C2BD9] underline-offset-2 hover:underline">Ver la foto reportada</button>}
      {shown === 'yes' && <img src={supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl} alt="Foto de perfil reportada" onError={() => setShown('failed')} className="mt-2 max-h-[280px] rounded-2xl object-contain" />}
      {shown === 'failed' && <p className="mt-1 text-[15px] text-[#5B5B66]" role="alert">No se pudo cargar la foto.</p>}
    </div>
  )
}

export function ReportReview({ reportId, onClose, onDone }: { reportId: string | null; onClose: () => void; onDone: () => void }) {
  const [state, setState] = useState<State>({ status: 'loading' })
  const [blocking, setBlocking] = useState<BlockTarget | null>(null)

  useEffect(() => {
    if (!reportId) return
    let live = true
    setState({ status: 'loading' })
    getReportDetail(reportId).then(
      (detail) => { if (live) setState({ status: 'ready', detail }) },
      () => { if (live) setState({ status: 'failed' }) },
    )
    return () => { live = false }
  }, [reportId])

  const detail = state.status === 'ready' ? state.detail : null
  const choices: Choice[] = []
  if (detail && detail.status === 'pending') {
    if (detail.can_block) choices.push({ key: 'block', label: 'Bloquear la cuenta', detail: 'Ya no puede entrar y sus sesiones se cierran.', confirm: 'Seguir', opensScreen: true })
    // While its files are held it is not taken down and nobody opens it (operations.md, "Hold one file").
    if (detail.can_takedown && !detail.held_since) choices.push({ key: 'takedown', label: 'Bajar el contenido', detail: takedownDetail(detail.category, detail.content, detail.content_type), confirm: 'Bajar el contenido' })
    choices.push({ key: 'close', label: 'Cerrar sin hacer nada', detail: 'El reporte queda revisado, sin cambios para nadie.', confirm: 'Cerrar el reporte' })
  }

  return (
    <>
    <DecisionSheet
      open={reportId !== null && blocking === null}
      title={detail ? categoryLabel(detail.category) : 'Reporte'}
      choices={choices}
      onClose={(afterFailure) => (afterFailure ? onDone() : onClose())}
      onConfirm={async (choice, reason) => {
        if (!reportId) return
        if (choice === 'block') {
          if (detail?.target) setBlocking({ profileId: detail.target.id, reportId })
          return
        }
        await actOnReport(reportId, choice as ReportAction, reason)
        onDone()
      }}
    >
      {state.status === 'loading' && <p className="text-[15.5px] text-[#5B5B66]" role="status">Abriendo el reporte.</p>}
      {state.status === 'failed' && <p className="text-[15.5px] font-semibold text-[#B01818]" role="alert">No se pudo abrir el reporte. Cierra y vuelve a intentar.</p>}
      {detail && (
        <div className="text-[16px] leading-[1.45]">
          <p className="text-[#3F3F49]">{placeSentence(detail.place)}</p>

          <div className="mt-4 text-[15px] font-bold">Lo que escribió quien reportó</div>
          <blockquote className="mt-1.5 whitespace-pre-wrap break-words rounded-2xl bg-[#F4F4F7] px-4 py-3 text-[16px]">{detail.words || 'No escribió nada más.'}</blockquote>
          {detail.place === 'chat' && <p className="mt-2 text-[15px] text-[#5B5B66]">El reporte es sobre un chat. Solo ves lo que escribió quien reportó, nunca los mensajes.</p>}
          {detail.reporter_deleted && <p className="mt-2 text-[15px] text-[#5B5B66]">Quien reportó eliminó su cuenta.</p>}

          {detail.content && (() => {
            const content = detail.content
            const link = content.found && !(detail.held_since && content.post_id) ? contentLink(detail, content) : null
            return (
              <>
                <div className="mt-4 text-[15px] font-bold">Lo que reportaron</div>
                {!content.found ? (
                  <p className="mt-1 text-[#3F3F49]">Este contenido ya no existe.</p>
                ) : (
                  <>
                    <blockquote className="mt-1.5 whitespace-pre-wrap break-words rounded-2xl bg-[#F4F4F7] px-4 py-3 text-[16px]">{content.excerpt || 'Sin texto.'}</blockquote>
                    {content.hidden && <p className="mt-2 text-[15px] font-semibold text-[#3F3F49]">Ya está oculto.</p>}
                    <p className="mt-2 text-[15px] text-[#5B5B66]">Las fotos y los videos no se muestran aquí.</p>
                    {link && (
                      <p className="mt-1">
                        <a href={link.to} target="_blank" rel="noreferrer" className="font-semibold text-[#6C2BD9] underline-offset-2 hover:underline">{link.label}</a>
                      </p>
                    )}
                  </>
                )}
              </>
            )
          })()}

          <div className="mt-4 text-[15px] font-bold">Sobre quién</div>
          {detail.target_deleted || !detail.target ? (
            <p className="mt-1 text-[#3F3F49]">Cuenta eliminada.</p>
          ) : (
            <p className="mt-1">
              <Link to={`/admin/directory?profile=${detail.target.id}`} className="font-semibold text-[#6C2BD9] underline-offset-2 hover:underline">
                Abrir el perfil de {detail.target.name || 'esta cuenta'}
              </Link>
              <span className="text-[#5B5B66]"> ({roleLabel(detail.target.role)}{detail.target.blocked ? ', ya bloqueada' : ''}{detail.target.frozen ? ', frenada por edad' : ''})</span>
            </p>
          )}
          {detail.reported_photo && <ReportedPhoto key={detail.id} path={detail.reported_photo} />}
          {detail.place === 'opportunity' && detail.content_id && (
            <p className="mt-2">
              <Link to={`/admin/opportunities/${detail.content_id}`} className="font-semibold text-[#6C2BD9] underline-offset-2 hover:underline">Abrir la oportunidad</Link>
              <span className="text-[#5B5B66]"> Desde ahí puedes quitarla y elegir si avisas a quien la publicó.</span>
            </p>
          )}

          {detail.held_since && detail.held_open !== false && <p className="mt-4 font-semibold">{heldInReport(detail.held_since)}</p>}
          {detail.files_deleted_on && (
            <>
              <p className="mt-4 font-semibold">{filesDeletedOn(detail.files_deleted_on)}</p>
              <p className="mt-1 text-[15px] text-[#3F3F49]">Si la persona te escribió, pide a ingeniería que detenga el borrado antes de ese día.</p>
            </>
          )}
          {detail.status !== 'pending' && (
            <p className="mt-4 rounded-2xl bg-[#F4F4F7] px-4 py-3 text-[15.5px]">
              Este reporte ya se revisó.{detail.admin_note ? ` Motivo: ${detail.admin_note}` : ''}
            </p>
          )}
        </div>
      )}
    </DecisionSheet>
    <BlockSheet target={blocking} onClose={(changed) => { setBlocking(null); if (changed) onDone() }} />
    </>
  )
}
