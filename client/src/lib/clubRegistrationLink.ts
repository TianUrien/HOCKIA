import { supabase } from '@/lib/supabase'
import { clearRedirectIntent, pendingRedirectIntent, POST_AUTH_NEXT_KEY } from '@/lib/redirectIntent'

/**
 * A club registers from its shared page. The chosen club travels as the normal
 * destination after sign-up (`?next=`, this tab's stash, the account's
 * metadata), so it survives the confirmation email in another browser and the
 * round trip to Google, Apple or Facebook. It is the club's own page with
 * `register=1`: an installed app that does not know this flow opens the page.
 * Only an id of our directory is read back, never an address.
 */
const REGISTER_PATH = /^\/world\/clubs\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\?register=1$/i

export const clubRegisterPath = (clubId: string): string => `/world/clubs/${clubId}?register=1`

export function clubIdFromPath(path: unknown): string | null {
  return typeof path === 'string' ? REGISTER_PATH.exec(path)?.[1].toLowerCase() ?? null : null
}

type MetadataUser = { user_metadata?: Record<string, unknown> | null } | null | undefined

/** The club this sign-up is for, without using it up. */
export function clubToRegister(user: MetadataUser): string | null {
  return clubIdFromPath(pendingRedirectIntent(null)) ?? clubIdFromPath(user?.user_metadata?.[POST_AUTH_NEXT_KEY])
}

/** Registered, or "This isn't my club": it must not come back at the end of set-up. */
export function forgetClubToRegister(user: MetadataUser): void {
  if (clubIdFromPath(pendingRedirectIntent(null))) clearRedirectIntent()
  if (clubIdFromPath(user?.user_metadata?.[POST_AUTH_NEXT_KEY])) {
    supabase.auth.updateUser({ data: { [POST_AUTH_NEXT_KEY]: null } }).catch(() => { /* best effort: it is only a page to open */ })
  }
}
