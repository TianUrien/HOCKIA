import { useState, type FormEvent } from 'react'
import { Trans } from 'react-i18next'
import { CircleCheck } from 'lucide-react'
import { BottomSheet } from '@/components/ui/BottomSheet'
import { buttonClassName } from '@/components/ui/buttonClasses'
import { useAuthStore } from '@/lib/auth'
import { pendingEmail, sendEmailLink, type EmailLinkResult } from '@/lib/accountEmail'
import { trackDbEvent } from '@/lib/trackDbEvent'
import { useSettingsT } from '@/i18n/ns/settings'
import { cn } from '@/lib/utils'

/**
 * "Add your email" (founder 2026-12-25): one field, then "Check your inbox".
 * With a link already sent it opens on that second step.
 */
export default function AddEmailSheet({ open, onClose, onNotNow, surface }: { open: boolean; onClose: () => void; /** "Not now" was tapped (closing any other way is not an answer). */ onNotNow?: () => void; surface: 'home' | 'activity' | 'settings' }) {
  const t = useSettingsT()
  const [sentTo, setSentTo] = useState<string | null>(() => pendingEmail(useAuthStore.getState().user))
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [resent, setResent] = useState(false)
  const [error, setError] = useState<Exclude<EmailLinkResult, 'sent'> | null>(null)

  const send = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setBusy(true); setError(null)
    const result = await sendEmailLink(value)
    setBusy(false)
    if (result !== 'sent') { setError(result); return }
    // Never the address.
    trackDbEvent('account_email_link_sent', 'profile', undefined, { surface })
    setSentTo(value.trim().toLowerCase())
  }
  const sendAgain = async () => {
    if (busy || !sentTo) return
    setBusy(true); setError(null); setResent(false)
    const result = await sendEmailLink(sentTo)
    setBusy(false)
    if (result === 'sent') setResent(true)
    else setError(result)
  }
  const notNow = () => { onNotNow?.(); onClose() }

  return (
    <BottomSheet open={open} onClose={onClose} ariaLabel={sentTo ? t('addEmail.sentTitle') : t('addEmail.title')}>
      {sentTo ? (
        <div className="px-5 pb-3 pt-1" data-testid="add-email-sent">
          <h2 className="text-title text-ink-1">{t('addEmail.sentTitle')}</h2>
          <p className="mt-1 break-words text-body text-ink-2">
            <Trans t={t} i18nKey="addEmail.sentBody" values={{ email: sentTo }} components={{ email: <strong className="font-semibold text-ink-1" /> }} />
          </p>
          {resent && <p role="status" className="flex items-center gap-1.5 pt-2 text-secondary text-status-positive"><CircleCheck className="h-4 w-4 shrink-0" aria-hidden="true" />{t('addEmail.resent')}</p>}
          {error && <p role="alert" className="pt-2 text-secondary text-status-danger">{t(`addEmail.errors.${error}`)}</p>}
          <button type="button" onClick={onClose} className={buttonClassName({ variant: 'primary', block: true, className: 'mt-5' })}>{t('addEmail.done')}</button>
          <button type="button" onClick={() => void sendAgain()} disabled={busy} className={buttonClassName({ variant: 'link', block: true, className: 'mt-1' })}>{busy ? t('addEmail.sending') : t('addEmail.again')}</button>
          <button type="button" onClick={() => { setSentTo(null); setError(null); setResent(false) }} disabled={busy} className={buttonClassName({ variant: 'link', block: true })}>{t('addEmail.another')}</button>
        </div>
      ) : (
        <form className="px-5 pb-3 pt-1" onSubmit={(e) => void send(e)} noValidate data-testid="add-email-form">
          <h2 className="text-title text-ink-1">{t('addEmail.title')}</h2>
          <p className="mt-1 text-body text-ink-2">{t('addEmail.body')}</p>
          <label htmlFor="add-email" className="mt-4 block text-secondary font-semibold text-ink-2">{t('addEmail.label')}</label>
          <input
            id="add-email"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={value}
            onChange={(e) => { setValue(e.target.value); setError(null) }}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'add-email-error' : undefined}
            className={cn('mt-1.5 h-[52px] w-full rounded-[16px] border bg-white px-4 text-[16px] text-ink-1 focus:outline-none focus-visible:border-transparent focus-visible:ring-2 focus-visible:ring-hockia-primary', error ? 'border-status-danger' : 'border-line')}
          />
          {error && <p id="add-email-error" role="alert" className="pt-1.5 text-secondary text-status-danger">{t(`addEmail.errors.${error}`)}</p>}
          <button type="submit" disabled={busy} className={buttonClassName({ variant: 'primary', block: true, className: 'mt-4 disabled:opacity-60' })}>{busy ? t('addEmail.sending') : t('addEmail.send')}</button>
          <button type="button" onClick={notNow} className={buttonClassName({ variant: 'link', block: true, className: 'mt-1' })}>{t('addEmail.notNow')}</button>
        </form>
      )}
    </BottomSheet>
  )
}
