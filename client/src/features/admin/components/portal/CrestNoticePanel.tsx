/** Clubes: the text to send to a club whose photo Hockia took off. Nothing is sent by itself. */
import { useState } from 'react'
import { crestNoticeWritten } from '../../api/clubsApi'
import { crestNoticeText, type CrestNotice } from '../../lib/clubsPage'
import { LINK_BUTTON, PRIMARY_BUTTON, TONAL_BUTTON } from '../../lib/portalStyles'
import { SidePanel } from './SidePanel'

export function CrestNoticePanel({ notice, onLater, onWritten }: { notice: CrestNotice; onLater: () => void; onWritten: (text: string) => void }) {
  const [language, setLanguage] = useState<'es' | 'en'>(notice.language === 'es' ? 'es' : 'en')
  const [copied, setCopied] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const text = crestNoticeText(notice, language)
  const written = async () => {
    setBusy(true); setError(false)
    try { await crestNoticeWritten(notice.id); onWritten(`Listo. ${notice.club} ya está avisado.`) } catch { setError(true); setBusy(false) }
  }
  return (
    <SidePanel title="Avísale hoy al club" onClose={onLater} busy={busy} testId="crest-notice" footer={(
      <>
        {error && <p role="alert" className="mb-3 text-[15.5px] font-semibold text-[#B01818]">No se pudo marcar. Prueba otra vez.</p>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button type="button" disabled={busy} onClick={onLater} className={LINK_BUTTON}>Lo hago después</button>
          <button type="button" disabled={busy} onClick={() => void written()} className={TONAL_BUTTON}>Ya le escribí</button>
        </div>
      </>
    )}>
      <p className="mt-1.5 text-[16px] text-[#5B5B66]">{notice.replaced ? 'Cambiamos' : 'Quitamos'} la foto de la cuenta de {notice.account ?? notice.club}. Escríbele por el chat de Hockia y luego márcalo aquí.</p>
      <div role="group" aria-label="Idioma del texto" className="mt-5 inline-flex rounded-full bg-[#ECECF1] p-1">
        {([['es', 'Español'], ['en', 'Inglés']] as const).map(([key, label]) => <button key={key} type="button" aria-pressed={language === key} onClick={() => { setLanguage(key); setCopied(null) }} className={`h-11 rounded-full px-5 text-[15.5px] font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9] ${language === key ? 'bg-white shadow-sm' : 'text-[#4A4A55]'}`}>{label}</button>)}
      </div>
      <div lang={language} className="mt-4 rounded-2xl bg-[#F6F6F8] p-5 text-[16.5px] leading-[1.45]">{text.map((p, i) => <p key={p} className={i ? 'mt-3' : ''}>{p}</p>)}</div>
      <div className="mt-4 flex flex-wrap gap-3">
        <button type="button" onClick={() => { navigator.clipboard.writeText(text.join('\n\n')).then(() => setCopied(true), () => setCopied(false)) }} className={PRIMARY_BUTTON}>{copied ? 'Copiado' : 'Copiar el texto'}</button>
        {/* Another tab: this panel stays open to mark it as written. */}
        <a href={`/messages?new=${notice.account_id}`} target="_blank" rel="noopener" className={TONAL_BUTTON}>Abrir el chat</a>
      </div>
      <p role="status" className={copied === false ? 'mt-3 text-[15.5px] text-[#B01818]' : 'sr-only'}>{copied == null ? '' : copied ? 'Texto copiado' : 'No se pudo copiar. Selecciona el texto y cópialo.'}</p>
      <p className="mt-5 text-[16px] text-[#5B5B66]">Nunca digas quién se quejó. Si lo dejas para después, queda en "Para resolver", en Clubes.</p>
    </SidePanel>
  )
}
