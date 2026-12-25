import type { User } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/lib/auth'
import { getAuthRedirectUrl } from '@/lib/siteUrl'
import { logger } from '@/lib/logger'

/**
 * Members without an email (2026-12-25). Apple can sign a person in without
 * giving one, and then nothing we send reaches them. They add it here; the
 * server copies it to the profile once it is confirmed.
 */
export type EmailLinkResult = 'sent' | 'invalid' | 'taken' | 'failed'

/** The address waiting for its link to be opened, while the account has none. */
export function pendingEmail(user: User | null | undefined): string | null {
  return user && !user.email ? user.new_email || null : null
}

function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
}

export async function sendEmailLink(address: string): Promise<EmailLinkResult> {
  const email = address.trim().toLowerCase()
  if (!isEmail(email)) return 'invalid'
  try {
    const { error } = await supabase.auth.updateUser({ email }, { emailRedirectTo: getAuthRedirectUrl() })
    if (!error) return 'sent'
    if (error.code === 'email_exists') return 'taken'
    if (error.code === 'email_address_invalid' || error.code === 'validation_failed') return 'invalid'
    logger.warn('[accountEmail] link not sent', { code: error.code })
  } catch (err) {
    logger.warn('[accountEmail] link not sent', err)
  }
  return 'failed'
}

let checking: Promise<void> | null = null
/** The link is often opened in another browser: ask the server, so the card and the row catch up. */
export function checkPendingEmail(): Promise<void> {
  if (!pendingEmail(useAuthStore.getState().user)) return Promise.resolve()
  checking ??= (async () => {
    try {
      const { data } = await supabase.auth.refreshSession()
      const now = useAuthStore.getState()
      if (data.user?.email && now.user?.id === data.user.id) {
        now.setUser(data.user)
        await now.refreshProfile()
      }
    } catch (err) {
      logger.warn('[accountEmail] check failed', err)
    } finally {
      checking = null
    }
  })()
  return checking
}

const laterKey = (userId: string) => `hockia-add-email-later:${userId}`
/** "Not now": the Home card goes to the end of the list, on this device. */
export function postponeEmail(userId: string): void {
  try { localStorage.setItem(laterKey(userId), '1') } catch { /* the card stays first */ }
}
export function isEmailPostponed(userId: string): boolean {
  try { return localStorage.getItem(laterKey(userId)) === '1' } catch { return false }
}
