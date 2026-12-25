/**
 * Bloquear una cuenta: why, whether the person is told now, and what they will
 * read. The block is saved first and the email leaves after it, so an email
 * that fails never undoes the block; the sheet then says what really happened.
 */
import { useEffect, useId, useRef, useState } from 'react'
import { blockAccount, getBlockState, sendAccountEmail } from '../../api/blockApi'
import { BLOCK_REASONS, EMPTY_FORM, OTHER_SECTIONS, blockReason, readForm, rule, type BlockForm, type BlockState, type EmailOutcome, type MemberLanguage } from '../../lib/blockReasons'
import { ChevronDown } from 'lucide-react'
import { FIELD, TONAL_BUTTON } from '../../lib/portalStyles'
import { EmailStatus } from './EmailStatus'
import { PortalSheet, SheetButton } from './PortalSheet'
import { RadioCard } from './RadioCard'

export interface BlockTarget { profileId: string; reportId?: string | null }

/** Reason, section and text. Also used to write an email that is still waiting. */
export function BlockReasonFields({ form, language, onChange, textLabel, startChosen = false }: { form: BlockForm; language: MemberLanguage; onChange: (form: BlockForm) => void; textLabel?: string; startChosen?: boolean }) {
  const name = useId()
  // Once a reason is tapped the list folds into one row, so what the person
  // will read is always in view. With the keyboard the list stays open: the
  // arrows go through the choices one by one.
  const [folded, setFolded] = useState(startChosen)
  const pointer = useRef(false)
  const changeRef = useRef<HTMLButtonElement>(null)
  const reason = blockReason(form.key)
  const { section } = readForm(form, language)
  const choose = (r: (typeof BLOCK_REASONS)[number]) => {
    onChange({ key: r.key, text: r.message?.[language] ?? '', section: '' })
    if (pointer.current) setFolded(true)
    pointer.current = false
  }
  // The tapped choice is gone from the page: keep the focus inside the sheet.
  const wasFolded = useRef(folded)
  useEffect(() => {
    if (folded && !wasFolded.current) changeRef.current?.focus({ preventScroll: true })
    wasFolded.current = folded
  }, [folded])
  return (
    <>
      <div id={name} className="text-[16px] font-bold">¿Por qué?</div>
      {folded && reason ? (
        <div className="mt-1 flex items-center justify-between gap-3">
          <p className="min-w-0 text-[16.5px]">{reason.label}</p>
          <button ref={changeRef} type="button" onClick={() => setFolded(false)} aria-label="Cambiar el motivo" className={TONAL_BUTTON}>Cambiar</button>
        </div>
      ) : (
      <div role="radiogroup" aria-labelledby={name} className="mt-2 grid gap-2" onPointerDown={() => { pointer.current = true }} onKeyDown={() => { pointer.current = false }}>
        {BLOCK_REASONS.map((r) => (
          <RadioCard key={r.key} name={name} value={r.key} checked={form.key === r.key} label={r.label} detail={r.hint}
            onChange={() => choose(r)} />
        ))}
      </div>
      )}
      {textLabel !== undefined && reason && <ReasonText form={form} language={language} onChange={onChange} label={textLabel} section={section} />}
    </>
  )
}

