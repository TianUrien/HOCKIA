/**
 * New admin portal: the sheet where a decision is taken. Nothing is
 * preselected, a reason is always required, and the button names the action
 * once one is chosen. Used for a report and for an account worth a look.
 * A choice with its own screen (blocking) asks for its reason there.
 */
import { useEffect, useId, useState, type ReactNode } from 'react'
import { FIELD } from '../../lib/portalStyles'
import { PortalSheet, SheetButton } from './PortalSheet'
import { RadioCard } from './RadioCard'

export interface Choice {
  key: string; label: string; detail?: string; confirm: string; danger?: boolean
  /** Opens its own screen, which asks for the reason. */
  opensScreen?: boolean
}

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
  const ready = chosen !== null && (chosen.opensScreen || reason.trim().length >= 3) && state !== 'busy'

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
    <PortalSheet
      open={open}
      title={title}
      busy={state === 'busy'}
      onClose={() => onClose(state === 'failed')}
      footer={choices.length > 0 && (
        <>
          {/* The connection can drop after the server saved: never say "nothing changed". */}
          {state === 'failed' && <p className="mb-3 text-[15.5px] font-semibold leading-snug text-[#B01818]" role="alert">No pudimos confirmar si se guardó. Cierra y mira si sigue en la lista.</p>}
          <SheetButton onClick={() => void confirm()} disabled={!ready} danger={chosen?.danger}>
            {state === 'busy' ? 'Guardando' : chosen ? chosen.confirm : 'Confirmar'}
          </SheetButton>
        </>
      )}
    >
      {children}

      {choices.length > 0 && (
        <>
          <div id={groupId} className="mt-5 text-[16px] font-bold">Qué haces</div>
          <div role="radiogroup" aria-labelledby={groupId} className="mt-2 grid gap-2">
            {choices.map((c) => (
              <RadioCard key={c.key} name={groupId} value={c.key} checked={choice === c.key} onChange={() => setChoice(c.key)} label={c.label} detail={c.detail} />
            ))}
          </div>

          {!chosen?.opensScreen && (
            <>
              <label htmlFor={reasonId} className="mt-4 block text-[16px] font-bold">Motivo</label>
              <p className="mt-0.5 text-[15px] text-[#5B5B66]">Queda guardado con la decisión.</p>
              <textarea id={reasonId} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={3} className={`mt-2 ${FIELD}`} />
            </>
          )}
        </>
      )}
    </PortalSheet>
  )
}
