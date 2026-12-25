/** What really happened to an account email: sent, failed, waiting or on its way. */
import { emailError, type EmailOutcome } from '../../lib/blockReasons'
import { formatAdminDateTime } from '../../utils/formatDate'
import { TONAL_BUTTON } from '../../lib/portalStyles'
import { StatusIcon } from './PortalParts'

export function EmailStatus({ outcome, onRetry, busy }: { outcome: EmailOutcome; onRetry?: () => void; busy?: boolean }) {
  const { state } = outcome
  if (state === 'none') return null
  const box = state === 'sent' ? 'bg-[#E9F9EF] text-[#14532D]' : state === 'failed' ? 'bg-[#FDECEC] text-[#8E1414]' : state === 'pending' ? 'bg-[#FFF6D6] text-[#4A3600]' : 'bg-[#F4F4F7] text-[#3F3F49]'
  return (
    <div className={`mt-4 rounded-2xl px-4 py-3 text-[15.5px] leading-[1.42] ${box}`} role={state === 'failed' ? 'alert' : 'status'} data-testid="email-status" data-state={state}>
      <div className="flex items-start gap-2.5">
        {state !== 'sending' && <span className="mt-px"><StatusIcon tone={state === 'sent' ? 'green' : state === 'failed' ? 'red' : 'yellow'} size={20} /></span>}
        <div className="min-w-0 flex-1">
          <p className="font-semibold">
            {state === 'sent' ? `Email enviado${outcome.at ? ` el ${formatAdminDateTime(outcome.at)}` : ''}` : state === 'failed' ? 'El email no se envió' : state === 'pending' ? 'Falta avisarle' : 'Enviando el email'}
          </p>
          {state === 'failed' && <p className="mt-0.5">{emailError(outcome.error)}</p>}
          {state === 'pending' && !onRetry && <p className="mt-0.5">Puedes enviarlo más tarde desde “Conviene mirar”.</p>}
        </div>
      </div>
      {onRetry && (state === 'failed' || state === 'pending') && (
        <button type="button" onClick={onRetry} disabled={busy} className={`mt-3 ${TONAL_BUTTON} bg-white`}>{state === 'failed' ? 'Volver a intentar' : 'Avisarle ahora'}</button>
      )}
    </div>
  )
}
