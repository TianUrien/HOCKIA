/**
 * The block of one account, on its page: why, the internal note, and whether
 * the person was told. From here the email can be written, sent or retried.
 * Shows nothing for an account with nothing to say.
 */
import { useCallback, useEffect, useState } from 'react'
import { getBlockState, sendAccountEmail, setBlockEmail } from '../../api/blockApi'
import { EMPTY_FORM, blockReason, emailFailure, readForm, rule, type BlockForm, type BlockState, type EmailOutcome } from '../../lib/blockReasons'
import { TONAL_BUTTON } from '../../lib/portalStyles'
import { formatAdminDateTime } from '../../utils/formatDate'
import { BlockReasonFields } from './BlockSheet'
import { EmailStatus } from './EmailStatus'
import { PortalSheet, SheetButton } from './PortalSheet'

export function BlockRecord({ profileId, reloadKey = 0 }: { profileId: string; reloadKey?: number }) {
  const [state, setState] = useState<BlockState | 'loading' | 'failed'>('loading')
  /** The answer of a send made here, shown in place of the stored state. */
  const [sent, setSent] = useState<EmailOutcome | null>(null)
  const [writing, setWriting] = useState(false)
  const [form, setForm] = useState<BlockForm>(EMPTY_FORM)
  const [save, setSave] = useState<'idle' | 'busy' | 'failed'>('idle')

  const load = useCallback(() => getBlockState(profileId).then(setState, () => setState('failed')), [profileId])
  useEffect(() => { setState('loading'); setSent(null); setWriting(false); void load() }, [load, reloadKey])

  if (state === 'loading') return null
  if (state === 'failed') return <p className="text-sm text-red-700" role="alert">No se pudo leer el registro del bloqueo. Vuelve a abrir la cuenta.</p>
  const { notice } = state
  if (!notice) return null

  const send = async (kind: 'closed' | 'reopened') => {
    setSent({ state: 'sending' })
    setSent(await sendAccountEmail(profileId, kind))
  }

  if (notice.lifted_at) {
    const outcome = sent ?? { state: notice.reopen_state, error: notice.reopen_error, errorAt: notice.reopen_error_at, at: notice.reopen_sent_at, tried: notice.reopen_attempted_at }
    if (state.blocked || outcome.state === 'none') return null
    return (
      <section className="rounded-2xl border border-[#E6E6EB] bg-white p-4 text-[#17171C]" data-testid="block-record">
        <h4 className="text-[16px] font-bold">Cuenta activa otra vez</h4>
        <p className="mt-0.5 text-[15px] text-[#5B5B66]">Desbloqueada el {formatAdminDateTime(notice.lifted_at)}</p>
        <EmailStatus outcome={outcome} onSend={() => void send('reopened')} />
      </section>
    )
  }

  const reason = blockReason(notice.reason_key)
  const written = Boolean(notice.reason_key && notice.member_text && notice.terms_section)
  const outcome = sent ?? { state: notice.email_state, error: notice.email_error, errorAt: notice.email_error_at, at: notice.email_sent_at, tried: notice.email_attempted_at }
  // It may have left: send the very same text again, which the mail service delivers once.
  const unknown = outcome.state === 'failed' && emailFailure(outcome).kind === 'unknown'
  const read = readForm(form, state.language)
  const openForm = () => {
    setForm(notice.reason_key ? { key: notice.reason_key, text: notice.member_text ?? '', section: String(notice.terms_section ?? '') } : EMPTY_FORM)
    setSave('idle')
    setWriting(true)
  }
  const saveAndSend = async () => {
    if (!form.key || !read.ready || read.section === null) return
    setSave('busy')
    try {
      await setBlockEmail(profileId, form.key, read.section, read.text)
    } catch {
      setSave('failed')
      return
    }
    setSave('idle')
    setWriting(false)
    await send('closed')
    void load()
  }

  return (
    <section className="rounded-2xl border border-[#F3C9C9] bg-[#FFF7F7] p-4 text-[16px] leading-[1.45] text-[#17171C]" data-testid="block-record">
      <h4 className="font-bold text-[#8E1414]">Cuenta bloqueada</h4>
      <p className="mt-0.5 text-[15px] text-[#5B5B66]">El {formatAdminDateTime(notice.blocked_at)}</p>
      <p className="mt-3">{reason ? `${reason.label}. Términos, sección\u00A0${notice.terms_section}.` : 'Sin un motivo de la lista.'}</p>
      {notice.internal_note && (
        <>
          <p className="mt-3 text-[15px] font-bold">Nota interna</p>
          <p className="whitespace-pre-wrap break-words">{notice.internal_note}</p>
        </>
      )}
      {written && (
        <>
          <p className="mt-3 text-[15px] font-bold">{outcome.state === 'sent' ? 'Lo que le enviamos' : 'Lo que va a leer'}</p>
          <p className="break-words" lang={notice.language}>{notice.member_text} {rule(notice.terms_section!, notice.language)}</p>
        </>
      )}
      {state.frozen ? (
        <p className="mt-3 text-[15px] text-[#5B5B66]">Está frenada por edad y ya tiene su propio mensaje.</p>
      ) : (
        <>
          <EmailStatus outcome={outcome} onSend={unknown ? () => void send('closed') : openForm} />
          {outcome.state === 'none' && <button type="button" onClick={openForm} className={`mt-3 ${TONAL_BUTTON}`}>Escribir el email</button>}
        </>
      )}

      <PortalSheet open={writing} title="Avisarle por email" busy={save === 'busy'} onClose={() => setWriting(false)} footer={
        <>
          {save === 'failed' && <p className="mb-3 text-[15.5px] font-semibold leading-snug text-[#B01818]" role="alert">No se pudo guardar. Cierra y mira cómo quedó la cuenta.</p>}
          <SheetButton onClick={() => void saveAndSend()} disabled={!read.ready || save === 'busy'}>{save === 'busy' ? 'Guardando' : 'Enviar el email'}</SheetButton>
        </>
      }>
        <p className="mb-4 rounded-2xl bg-[#FFF6D6] px-4 py-3 text-[15.5px] font-semibold leading-[1.42] text-[#4A3600]">Antes de enviarlo, comprueba que avisarle no ponga en riesgo a nadie ni afecte una denuncia.{form.key === 'minor_risk' && ' Si ya denunciaste, pregunta primero a la autoridad.'}</p>
        {notice.internal_note && (
          <div className="mb-5 text-[16px] leading-[1.45]">
            <p className="font-bold">Nota interna</p>
            <p className="whitespace-pre-wrap break-words text-[#3F3F49]">{notice.internal_note}</p>
          </div>
        )}
        <BlockReasonFields key={String(writing)} startChosen={notice.reason_key !== null} form={form} language={state.language} onChange={setForm} textLabel="Lo que va a leer" />
      </PortalSheet>
    </section>
  )
}