function ReasonText({ form, language, onChange, label, section }: { form: BlockForm; language: MemberLanguage; onChange: (form: BlockForm) => void; label: string; section: number | null }) {
  const id = useId()
  const reason = blockReason(form.key)!
  return (
    <>
      {reason.section === null && (
        <>
          <label htmlFor={`${id}-s`} className="mt-5 block text-[16px] font-bold">Sección de los Términos</label>
          <div className="relative mt-2">
            <select id={`${id}-s`} value={form.section} onChange={(e) => onChange({ ...form, section: e.target.value })} className={`min-h-[52px] appearance-none truncate !pr-11 ${FIELD}`}>
              <option value="">Elige una</option>
              {OTHER_SECTIONS.map(([n, label]) => <option key={n} value={n}>{label} (sección {n})</option>)}
            </select>
            <ChevronDown aria-hidden className="pointer-events-none absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#5B5B66]" />
          </div>
          {form.section === '2' && <p className="mt-1.5 text-[15px] leading-[1.4] text-[#5B5B66]">No es para menores de 18: para eso está el freno por edad.</p>}
        </>
      )}
      <label htmlFor={`${id}-t`} className="mt-5 block text-[16px] font-bold">{label}</label>
      <p className="mt-0.5 text-[15px] leading-[1.4] text-[#5B5B66]">
        Va en {language === 'es' ? 'español' : 'inglés'}, el idioma de la cuenta.{reason.fixed ? ' Este texto no se cambia.' : ' Deja solo lo que pasó, sin decir quién reportó ni cómo se encontró.'}
      </p>
      <textarea id={`${id}-t`} value={reason.fixed ? reason.message![language] : form.text} readOnly={reason.fixed} onChange={(e) => onChange({ ...form, text: e.target.value })}
        maxLength={300} rows={2} lang={language} className={`mt-2 ${FIELD} ${reason.fixed ? '!bg-[#F4F4F7] text-[#3F3F49]' : ''}`} />
      {section !== null && <p className="mt-2 text-[15px] leading-[1.4] text-[#5B5B66]" lang={language}>{rule(section, language)}</p>}
    </>
  )
}

type Load = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; account: BlockState }

