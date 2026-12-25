/**
 * New admin portal: the sheet where a decision is taken. Nothing is
 * preselected, a reason is always required, and the button names the action
 * once one is chosen. Used for a report and for an account worth a look.
 */
import { useEffect, useId, useState, type ReactNode } from 'react'
import { BottomSheet } from '@/components/ui/BottomSheet'

export interface Choice { key: string; label: string; detail?: string; confirm: string; danger?: boolean }

interface Props {
  open: boolean
  title: string
  children: ReactNode
  choices: Choice[]
  /** Runs the choice. Throws when it could not be done. */
  onConfirm: (choice: string, reason: string) => Promise<void>
  /** `afterFailure`: a save may have reached the server; the caller reads again. */
  onClose: (afterFailure: boolean) => void
}

export function DecisionSheet({ open, title, children, choices, onConfirm, onClose }: Props) {
  const [choice, setChoice] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const reasonId = useId()
  const groupId = useId()

  // A sheet opened for another item starts empty.
  useEffect(() => { if (open) { setChoice(null); setReason(''); setState('idle') } }, [open, title])

  const chosen = choices.find((c) => c.key === choice) ?? null
  const ready = chosen !== null && reason.trim().length >= 3 && state !== 'busy'

  const confirm = async () => {
    if (!chosen || !ready) return
    setState('busy')
    try {
      await onConfirm(chosen.key, reason.trim())
    } catch {
      setState('failed')
    }
  }

  return (
    <BottomSheet open={open} onClose={() => { if (state !== 'busy') onClose(state === 'failed') }} ariaLabel={title} initialFocus="panel">
      <div className="px-6 pb-5 pt-1 text-[#17171C] sm:px-7">
        <div className="flex items-start gap-3">
          <h3 className="flex-1 text-[22px] font-bold leading-tight tracking-[-0.01em]">{title}</h3>
          <button type="button" onClick={() => onClose(state === 'failed')} disabled={state === 'busy'} aria-label="Cerrar" className="-mr-2 -mt-2 flex h-11 w-11 flex-none items-center justify-center rounded-full text-[#3F3F49] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9]">
            <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>

        <div className="mt-2">{children}</div>

        {choices.length > 0 && (
          <>
            <div id={groupId} className="mt-5 text-[16px] font-bold">Qué haces</div>
            <div role="radiogroup" aria-labelledby={groupId} className="mt-2 grid gap-2">
              {choices.map((c) => (
                <label key={c.key} className={`flex min-h-[52px] cursor-pointer items-start gap-3 rounded-2xl border px-4 py-3 ${choice === c.key ? 'border-[#6C2BD9] bg-[#F6F1FE]' : 'border-[#E6E6EB] bg-white'}`}>
                  <input type="radio" name={groupId} value={c.key} checked={choice === c.key} onChange={() => setChoice(c.key)} className="mt-1 h-[18px] w-[18px] flex-none accent-[#6C2BD9]" />
                  <span className="min-w-0">
                    <span className="block text-[16.5px] font-semibold leading-snug">{c.label}</span>
                    {c.detail && <span className="mt-0.5 block text-[15px] leading-[1.4] text-[#5B5B66]">{c.detail}</span>}
                  </span>
                </label>
              ))}
            </div>

            <label htmlFor={reasonId} className="mt-4 block text-[16px] font-bold">Motivo</label>
            <p className="mt-0.5 text-[15px] text-[#5B5B66]">Queda guardado con la decisión.</p>
            <textarea
              id={reasonId}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
              rows={3}
              className="mt-2 block w-full resize-none rounded-2xl border border-[#D9D9E0] bg-white px-4 py-3 text-base leading-[1.4] focus:outline-none focus-visible:border-[#6C2BD9] focus-visible:ring-2 focus-visible:ring-[#6C2BD9]"
            />

            {/* Pinned to the bottom of the sheet, so the action and a failure are always in sight. */}
            <div className="sticky bottom-0 -mx-6 mt-4 bg-white px-6 pb-1 pt-3 sm:-mx-7 sm:px-7">
            {/* The connection can drop after the server saved: never say "nothing changed". */}
            {state === 'failed' && <p className="mb-3 text-[15.5px] font-semibold leading-snug text-[#B01818]" role="alert">No pudimos confirmar si se guardó. Cierra y mira si sigue en la lista.</p>}
            <button
              type="button"
              onClick={() => void confirm()}
              disabled={!ready}
              className={`inline-flex h-[52px] w-full items-center justify-center rounded-full px-6 text-[16.5px] font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${
                !ready ? 'bg-[#ECECF1] text-[#8A8A96]' : chosen?.danger ? 'bg-[#B01818] text-white focus-visible:ring-[#B01818]' : 'bg-[#6C2BD9] text-white focus-visible:ring-[#6C2BD9]'
              }`}
            >
              {state === 'busy' ? 'Guardando' : chosen ? chosen.confirm : 'Confirmar'}
            </button>
            </div>
          </>
        )}
      </div>
    </BottomSheet>
  )
}
