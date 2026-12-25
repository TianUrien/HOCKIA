/**
 * An account blocked while its app was open. Its session is gone on the
 * server, and until the access token runs out every write answers 403
 * `account_blocked`. The person is signed out here and reads the same message
 * as when signing in, instead of errors that explain nothing.
 *
 * Loaded only after a 403 (lib/supabase.ts), outside the first load.
 */
import { supabase } from './supabase'

/** The sign-in screen shows the closed-account message for this address. */
export const ACCOUNT_CLOSED_URL = '/signin?closed=1'

let leaving = false

export async function onForbidden(response: Response): Promise<void> {
  if (leaving) return
  let code: unknown
  try { code = ((await response.json()) as { code?: unknown } | null)?.code } catch { return }
  if (code !== 'account_blocked' || leaving) return
  leaving = true
  // Local only: the server already ended the session. A full load after it
  // leaves nothing of the account in memory.
  try { await supabase.auth.signOut({ scope: 'local' }) } finally { window.location.replace(ACCOUNT_CLOSED_URL) }
}
