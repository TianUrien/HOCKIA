import type { Breadcrumb, BrowserOptions, ErrorEvent } from '@sentry/react'

type TransactionEvent = Parameters<NonNullable<BrowserOptions['beforeSendTransaction']>>[0]

/**
 * PII / credential scrubbing for everything sent to Sentry. Pure: no SDK
 * calls, so it is unit-tested directly and used by main.tsx's beforeSend,
 * beforeSendTransaction and beforeBreadcrumb.
 *
 * Supabase auth puts credentials in URLs: the implicit flow returns
 * `#access_token=…&refresh_token=…`, PKCE returns `?code=…`, and email links
 * carry `?token=…` / `?token_hash=…`. Any of those in event.request.url or a
 * navigation/fetch breadcrumb would hand a live session to anyone reading the
 * issue. The hash is dropped entirely (the app keeps no state worth reporting
 * there) and the sensitive query params are removed.
 */
const SENSITIVE_PARAMS = new Set([
  // What a member typed (Search, Community, a Hockia AI prompt): never sent.
  'q',
  'query',
  'search',
  'search_term',
  'term',
  // An email address; `e` carries it encoded, so the address pattern misses it.
  'e',
  'email',
  'access_token',
  'refresh_token',
  'provider_token',
  'provider_refresh_token',
  'id_token',
  'code',
  'token',
  'token_hash',
])

const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g

export function scrubEmails(text: string): string {
  return text.replace(EMAIL_RE, '[REDACTED_EMAIL]')
}