export function BlockSheet({ target, onClose }: { target: BlockTarget | null; onClose: (changed: boolean) => void }) {
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [form, setForm] = useState<BlockForm>(EMPTY_FORM)
  const [notify, setNotify] = useState(true)
  const [note, setNote] = useState('')
  const [save, setSave] = useState<'idle' | 'busy' | 'failed'>('idle')
  /** Set once the account is blocked. `null` email: there is none to send now. */
  const [done, setDone] = useState<{ already: boolean; email: EmailOutcome | null } | null>(null)
  const noteId = useId()
  const switchId = useId()
  const profileId = target?.profileId ?? null
  const current = useRef(profileId)
  current.current = profileId

  useEffect(() => {
    if (!profileId) return
    let live = true
    setLoad({ status: 'loading' }); setForm(EMPTY_FORM); setNotify(true); setNote(''); setSave('idle'); setDone(null)
    getBlockState(profileId).then(
      (account) => { if (live) setLoad({ status: 'ready', account }) },
      () => { if (live) setLoad({ status: 'failed' }) },
    )
    return () => { live = false }
  }, [profileId])

  const account = load.status === 'ready' ? load.account : null
  const language = account?.language ?? 'es'
  const reason = blockReason(form.key)
  const read = readForm(form, language)
  const tells = notify && !account?.frozen
  const noteNeeded = !notify && !account?.frozen
  const ready = account !== null && !account.is_self && read.ready && (!noteNeeded || note.trim().length >= 3) && save !== 'busy'

  const change = (next: BlockForm) => {
    if (next.key !== form.key) setNotify(!blockReason(next.key)?.emailOffByDefault)
    setForm(next)
  }

  const send = async (id: string) => {
    setDone((d) => ({ already: d?.already ?? false, email: { state: 'sending' } }))
    const email = await sendAccountEmail(id, 'closed')
    if (current.current === id) setDone((d) => ({ already: d?.already ?? false, email }))
  }

  const block = async () => {
    if (!ready || !target || !form.key || read.section === null) return
    setSave('busy')
    let already: boolean
    try {
      const result = await blockAccount({ profileId: target.profileId, reasonKey: form.key, section: read.section, text: read.text, note: note.trim(), notify: tells, reportId: target.reportId })
      already = result.already_blocked
    } catch {
      setSave('failed')
      return
    }
    setSave('idle')
    setDone({ already, email: null })
    if (tells && !already) await send(target.profileId)
  }

  const sending = done?.email?.state === 'sending'
  const title = done ? 'Cuenta bloqueada' : 'Bloquear cuenta'

  return (
    <PortalSheet
      open={target !== null}
      title={title}
      busy={save === 'busy' || sending}
      onClose={() => onClose(done !== null || save === 'failed')}
      footer={done ? (
        <SheetButton onClick={() => onClose(true)} disabled={sending}>Listo</SheetButton>
      ) : account && !account.is_self ? (
        <>
          {save === 'failed' && <p className="mb-3 text-[15.5px] font-semibold leading-snug text-[#B01818]" role="alert">No pudimos confirmar si se bloqueó. Cierra y mira cómo quedó la cuenta.</p>}
          <SheetButton onClick={() => void block()} disabled={!ready} danger>{save === 'busy' ? 'Bloqueando' : tells ? 'Bloquear y avisar' : 'Bloquear'}</SheetButton>
        </>
      ) : undefined}
    >
      {load.status === 'loading' && <p className="text-[15.5px] text-[#5B5B66]" role="status">Abriendo la cuenta.</p>}
      {load.status === 'failed' && <p className="text-[15.5px] font-semibold text-[#B01818]" role="alert">No se pudo abrir la cuenta. Cierra y vuelve a intentar.</p>}
      {account?.is_self && <p className="text-[16px]">No puedes bloquear tu propia cuenta.</p>}

      {account && done && (
        <div className="text-[16px] leading-[1.45]" data-testid="block-done">
          <p>{done.already ? `${account.name || 'Esta cuenta'} ya estaba bloqueada. Quedó el motivo anterior.` : `${account.name || 'Esta cuenta'} ya no puede entrar y sus sesiones se cerraron.`}</p>
          {done.email && <EmailStatus outcome={done.email} onSend={() => void send(account.id)} />}
          {!done.already && !done.email && !account.frozen && (
            <EmailStatus outcome={{ state: 'pending' }} />
          )}
        </div>
      )}

      {account && !account.is_self && !done && (
        <>
          <p className="mb-5 text-[16px] leading-[1.45] text-[#3F3F49]"><strong className="font-semibold text-[#17171C]">{account.name || 'Cuenta sin nombre'}</strong> ya no podrá entrar y sus sesiones se cerrarán.</p>
          <BlockReasonFields form={form} language={language} onChange={change} textLabel={account.frozen ? undefined : tells ? 'Lo que va a leer' : 'Lo que va a leer cuando le avises'} />

          {reason && (account.frozen ? (
            <p className="mt-5 rounded-2xl bg-[#F4F4F7] px-4 py-3 text-[15.5px] leading-[1.42]">Esta cuenta está frenada por edad y ya tiene su propio mensaje. Este email no se envía.</p>
          ) : (
            <>
              <div className="mt-5 flex min-h-11 items-center justify-between gap-4">
                <span id={switchId} className="text-[16px] font-bold">Avisarle por email</span>
                <button type="button" role="switch" aria-checked={notify} aria-labelledby={switchId} onClick={() => setNotify((v) => !v)}
                  className={`relative h-8 w-[52px] flex-none rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9] focus-visible:ring-offset-2 before:absolute before:-inset-y-1.5 before:inset-x-0 before:content-[''] ${notify ? 'bg-[#6C2BD9]' : 'bg-[#8A8A96]'}`}>
                  <span className={`absolute left-[3px] top-[3px] h-[26px] w-[26px] rounded-full bg-white shadow transition-transform motion-reduce:transition-none ${notify ? 'translate-x-5' : ''}`} />
                </button>
              </div>
              {!notify && (
                <div className="mt-1 rounded-2xl bg-[#FFF6D6] px-4 py-3 text-[15.5px] leading-[1.42] text-[#4A3600]">
                  <p className="font-semibold">{reason.emailOffByDefault ? 'Avisarle puede poner en riesgo a alguien. Puedes enviarlo más tarde.' : 'Solo se deja para después si avisarle pondría en riesgo a alguien.'}</p>
                  <p className="mt-1">Queda en “Conviene mirar” hasta que se le avise.</p>
                </div>
              )}
            </>
          ))}

          {reason && (
            <>
              <label htmlFor={noteId} className="mt-5 block text-[16px] font-bold">{noteNeeded ? 'Nota interna' : 'Nota interna (opcional)'}</label>
              <p className="mt-0.5 text-[15px] text-[#5B5B66]">{noteNeeded ? 'Explica a quién pondría en riesgo. Solo la ve el equipo.' : 'Solo la ve el equipo.'}</p>
              <textarea id={noteId} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={3} required={noteNeeded} className={`mt-2 ${FIELD}`} />
            </>
          )}
        </>
      )}
    </PortalSheet>
  )
}
