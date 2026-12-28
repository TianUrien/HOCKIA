/**
 * Analytics sanitizers — strip PII before any payload reaches GA4.
 *
 * QA agent flagged three GA4-standard params leaking identifiers on
 * every hit (pre-existing, pre-AI-Opinion):
 *   - `uid` carried the raw recruiter profile UUID
 *   - `dl` (document_location) carried player UUIDs from URLs like
 *     `/players/id/<uuid>`
 *   - `dt` (document_title) carried profile names from titles like
 *     "Valentina Turienzo — Player | HOCKIA"
 *
 * Per the analytics design intent ("viewer_role should be the only
 * profile attribute GA sees"), this module is the boundary that
 * scrubs identifiers before they cross into GA's data stream. Used
 * exclusively by `lib/analytics.ts`.
 */

// UUID v4-shaped pattern. Covers the 36-char hyphenated form which
// is what Supabase + most of our routes use. Case-insensitive because
// some old URLs upper-case the hex.
const UUID_PATTERN = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi

/**
 * Replace UUID-shaped segments in a path with `:id` so GA receives
 * the route pattern without identifiers. Preserves query string
 * structure but scrubs UUIDs inside query values too.
 *
 * Examples:
 *   /players/id/9a34cbdf-10f9-48f5-89d6-fc071db95c60 → /players/id/:id
 *   /admin/users/<uuid>?return=/coaches/id/<uuid>    → /admin/users/:id?return=/coaches/id/:id
 *   /home                                            → /home (unchanged)
 */
export function sanitizePath(path: string): string {
  if (!path) return path
  const hashAt = path.indexOf('#')
  const [pathOnly, query] = (hashAt === -1 ? path : path.slice(0, hashAt)).split('?')
  // Reset global flag state by using fresh RegExp each call (the
  // .replace path doesn't carry state, but being explicit avoids
  // surprises if someone refactors to .exec later).
  const cleanPath = pathOnly.replace(UUID_PATTERN, ':id')
  if (!query) return cleanPath
  // What a member typed never leaves for an analytics provider: the Privacy
  // Policy says the text of searches is deleted within 90 days, and a copy at
  // a third party would outlive that. The parameter goes, name and value.
  const kept = query.split('&').filter((pair) => !PRIVATE_PARAMS.has(decodeParamName(pair)))
  if (kept.length === 0) return cleanPath
  return `${cleanPath}?${kept.join('&').replace(UUID_PATTERN, ':id')}`
}

/** Address parameters that never leave: what a member typed (Search, Community, a Hockia AI prompt), and an email address (`e` is one, encoded). */
const PRIVATE_PARAMS = new Set(['q', 'query', 'search', 'search_term', 'term', 'e', 'email'])

function decodeParamName(pair: string): string {
  const name = pair.split('=')[0] ?? ''
  try {
    return decodeURIComponent(name).toLowerCase()
  } catch {
    return name.toLowerCase()
  }
}

/** sanitizePath for a full address: the origin stays, path and query are cleaned. Not an address: returned as it is. */
export function sanitizeUrl(url: string): string {
  const m = /^([a-z][a-z0-9+.-]*:\/\/[^/?#]*)(.*)$/i.exec(url)
  if (!m) return url
  return `${m[1]}${sanitizePath(m[2] ?? '')}`
}

/** Event properties that are typed text (the database keeps them, on its own clock; a provider never gets them). */
const TYPED_TEXT_PROPERTIES = ['search_term', 'query'] as const
// Every address the provider's library adds by itself: $current_url, $referrer,
// $pathname, $session_entry_url, $initial_* copies, and any other *_url.
const ADDRESS_PROPERTY = /(url|referrer|pathname)$/i

/**
 * What an analytics provider may receive from an event's properties: no typed
 * text, and every address cleaned like a page path. One level into `$set` and
 * `$set_once`, where the provider's library copies the first address it saw.
 */
export function providerSafeProperties<T extends Record<string, unknown>>(properties: T): T {
  const out: Record<string, unknown> = { ...properties }
  for (const key of TYPED_TEXT_PROPERTIES) delete out[key]
  for (const [key, value] of Object.entries(out)) {
    if (typeof value === 'string' && ADDRESS_PROPERTY.test(key)) {
      out[key] = /pathname$/i.test(key) ? sanitizePath(value) : sanitizeUrl(value)
    } else if ((key === '$set' || key === '$set_once') && value && typeof value === 'object' && !Array.isArray(value)) {
      out[key] = providerSafeProperties(value as Record<string, unknown>)
    }
  }
  return out as T
}

// Routes where document.title pattern includes identifying info
// (typically `<entity name> — <role> | HOCKIA`). For these, we
// override with a generic title regardless of what document.title
// actually contains. New identifying routes should be added here.
const IDENTIFYING_ROUTES: Array<[RegExp, string]> = [
  [/^\/players\/id\/:id/, 'Player profile'],
  [/^\/coaches\/id\/:id/, 'Coach profile'],
  [/^\/clubs\/id\/:id/, 'Club profile'],
  [/^\/umpires\/id\/:id/, 'Umpire profile'],
  [/^\/brands\/[^/?]+/, 'Brand profile'],
  [/^\/opportunities\/:id/, 'Opportunity detail'],
  [/^\/admin\/users\/:id/, 'Admin user detail'],
  [/^\/admin\/opportunities\/:id/, 'Admin opportunity detail'],
  [/^\/conversations\/:id/, 'Conversation'],
]

/**
 * Pick a safe page_title for analytics. For identifying routes,
 * return a generic label like "Player profile | HOCKIA" regardless
 * of the actual document.title. For other routes, fall back to the
 * caller-provided title (typically document.title — trusted only on
 * non-identifying routes).
 */
export function pathToSafeTitle(sanitizedPath: string, fallback: string): string {
  for (const [pattern, title] of IDENTIFYING_ROUTES) {
    if (pattern.test(sanitizedPath)) {
      return `${title} | Hockia`
    }
  }
  return fallback
}

/**
 * One-way hash for any UUID-shaped identifier that would otherwise
 * leak into GA (user_id, profile_id on profile_view events,
 * vacancy_id on opportunity events, etc.). Preserves grouping
 * signal (same input → same hash) so analytics like "unique
 * profiles viewed" still work, while removing the ability for GA
 * or anyone with GA access to correlate the value back to a real
 * Supabase row.
 *
 * 16-char prefix of SHA-256 — 64 bits of entropy is more than
 * enough to keep collisions astronomically unlikely across HOCKIA's
 * row counts. Namespaced with a literal prefix so even if someone
 * exfiltrated GA data they can't rainbow-table HOCKIA's hashes
 * against a generic UUID hash table.
 */
export async function hashId(id: string): Promise<string> {
  const encoder = new TextEncoder()
  const data = encoder.encode(`hockia-analytics:${id}`)
  const buf = await crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 16)
}

/**
 * Back-compat alias for the previous user-specific name. New code
 * should call hashId directly.
 * @deprecated Use hashId instead.
 */
export const hashUserId = hashId
