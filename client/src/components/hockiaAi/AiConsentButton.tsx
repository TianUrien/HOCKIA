import { Button } from '@/components/ui/Button'
import { ensureAiConsent } from '@/lib/aiConsent'
import { useHockiaAiT } from '@/i18n/ns/hockiaAi'

/**
 * Where Hockia AI used to run by itself (the candidate panel, the decline
 * draft, the note on an application): without permission nothing is sent, and
 * this button asks for it (fault 71). Allow runs `onAllowed` at once.
 */
export function AiConsentButton({ kind, onAllowed, testId }: { kind: 'show' | 'write' | 'explain'; onAllowed: () => void; testId?: string }) {
  const t = useHockiaAiT()
  return (
    <Button variant="tonal" size="small" className="self-start" data-testid={testId ?? 'ai-consent-button'} onClick={() => { void ensureAiConsent().then((ok) => { if (ok) onAllowed() }) }}>
      {t(`consent.${kind}`)}
    </Button>
  )
}