// In URLs the @ is often percent-encoded (?email=jane%40example.com).
const URL_EMAIL_RE = /[a-zA-Z0-9._%+-]+(?:@|%40)[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi

function paramKey(segment: string): string {
  const raw = segment.split('=')[0]
  try {
    return decodeURIComponent(raw.replace(/\+/g, ' ')).toLowerCase()
  } catch {
    return raw.toLowerCase()
  }
}

/**
 * Strips the hash and sensitive query params; works on absolute and relative
 * URLs. Other params are kept byte-for-byte (no re-encoding).
 */
export function scrubUrl(url: string): string {
  const withoutHash = url.split('#')[0]
  const q = withoutHash.indexOf('?')
  const base = q === -1 ? withoutHash : withoutHash.slice(0, q)
  let kept = q === -1
    ? []
    : withoutHash.slice(q + 1).split('&').filter((seg) => seg && !SENSITIVE_PARAMS.has(paramKey(seg)))
  // Only a page of our own app keeps its parameter values. Everywhere else
  // the names say which request it was and the values never leave:
  // - a read of our database carries its filters in the address, and a filter
  //   can be what a member typed (Community search: name=ilike.*maria*);
  // - another service's request can repeat the page address and the search
  //   inside its own (Google Analytics: dl=…&ep.search_term=…).
  if (DATABASE_ADDRESS.test(base) || !OWN_PAGE.test(base)) kept = kept.map((seg) => seg.split('=')[0])
  const out = kept.length ? `${base}?${kept.join('&')}` : base
  return out.replace(URL_EMAIL_RE, '[REDACTED_EMAIL]')
}

const DATABASE_ADDRESS = /\/(rest|functions|storage|auth)\/v1\//
/** A path, or an address on the site, the native shells or a local server. */
const OWN_PAGE = /^(?:\/(?!\/)|(?:https?|capacitor):\/\/(?:[a-z0-9-]+\.)*(?:inhockia\.com|localhost|127\.0\.0\.1)(?::\d+)?(?:\/|$))/i

/** An address, or a path with a query: the only strings scrubUrl is meant for. */
// No lookbehind: Safari and the iPhone web view only parse it from 16.4, and
// this file loads before everything else (the app's minimum is iOS 15).
// Group 1: an address with a scheme. Groups 2 and 3: the character before a
// path (kept) and the path.
const ADDRESS_WITH_QUERY = /([a-z][a-z0-9+.-]*:\/\/[^\s"'<>]*[?#][^\s"'<>]*)|(^|[^\w.])(\/[^\s"'<>]*[?#][^\s"'<>]*)/gi

/**
 * Cleans every address inside a string, wherever it sits: a bare address, a
 * span description ("GET https://…?…") or a bare query ("?q=…", as
 * `location.search`). Emails go too.
 */
export function scrubText(text: string): string {
  // A bare query has lost its address, so it cannot be told apart from a
  // database filter: its parameter names stay, every value goes.
  if (text.startsWith('?')) {
    const cleaned = scrubUrl(`/${text}`).slice(1)
    return cleaned ? `?${cleaned.slice(1).split('&').map((seg) => seg.split('=')[0]).join('&')}` : ''
  }
  return scrubEmails(text.replace(ADDRESS_WITH_QUERY, (_match, full: string | undefined, before: string | undefined, path: string | undefined) =>
    full !== undefined ? scrubUrl(full) : `${before ?? ''}${scrubUrl(path ?? '')}`))
}

const QUERY_KEY = /(^|[._])query$/i

/** scrubText over every string of a value, a few levels deep. Returns a copy. */
function scrubDeep(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return scrubText(value)
  if (depth >= 4 || value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map((item) => scrubDeep(item, depth + 1))
  const out: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    // A query sent without its question mark (`url.query`, `http.query`).
    out[key] = QUERY_KEY.test(key) && typeof item === 'string' && item && !item.startsWith('?')
      ? scrubText(`?${item}`).slice(1)
      : scrubDeep(item, depth + 1)
  }
  return out
}

const URL_KEYS = ['url', 'to', 'from'] as const

function scrubValue(value: unknown): unknown {
  return typeof value === 'string' ? scrubEmails(value) : value
}

export function scrubBreadcrumb(crumb: Breadcrumb): Breadcrumb {
  if (typeof crumb.message === 'string') crumb.message = scrubEmails(crumb.message)
  if (crumb.data) {
    const data: Record<string, unknown> = { ...crumb.data }
    for (const key of Object.keys(data)) {
      const value = data[key]
      if ((URL_KEYS as readonly string[]).includes(key) && typeof value === 'string') {
        data[key] = scrubUrl(value)
      } else if (typeof value === 'string') {
        // Any other field can hold an address or a bare query (our own
        // navigation breadcrumb sends `search: location.search`).
        data[key] = scrubText(value)
      } else {
        data[key] = scrubValue(value)
      }
    }
    crumb.data = data
  }
  return crumb
}

function scrubRequest(event: ErrorEvent | TransactionEvent): void {
  const req = event.request
  if (!req) return
  if (typeof req.url === 'string') req.url = scrubUrl(req.url)
  if (typeof req.query_string === 'string') {
    req.query_string = scrubUrl(`?${req.query_string}`).replace(/^[^?]*\??/, '')
  }
  if (req.headers) {
    for (const key of Object.keys(req.headers)) {
      if (key.toLowerCase() === 'referer') req.headers[key] = scrubUrl(req.headers[key])
    }
  }
}

export function scrubEvent<E extends ErrorEvent | TransactionEvent>(event: E): E {
  if (event.user) {
    delete event.user.email
    delete event.user.ip_address
    delete event.user.username
  }
  scrubRequest(event)
  if (typeof event.message === 'string') event.message = scrubEmails(event.message)
  for (const ex of event.exception?.values ?? []) {
    if (typeof ex.value === 'string') ex.value = scrubEmails(ex.value)
  }
  if (event.breadcrumbs) event.breadcrumbs = event.breadcrumbs.map(scrubBreadcrumb)
  // What our own code attaches to a report (reportSupabaseError's extras):
  // some callers pass the address a member typed. Emails never leave.
  if (event.extra) event.extra = scrubExtra(event.extra, 0) as typeof event.extra
  // Performance reports: the page address is sent whole (`url.full`) and
  // repeated as the description of each timing span; every request made is a
  // span with its address.
  const trace = event.contexts?.trace
  if (trace?.data) trace.data = scrubDeep(trace.data) as typeof trace.data
  const spans = (event as TransactionEvent).spans
  if (Array.isArray(spans)) {
    for (const span of spans) {
      if (typeof span.description === 'string') span.description = scrubText(span.description)
      if (span.data) span.data = scrubDeep(span.data) as typeof span.data
    }
  }
  return event
}

/**
 * A replay event lists the addresses visited (`urls`, `request.url`). It does
 * not pass through beforeSend, so it is cleaned by an event processor. The
 * replayed screen itself is masked by the SDK's defaults.
 */
export function scrubReplayEvent<E extends { type?: unknown; urls?: unknown; request?: { url?: unknown } }>(event: E): E {
  if (event.type !== 'replay_event') return event
  if (Array.isArray(event.urls)) event.urls = event.urls.map((u) => (typeof u === 'string' ? scrubUrl(u) : u))
  if (event.request && typeof event.request.url === 'string') event.request.url = scrubUrl(event.request.url)
  return event
}

/**
 * One recorded replay event. Custom events (breadcrumbs, request and
 * navigation spans) and the page's own address are cleaned; DOM snapshots are
 * left to the SDK's masking.
 */
export function scrubReplayRecordingEvent<E extends { type?: unknown; data?: unknown }>(event: E): E {
  // rrweb: 4 = Meta (the page address), 5 = Custom (breadcrumbs and spans).
  if (event.type === 4 || event.type === 5) event.data = scrubDeep(event.data)
  return event
}

function scrubExtra(value: unknown, depth: number): unknown {
  if (typeof value === 'string') return scrubEmails(value)
  if (depth >= 3 || value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map((item) => scrubExtra(item, depth + 1))
  const out: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) out[key] = scrubExtra(item, depth + 1)
  return out
}
