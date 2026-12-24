/**
 * What a member types in Search never reaches an analytics provider.
 *
 * The Privacy Policy says the text of searches is deleted within 90 days. Our
 * database clears it on its own clock; a copy at Google Analytics or PostHog
 * would outlive that. Three doors, one test each: the search event, the page
 * address, and everything the PostHog library sends by itself.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { providerSafeProperties, sanitizePath, sanitizeUrl } from '@/lib/analyticsSanitizers'
import { scrubEvent, scrubUrl } from '@/lib/sentryScrub'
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

describe('what PostHog is given', () => {
  const state = vi.hoisted(() => ({
    captures: [] as Array<{ event: string; props?: Record<string, unknown> }>,
    beforeSend: null as null | ((e: Record<string, unknown>) => Record<string, unknown> | null),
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
  afterEach(() => {
    vi.doUnmock('posthog-js')
    vi.resetModules()
  })

  it('a mirrored search event arrives without the text', async () => {
    const ph = await import('@/lib/posthog')
    ph.initPostHog()
    await vi.waitFor(() => expect(state.beforeSend).not.toBeNull())
    ph.phCapture('search', { search_type: 'members', search_term: 'maria lopez', result_count: 2 })
    await vi.waitFor(() => expect(state.captures.length).toBe(1))
    expect(state.captures[0]).toEqual({ event: 'search', props: { search_type: 'members', result_count: 2 } })
  })

  it('the hook cleans what the library adds by itself', async () => {
    const ph = await import('@/lib/posthog')
    ph.initPostHog()
    await vi.waitFor(() => expect(state.beforeSend).not.toBeNull())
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
