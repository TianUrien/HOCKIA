import { useState } from 'react'
import { BottomSheet } from '@/components/ui/BottomSheet'
import { Button } from '@/components/ui/Button'
import { MascotAvatar } from '@/components/hockiaAi/mascot'
import { AI_PROVIDERS } from '@/lib/aiConsent'
import { openOutbound } from '@/lib/outboundLink'
import { useHockiaAiT } from '@/i18n/ns/hockiaAi'

const PRIVACY_URL = 'https://inhockia.com/privacy-policy'

/**
 * "Before Hockia AI answers" (fault 71). Asked from wherever a member first
 * sends something to Hockia AI, so it mounts on its own, above the sheet or
 * screen that asked. Allow resolves true; Not now, the scrim, a swipe down and
 * Back resolve false.
 */
export function AiConsentSheet({ onAnswer }: { onAnswer: (allowed: boolean) => void }) {
  const t = useHockiaAiT()
  const [open, setOpen] = useState(true)
  const answer = (allowed: boolean) => { if (!open) return; setOpen(false); onAnswer(allowed) }
  return (
    <BottomSheet open={open} onClose={() => answer(false)} ariaLabel={t('consent.title')} initialFocus="panel">
      <div className="flex flex-col gap-3 px-6 pb-4 pt-3" data-testid="ai-consent-sheet">
        <MascotAvatar size={48} />
        <h2 className="text-title text-ink-1">{t('consent.title')}</h2>
        <p className="text-row text-ink-2">{t('consent.body', { providers: AI_PROVIDERS })}</p>
        <p className="text-row text-ink-2">{t('consent.check')}</p>
        <button type="button" onClick={() => void openOutbound(PRIVACY_URL)} className="flex min-h-[44px] items-center self-start text-row font-medium text-brand-text underline underline-offset-2" data-testid="ai-consent-privacy">
          {t('consent.privacy')}
        </button>
        <div className="mt-1 flex w-full flex-col gap-2">
          <Button variant="primary" size="large" block onClick={() => answer(true)} data-testid="ai-consent-allow">{t('consent.allow')}</Button>
          <Button variant="tertiary" size="large" block onClick={() => answer(false)} data-testid="ai-consent-not-now">{t('consent.notNow')}</Button>
        </div>
      </div>
    </BottomSheet>
  )
}
