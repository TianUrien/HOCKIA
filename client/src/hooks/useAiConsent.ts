import { useSyncExternalStore } from 'react'
import { hasAiConsent, onAiConsentChange } from '@/lib/aiConsent'

/** Whether this member has allowed Hockia AI on this device; follows the answer. */
export function useAiConsent(): boolean {
  return useSyncExternalStore(onAiConsentChange, hasAiConsent, () => false)
}
