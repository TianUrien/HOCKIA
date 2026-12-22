import { useState } from 'react'
import { useAuthStore } from '@/lib/auth'
import { nationalityAskDue } from '@/lib/passportOnFile'

/**
 * Whether Home asks for the nationality on this visit: decided once, when the
 * profile is first there (it can arrive after Home is drawn), so saving the
 * nationality does not bring the country card up at once. `null` until then.
 */
export function useAskNationalityOnce(): boolean | null {
  const profile = useAuthStore((s) => s.profile)
  const [ask, setAsk] = useState<boolean | null>(null)
  if (ask === null && profile) setAsk(nationalityAskDue(profile))
  return ask
}
