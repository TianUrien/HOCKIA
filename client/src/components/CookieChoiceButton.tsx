import type { ReactNode } from 'react'
import { Capacitor } from '@capacitor/core'
import { openCookieChoice } from '@/lib/cookieConsent'

/** Opens the cookie question again. Nothing in the native apps: they have no cookie question. */
export default function CookieChoiceButton({ className, children }: { className?: string; children: ReactNode }) {
  if (Capacitor.isNativePlatform()) return null
  return <button type="button" onClick={openCookieChoice} className={className}>{children}</button>
}
