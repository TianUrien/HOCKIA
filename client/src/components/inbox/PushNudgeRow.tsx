import { useState } from 'react'
import { Bell } from 'lucide-react'
import { usePushSubscription } from '@/hooks/usePushSubscription'
import { IS_NATIVE } from '@/lib/isNative'
import { trackPushSubscribe } from '@/lib/analytics'
import { Button } from '@/components/ui/Button'
import { useCommonT } from '@/i18n/ns/common'

/**
 * Inbox reminder that this phone has notifications off (founder 2026-12-10).
 * Native apps only, and only while this device is not subscribed. It stays
 * until notifications are on: the Inbox is where a missed message costs the
 * member most. When the phone itself blocks Hockia there is nothing to tap,
 * so the row says where to turn them on.
 */
export function PushNudgeRow() {
  const t = useCommonT()
  const push = usePushSubscription()
  const [busy, setBusy] = useState(false)
  // Nothing until this device's state is known: the Inbox is rebuilt on every
  // return from a chat, and a row that shows and then hides makes the list jump.
  if (!IS_NATIVE || !push.isSupported || !push.isChecked || push.isSubscribed) return null
  const blocked = push.permission === 'denied'

  const enable = async () => {
    setBusy(true)
    try {
      await push.subscribe()
      trackPushSubscribe('inbox')
    } catch {
      // The hook logs it; the row stays so the member can try again.
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-4 mb-3 flex items-center gap-3 rounded-[16px] bg-surface-muted p-3" data-testid="inbox-push-nudge">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-primary" aria-hidden="true">
        <Bell className="h-5 w-5" strokeWidth={2} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-secondary font-semibold text-ink-1">{t('pushAsk.rowTitle')}</p>
        <p className="text-secondary text-ink-2">{blocked ? t('pushAsk.rowBlocked') : t('pushAsk.rowBody')}</p>
      </div>
      {!blocked && (
        <Button variant="tonal" size="small" onClick={() => void enable()} loading={busy || push.loading} className="shrink-0">
          {t('pushAsk.rowEnable')}
        </Button>
      )}
    </div>
  )
}
