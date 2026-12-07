/**
 * A one-time email link that was already opened (often by a mail security
 * scanner) or has expired comes back with `error_code=otp_expired`.
 *
 * The link normally returns to /auth/callback, which explains it. When the
 * return address is not one Supabase accepts, Supabase falls back to the
 * site's home page, which ignored the error: the member saw the landing
 * page and no explanation (seen on staging 2026-12-07). This sends that
 * arrival to /auth/callback, error included, so one screen explains it.
 *
 * Only the home page is rerouted: other pages that receive email links
 * (password reset, email actions) own their own messages.
 */
export interface LocationParts {
  pathname: string
  search: string
  hash: string
}

const SPENT_LINK_CODE = 'otp_expired'

export function spentEmailLinkPath(location: LocationParts): string | null {
  if (location.pathname !== '/') return null
  const hashParams = new URLSearchParams(location.hash.replace(/^#/, ''))
  const queryParams = new URLSearchParams(location.search)
  const code = hashParams.get('error_code') ?? queryParams.get('error_code')
  if (code !== SPENT_LINK_CODE) return null
  return `/auth/callback${location.search}${location.hash}`
}

/** Runs once before the router reads the address. */
export function rerouteSpentEmailLink(win: Pick<Window, 'location' | 'history'> = window): boolean {
  const target = spentEmailLinkPath(win.location)
  if (!target) return false
  win.history.replaceState(null, '', target)
  return true
}
