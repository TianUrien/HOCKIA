/** What really happened to an account email: sent, refused, unknown, impossible, waiting or on its way. */
import { emailFailure, type EmailOutcome } from '../../lib/blockReasons'
import { formatAdminDateTime } from '../../utils/formatDate'
import { TONAL_BUTTON } from '../../lib/portalStyles'
import { StatusIcon } from './PortalParts'

/** `onSend`: the one action, if there is one. Its label follows the state. */
export function EmailStatus({ outcome, onSend }: { outcome: EmailOutcome; onSend?: () => void }) {
  const { state } = outcome
  if (state === 'none') return null
  const failure = state === 'failed' ? emailFailure(outcome) : null
  const red = failure?.kind === 'refused'
  const box = state === 'sent' ? 'bg-[#E9F9EF] text-[#14532D]' : red ? 'bg-[#FDECEC] text-[#8E1414]' : failure?.kind === 'undeliverable' || state === 'sending' ? 'bg-[#F4F4F7] text-[#3F3F49]' : 'bg-[#FFF6D6] text-[#4A3600]'
  const icon = state === 'sent' ? 'green' : red ? 'red' : failure?.kind === 'undeliverable' || state === 'sending' ? null : 'yellow'
  const action = failure ? (failure.kind === 'undeliverable' ? null : failure.kind === 'unknown' ? 'Enviar otra vez' : 'Volver a intentar') : state === 'pending' ? 'Avisarle ahora' : null
  return (
    <div className={`mt-4 rounded-2xl px-4 py-3 text-[15.5px] leading-[1.42] ${box}`} role={failure ? 'alert' : 'status'} data-testid="email-status" data-state={failure?.kind ?? state}>
      <div className="flex items-start gap-2.5">
        {icon && <span className="mt-px"><StatusIcon tone={icon} size={20} /></span>}
        <div className="min-w-0 flex-1">
          <p className="font-semibold">
            {failure ? failure.title : state === 'sent' ? `Email enviado${outcome.at ? ` el ${formatAdminDateTime(outcome.at)}` : ''}` : state === 'pending' ? 'Falta avisarle' : 'Enviando el email'}
          </p>
          {failure && <p className="mt-0.5">{failure.detail}</p>}
          {state === 'pending' && !onSend && <p className="mt-0.5">Puedes enviarlo más tarde desde “Conviene mirar”.</p>}
        </div>
      </div>
      {onSend && action && <button type="button" onClick={onSend} className={`mt-3 ${TONAL_BUTTON} bg-white`}>{action}</button>}
    </div>
  )
}
