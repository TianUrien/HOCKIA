/**
 * What a member types in Search never reaches an analytics provider.
 *
 * The Privacy Policy says the text of searches is deleted within 90 days. Our
 * database clears it on its own clock; a copy at Google Analytics or PostHog
 * would outlive that. Three doors, one test each: the search event, the page
 * address, and everything the PostHog library sends by itself.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { providerSafeProperties, sanitizePath, sanitizeUrl } from '@/lib/analyticsSanitizers'
import { scrubBreadcrumb, scrubEvent, scrubReplayEvent, scrubReplayRecordingEvent, scrubText, scrubUrl } from '@/lib/sentryScrub'
import shortlistsSource from '@/hooks/useShortlists.ts?raw'
import scoutingSource from '@/hooks/useScouting.ts?raw'

const UUID = '9a34cbdf-10f9-48f5-89d6-fc071db95c60'

describe('addresses lose typed text', () => {
  it('drops q from a search address, name and value', () => {
    expect(sanitizePath('/search?q=maria%20lopez')).toBe('/search')
    expect(sanitizePath('/community?tab=people&q=juan')).toBe('/community?tab=people')
    expect(sanitizePath('/discover?q=who%20is%20x&from=home')).toBe('/discover?from=home')
  })

  it('drops the other typed-text names too, in any case', () => {
    expect(sanitizePath('/x?query=a&search=b&search_term=c&term=d&Q=e&keep=1')).toBe('/x?keep=1')
  })

  it('still replaces ids, and leaves other parameters alone', () => {
    expect(sanitizePath(`/players/id/${UUID}?tab=career&q=x`)).toBe('/players/id/:id?tab=career')
    expect(sanitizePath('/opportunities?country=es')).toBe('/opportunities?country=es')
  })

  it('drops a fragment, which can repeat the query', () => {
    expect(sanitizePath('/search?q=ana#q=ana')).toBe('/search')
  })

  it('cleans a full address and keeps its origin', () => {
    expect(sanitizeUrl('https://inhockia.com/search?q=maria')).toBe('https://inhockia.com/search')
    expect(sanitizeUrl(`https://inhockia.com/clubs/id/${UUID}`)).toBe('https://inhockia.com/clubs/id/:id')
    expect(sanitizeUrl('not an address')).toBe('not an address')
  })
})

describe('addresses in error reports', () => {
  it('drop what was typed and keep the rest', () => {
    expect(scrubUrl('https://inhockia.com/search?q=maria%20lopez')).toBe('https://inhockia.com/search')
    expect(scrubUrl('https://inhockia.com/community?tab=people&Query=juan')).toBe('https://inhockia.com/community?tab=people')
    expect(scrubUrl('/discover?q=hello&from=home#q=hello')).toBe('/discover?from=home')
  })
})

describe('what our own code attaches to an error report', () => {
  it('loses email addresses, at any depth we use, and keeps the rest', () => {
    const event = scrubEvent({
      type: undefined,
      extra: { email: 'jane@example.com', attempt: 2, detail: { to: ['a@b.co', 'x'], note: 'sent to jane@example.com' } },
    } as never) as { extra: Record<string, unknown> }
    expect(event.extra).toEqual({
      email: '[REDACTED_EMAIL]',
      attempt: 2,
      detail: { to: ['[REDACTED_EMAIL]', 'x'], note: 'sent to [REDACTED_EMAIL]' },
    })
  })
})

describe('event properties for a provider', () => {
  it('removes the typed text and keeps the numbers', () => {
    expect(providerSafeProperties({ search_type: 'members', search_term: 'maria', result_count: 3 }))
      .toEqual({ search_type: 'members', result_count: 3 })
    expect(providerSafeProperties({ query: 'maria', position: 1, result_type: 'person' }))
      .toEqual({ position: 1, result_type: 'person' })
  })

  it('cleans the addresses the library adds, also inside $set and $set_once', () => {
    expect(providerSafeProperties({
      $current_url: 'https://inhockia.com/search?q=maria',
      $pathname: '/search',
      $referrer: 'https://inhockia.com/community?q=juan&tab=people',
      $session_entry_url: 'https://inhockia.com/search?q=maria',
      $session_entry_pathname: '/search',
      $set_once: { $initial_current_url: 'https://inhockia.com/discover?q=hello', $initial_referrer: '$direct' },
    })).toEqual({
      $current_url: 'https://inhockia.com/search',
      $pathname: '/search',
      $referrer: 'https://inhockia.com/community?tab=people',
      $session_entry_url: 'https://inhockia.com/search',
      $session_entry_pathname: '/search',
      $set_once: { $initial_current_url: 'https://inhockia.com/discover', $initial_referrer: '$direct' },
    })
  })

  it('does not change the object it was given', () => {
    const given = { search_term: 'maria', n: 1 }
    providerSafeProperties(given)
    expect(given).toEqual({ search_term: 'maria', n: 1 })
  })
})

describe('the search event sent to Google Analytics', () => {
  const gtag = vi.fn()
  beforeEach(() => {
    gtag.mockClear()
    ;(window as unknown as { gtag: typeof gtag }).gtag = gtag
  })
  afterEach(() => {
    delete (window as unknown as { gtag?: unknown }).gtag
    vi.resetModules()
  })

  it('carries the kind of search and no text', async () => {
    vi.doMock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }))
    const { trackSearch } = await import('@/lib/analytics')
    trackSearch('members')
    const sent = JSON.stringify(gtag.mock.calls)
    expect(sent).toContain('members')
    expect(sent).not.toContain('search_term')
  })
})

// Each test loads the modules afresh, which takes seconds on a busy machine.
describe('what PostHog is given', { timeout: 20_000 }, () => {
  const state = vi.hoisted(() => ({
    captures: [] as Array<{ event: string; props?: Record<string, unknown> }>,
    beforeSend: null as null | ((e: Record<string, unknown>) => Record<string, unknown> | null),
    initOptions: null as null | Record<string, unknown>,
  }))

  beforeEach(() => {
    state.captures = []
    state.beforeSend = null
    vi.resetModules()
    vi.doMock('@/lib/cookieConsent', () => ({ hasAnalyticsConsent: () => true, getConsentStatus: () => 'accepted' }))
    vi.doMock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }))
    vi.doMock('@/lib/analyticsIdentity', () => ({ getAnonymousId: () => 'anon-test' }))
    vi.doMock('@/lib/logger', () => ({ logger: { debug: vi.fn(), error: vi.fn() } }))
    vi.doMock('posthog-js', () => {
      const fake = {
        init: (_key: string, opts: { loaded?: (ph: unknown) => void; before_send?: typeof state.beforeSend }) => {
          state.beforeSend = opts.before_send ?? null
          state.initOptions = opts as Record<string, unknown>
          opts.loaded?.(fake)
          return fake
        },
        capture: (event: string, props?: Record<string, unknown>) => state.captures.push({ event, props }),
        identify: vi.fn(),
        reset: vi.fn(),
        getFeatureFlag: () => undefined,
      }
      return { default: fake }
    })
    Object.defineProperty(window.navigator, 'webdriver', { value: false, configurable: true })
  })
  afterEach(() => { vi.resetModules() })
  // Only at the end: vitest resolves a pending unmock and the next test's mock
  // side by side, so between tests the unmock could win and load the real library.
  afterAll(() => { vi.doUnmock('posthog-js') })

  it('a mirrored search event arrives without the text', async () => {
    const ph = await import('@/lib/posthog')
    ph.initPostHog()
    await vi.waitFor(() => expect(state.beforeSend).not.toBeNull(), { timeout: 15_000 })
    ph.phCapture('search', { search_type: 'members', search_term: 'maria lopez', result_count: 2 })
    await vi.waitFor(() => expect(state.captures.length).toBe(1), { timeout: 15_000 })
    expect(state.captures[0]).toEqual({ event: 'search', props: { search_type: 'members', result_count: 2 } })
  })

  it('the hook cleans what the library adds by itself', async () => {
    const ph = await import('@/lib/posthog')
    ph.initPostHog()
    await vi.waitFor(() => expect(state.beforeSend).not.toBeNull(), { timeout: 15_000 })
    const out = state.beforeSend!({
      event: 'cta_click',
      properties: { $current_url: 'https://inhockia.com/search?q=maria', query: 'maria', button: 'x' },
      $set_once: { $initial_current_url: 'https://inhockia.com/search?q=maria' },
    })
    expect(out).toEqual({
      event: 'cta_click',
      properties: { $current_url: 'https://inhockia.com/search', button: 'x' },
      $set_once: { $initial_current_url: 'https://inhockia.com/search' },
    })
  })

  it('the flags request is off: it skips the hook and carries the first address', async () => {
    const ph = await import('@/lib/posthog')
    ph.initPostHog()
    await vi.waitFor(() => expect(state.initOptions).not.toBeNull(), { timeout: 15_000 })
    expect(state.initOptions!.advanced_disable_flags).toBe(true)
  })

  it("Google's second config sends no page view of its own", async () => {
    const gtag = vi.fn()
    ;(window as unknown as { gtag: typeof gtag }).gtag = gtag
    const { setUserProperties } = await import('@/lib/analytics')
    await setUserProperties('00000000-0000-4000-8000-000000000001', 'club')
    const config = gtag.mock.calls.find((call) => call[0] === 'config')
    expect(config?.[2]).toMatchObject({ send_page_view: false })
    delete (window as unknown as { gtag?: unknown }).gtag
  })
})

describe('the event for a new list', () => {
  // The name of a list is the club's own words (or a role title). The event
  // says a list was made, with its id; it never carries the name.
  it.each([['useShortlists', shortlistsSource], ['useScouting', scoutingSource]])('%s sends no name', (_file, source) => {
    const calls = (source as string).split('\n').filter((line) => line.includes("trackDbEvent('shortlist.created'"))
    expect(calls.length).toBe(1)
    expect(calls[0]).not.toMatch(/\bname\b/)
  })
})

describe('Sentry: every place an address travels', () => {
  // Found by the real-browser proof on staging (2026-12-24): the first fix
  // cleaned `url`, `to` and `from` only, and the made-up word still reached
  // Sentry through the four doors below.
  const PAGE = 'https://inhockia.com/search?q=maria%20lopez'
  const CLEAN = 'https://inhockia.com/search'

  it('a database read loses its filter values and keeps their names', () => {
    expect(scrubUrl('https://x.supabase.co/rest/v1/profiles?select=id%2Cname&full_name=ilike.*maria*&limit=20'))
      .toBe('https://x.supabase.co/rest/v1/profiles?select&full_name&limit')
    expect(scrubUrl('https://x.supabase.co/functions/v1/nl-search')).toBe('https://x.supabase.co/functions/v1/nl-search')
  })

  it("another service's request keeps parameter names only", () => {
    // Google's own request repeats the page address and the search term.
    expect(scrubUrl('https://region1.google-analytics.com/g/collect?v=2&en=view_search_results&dl=https%3A%2F%2Finhockia.com%2Fsearch%3Fq%3Dmaria&ep.search_term=maria'))
      .toBe('https://region1.google-analytics.com/g/collect?v&en&dl&ep.search_term')
    expect(scrubUrl('//cdn.example.com/a.js?x=maria')).toBe('//cdn.example.com/a.js?x')
    // Pages of our own app keep theirs.
    expect(scrubUrl('https://www.inhockia.com/opportunities?tab=open')).toBe('https://www.inhockia.com/opportunities?tab=open')
    expect(scrubUrl('https://staging.inhockia.com/opportunities?tab=open')).toBe('https://staging.inhockia.com/opportunities?tab=open')
    expect(scrubUrl('capacitor://localhost/opportunities?tab=open')).toBe('capacitor://localhost/opportunities?tab=open')
    expect(scrubUrl('http://localhost:5173/opportunities?tab=open')).toBe('http://localhost:5173/opportunities?tab=open')
    expect(scrubUrl('/opportunities?tab=open')).toBe('/opportunities?tab=open')
    expect(scrubUrl('https://inhockia.com.evil.example/x?tab=open')).toBe('https://inhockia.com.evil.example/x?tab')
  })

  it('text with an address inside is cleaned, and a bare query too', () => {
    expect(scrubText(`GET ${PAGE}`)).toBe(`GET ${CLEAN}`)
    expect(scrubText('?q=maria&tab=people')).toBe('?tab')
    expect(scrubText('?full_name=ilike.*maria*&limit=20')).toBe('?full_name&limit')
    expect(scrubText('?q=maria')).toBe('')
    expect(scrubText('route./search')).toBe('route./search')
    expect(scrubText('see /search?q=maria and (/community?q=maria now')).toBe('see /search and (/community now')
    expect(scrubText('a.b/c?q=1')).toBe('a.b/c?q=1')
    expect(scrubText('Loading chunk 12 failed (3/4)')).toBe('Loading chunk 12 failed (3/4)')
  })

  it('our navigation breadcrumb: the search field', () => {
    const crumb = scrubBreadcrumb({ category: 'navigation', message: 'route./search', data: { pathname: '/search', search: '?q=maria' } })
    expect(crumb.data).toEqual({ pathname: '/search', search: '' })
  })

  it('a performance report: page address, span descriptions and span data', () => {
    const event = scrubEvent({
      type: 'transaction',
      contexts: { trace: { data: { 'url.full': PAGE, 'url.path': '/search', 'sentry.op': 'pageload' } } },
      spans: [
        { description: PAGE, op: 'browser.request', data: { 'sentry.op': 'browser.request' } },
        { description: 'GET https://x.supabase.co/rest/v1/profiles?full_name=ilike.*maria*', op: 'http.client', data: { 'http.url': 'https://x.supabase.co/rest/v1/profiles?full_name=ilike.*maria*', 'http.query': '?full_name=ilike.*maria*', 'url.query': 'full_name=ilike.*maria*&limit=20', 'http.response.status_code': 200 } },
      ],
    } as never) as unknown as { contexts: { trace: { data: Record<string, unknown> } }; spans: Array<{ description: string; data: Record<string, unknown> }> }
    expect(JSON.stringify(event)).not.toContain('maria')
    expect(event.contexts.trace.data).toEqual({ 'url.full': CLEAN, 'url.path': '/search', 'sentry.op': 'pageload' })
    expect(event.spans[0].description).toBe(CLEAN)
    expect(event.spans[1].description).toBe('GET https://x.supabase.co/rest/v1/profiles?full_name')
    expect(event.spans[1].data['http.response.status_code']).toBe(200)
    expect(event.spans[1].data['url.query']).toBe('full_name&limit')
  })

  it('a replay event: the addresses it lists', () => {
    const event = scrubReplayEvent({ type: 'replay_event', urls: [PAGE, 'https://inhockia.com/home'], request: { url: PAGE } })
    expect(event).toEqual({ type: 'replay_event', urls: [CLEAN, 'https://inhockia.com/home'], request: { url: CLEAN } })
    const other = { type: 'transaction', urls: [PAGE] }
    expect(scrubReplayEvent(other)).toBe(other)
  })

  it('a replay recording: the page address and custom events, snapshots untouched', () => {
    expect(scrubReplayRecordingEvent({ type: 4, data: { href: PAGE, width: 390 } })).toEqual({ type: 4, data: { href: CLEAN, width: 390 } })
    expect(scrubReplayRecordingEvent({ type: 5, data: { tag: 'performanceSpan', payload: { op: 'navigation.push', description: PAGE } } }))
      .toEqual({ type: 5, data: { tag: 'performanceSpan', payload: { op: 'navigation.push', description: CLEAN } } })
    const snapshot = { type: 2, data: { node: { id: 1 } } }
    expect(scrubReplayRecordingEvent(snapshot)).toBe(snapshot)
    expect(snapshot.data).toEqual({ node: { id: 1 } })
  })
})
