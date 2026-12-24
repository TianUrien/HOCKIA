/**
 * The Cloudflare Worker answers with the rules of vercel.json
 * (docs/engineering/web-move-to-cloudflare-plan.md, section 4). These tests
 * replay every rewrite, redirect and header rule through the Worker with the
 * build's files faked, so a rule that the Worker cannot read, or reads
 * differently, fails here and not on the new host.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handle, sharedMaxAge, visitorCacheControl, type AnswerCache, type WorkerEnv } from '../../worker/index'
import { compileRules, compileSource, fillDestination, type VercelConfig } from '../../worker/vercelRules'
import { setSiteFileFetcher } from '../../api/_publicData'

const root = path.resolve(__dirname, '../..')
const vercel = JSON.parse(readFileSync(path.join(root, 'vercel.json'), 'utf8')) as Required<VercelConfig>
const rules = compileRules(vercel)

const UUID = '0f8fad5b-d9cb-469f-a165-70867728950e'
const SHELL = '<!doctype html><html lang="en"><head><title>Hockia</title><meta name="description" content="x" /></head><body><div id="root"></div></body></html>'
const HOME = SHELL.replace('<div id="root">', '<div id="root">PAINTED HOME')

/** The files of a build, as Cloudflare would hold them. */
const FILES: Record<string, string> = {
  '/index.html': HOME,
  '/es/index.html': HOME.replace('PAINTED HOME', 'PAINTED HOME ES'),
  '/app.html': SHELL,
  '/site/about.html': SHELL.replace('<div id="root">', '<div id="root">__PRERENDERED_PAGE__'),
}
const asked: string[] = []
const env: WorkerEnv = {
  ASSETS: {
    async fetch(input) {
      const p = new URL(input instanceof Request ? input.url : String(input)).pathname
      asked.push(p)
      const body = FILES[p]
      return body === undefined
        ? new Response('missing', { status: 404 })
        : new Response(body, { status: 200, headers: { 'content-type': 'text/html', 'cache-control': 'public, max-age=0, must-revalidate' } }) // no charset, as Cloudflare answers
    },
  },
}

const outside: string[] = []
beforeEach(() => {
  asked.length = 0
  outside.length = 0
  // The database provider and the sitemap: every outside call fails softly, as the functions expect.
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : String(input)
    outside.push(url)
    if (url.includes('/functions/v1/sitemap')) return new Response('<urlset/>', { status: 200, headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600, s-maxage=3600' } })
    return new Response('{}', { status: 500 })
  }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  setSiteFileFetcher(null)
  delete process.env.INDEXNOW_KEY
  delete process.env.VITE_SUPABASE_URL
  delete process.env.VITE_SUPABASE_ANON_KEY
})

const get = (address: string, init?: RequestInit & { cf?: { country?: string } }) => {
  const req = new Request(`https://inhockia.com${address}`.replace('https://inhockia.comhttps://', 'https://'), init)
  if (init?.cf) Object.defineProperty(req, 'cf', { value: init.cf })
  return handle(req, env)
}

describe('route patterns of vercel.json', () => {
  it('every source in the file compiles', () => {
    for (const r of [...vercel.rewrites, ...vercel.redirects, ...vercel.headers]) expect(() => compileSource(r.source)).not.toThrow()
  })

  it('refuses syntax it does not read, instead of ignoring the rule', () => {
    expect(() => compileSource('/files/*')).toThrow()
    expect(() => compileSource('/a|b')).toThrow()
    expect(() => compileRules({ headers: [{ source: '/(.*)', has: [{ type: 'cookie', value: 'x' }], headers: [] }] })).toThrow()
  })

  it('reads segments, regex segments, rests and plain groups', () => {
    expect(compileSource('/a/:id').exec('/a/7')?.groups).toEqual({ id: '7' })
    expect(compileSource('/a/:id').test('/a/7/8')).toBe(false)
    expect(compileSource('/:key([0-9a-f]{32}).txt').test(`/${'a'.repeat(32)}.txt`)).toBe(true)
    expect(compileSource('/:key([0-9a-f]{32}).txt').test(`/${'a'.repeat(32)}xtxt`)).toBe(false)
    expect(compileSource('/b/:rest*').exec('/b/x/y')?.groups).toEqual({ rest: 'x/y' })
    expect(compileSource('/(admin|home)(/.*)?').test('/home/feed')).toBe(true)
    expect(compileSource('/(admin|home)(/.*)?').test('/homepage')).toBe(false)
    expect(fillDestination('/api/x?id=:id', { id: '7' })).toBe('/api/x?id=7')
    expect(fillDestination('/b/:rest*', { rest: 'x/y' })).toBe('/b/x/y')
    expect(fillDestination('https://example.com/functions/v1/sitemap', {})).toBe('https://example.com/functions/v1/sitemap')
  })
})

describe('rewrites, one by one', () => {
  const cases: [string, string | null][] = [
    ['/api/sitemap.xml', 'functions/v1/sitemap'],
    [`/opportunities/${UUID}`, `/api/opportunity-page?id=${UUID}`],
    ['/opportunities/in/argentina', '/api/opportunities-country?country=argentina'],
    ['/opportunities/argentina', '/api/opportunities-country?word=argentina'],
    ['/opportunities/applications', '/app.html'],
    ['/opportunities/new', '/app.html'],
    [`/opportunities/${UUID}/applicants`, '/app.html'],
    [`/world/clubs/${UUID}`, `/api/world-page?club=${UUID}`],
    ['/world/ar', '/api/world-page?country=ar'],
    [`/${'ab12'.repeat(8)}.txt`, `/api/indexnow-key?key=${'ab12'.repeat(8)}`],
    ['/home', '/app.html'],
    ['/auth/callback', '/app.html'],
    ['/verify-email', '/app.html'],
    ['/reset-password', '/app.html'],
    ['/email-action', '/app.html'],
    ['/players/some-name', '/app.html'],
    ['/', '/app.html'],
    ['/assets/index-abc123.js', null],
    ['/assets/', null],
  ]
  for (const p of ['/opportunities', '/community', '/world', '/marketplace', '/developers', '/about', '/faq', '/es/about', '/es/faq', '/es/developers', '/terms', '/privacy-policy', '/signup', '/signup/email', '/signin', '/juniors-waitlist']) {
    cases.push([p, `/api/page-head?path=${p}`])
  }
  it.each(cases)('%s', (address, expected) => {
    const got = rules.rewriteFor(address)
    if (expected === null) expect(got).toBeNull()
    else if (expected.startsWith('/')) expect(got).toBe(expected)
    else expect(got).toContain(expected)
  })

  it('covers every rewrite in the file', () => {
    // 27 today. A new rule needs its own line in the list above.
    expect(vercel.rewrites).toHaveLength(27)
    expect(vercel.redirects).toHaveLength(3)
  })
})

describe('what the Worker answers', () => {
  it('"/" is the painted home page, "/es" the Spanish one, never the shell', async () => {
    expect(await (await get('/')).text()).toContain('PAINTED HOME')
    expect(await (await get('/es')).text()).toContain('PAINTED HOME ES')
    expect(await (await get('/es/')).text()).toContain('PAINTED HOME ES')
  })

  it('an app address gets the shell with 200, read from the build, with no outside call', async () => {
    for (const p of ['/home', '/auth/callback?code=abc', '/verify-email', '/reset-password', '/email-action?t=1', '/messages/123', '/no-such-page-xyz']) {
      const res = await get(p)
      expect(res.status).toBe(200)
      expect(res.headers.get('content-type')).toContain('text/html')
      expect(await res.text()).toBe(SHELL)
    }
    expect(outside).toEqual([])
  })

  it('a missing file under /assets/ is a 404 with the cache rule of vercel.json, never the shell', async () => {
    const res = await get('/assets/gone-123.js')
    expect(res.status).toBe(404)
    expect(res.headers.get('content-type')).toContain('text/plain')
    // The current host puts the /assets/ rule on its 404 too (measured 2026-12-24).
    const rule = vercel.headers.find((h) => h.source === '/assets/(.*)')!
    expect(res.headers.get('cache-control')).toBe(rule.headers.find((h) => h.key === 'Cache-Control')!.value)
    expect(await res.text()).not.toContain('<html')
  })

  it('a file rule that points to itself is a 404 when the file is not in the build', async () => {
    expect((await get('/llms.txt')).status).toBe(404)
  })

  it('redirects: the three of the file, with the same status and target', async () => {
    const sitemap = await get('/sitemap.xml')
    expect([sitemap.status, sitemap.headers.get('location')]).toEqual([301, '/api/sitemap.xml'])
    const brand = await get('/brands/playr')
    expect([brand.status, brand.headers.get('location')]).toEqual([301, '/brands/hockia'])
    const deep = await get('/brands/playr/products/1')
    expect([deep.status, deep.headers.get('location')]).toEqual([301, '/brands/hockia/products/1'])
  })

  it('www goes to the bare domain with the path and the query kept', async () => {
    const res = await get('https://www.inhockia.com/about?x=1')
    expect([res.status, res.headers.get('location')]).toEqual([301, 'https://inhockia.com/about?x=1'])
  })

  it('the sitemap is fetched from the address in the file and passed on with its type', async () => {
    const res = await get('/api/sitemap.xml')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/xml; charset=utf-8')
    expect(await res.text()).toBe('<urlset/>')
    expect(outside).toHaveLength(1)
  })

  it('a page function gets the shell from the build and answers as on the current host', async () => {
    const res = await get('/terms')
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(html).toContain('<link rel="canonical" href="https://inhockia.com/terms"')
    expect(asked).toContain('/app.html')
    // The shared-cache part is for the host; the visitor gets the rest.
    expect(res.headers.get('cache-control')).toBe('public')
  })

  it('a painted page starts from its own file, and from the shell when the build has none', async () => {
    expect(await (await get('/about')).text()).toContain('__PRERENDERED_PAGE__')
    const faq = await get('/faq')
    expect(faq.status).toBe(200)
    expect(asked).toContain('/site/faq.html')
    expect(await faq.text()).not.toContain('__PRERENDERED_PAGE__')
  })

  it('a role that cannot be read is the shell marked noindex, 200', async () => {
    const res = await get(`/opportunities/${UUID}`)
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('noindex')
  })

  it('the country comes from Cloudflare, and a visitor cannot send their own', async () => {
    const res = await get('/api/geo', { cf: { country: 'NZ' }, headers: { 'x-vercel-ip-country': 'FR' } })
    expect(await res.json()).toEqual({ country: 'NZ' })
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(await (await get('/api/geo', { headers: { 'x-vercel-ip-country': 'FR' } })).json()).toEqual({ country: null })
    expect(await (await get('/api/geo', { cf: { country: 'T1' } })).json()).toEqual({ country: null })
    expect(await (await get('/api/geo', { cf: { country: 'XX' } })).json()).toEqual({ country: null })
  })

  it('the native apps may ask for the country from their own origin', async () => {
    const res = await get('/api/geo', { method: 'OPTIONS', headers: { origin: 'capacitor://localhost' } })
    expect(res.status).toBe(204)
    expect(res.headers.get('access-control-allow-origin')).toBe('capacitor://localhost')
  })

  it("the visitor's address is passed to the database provider, not one the visitor wrote", async () => {
    process.env.VITE_SUPABASE_URL = 'https://db.example'
    process.env.VITE_SUPABASE_ANON_KEY = 'anon'
    await get('/opportunities', { headers: { 'cf-connecting-ip': '203.0.113.7', 'x-forwarded-for': '198.51.100.1', 'x-forwarded-host': 'evil.example' } })
    const calls = vi.mocked(fetch).mock.calls.filter(([u]) => String(u).includes('public-opportunities'))
    expect(calls).toHaveLength(1)
    expect((calls[0][1]?.headers as Record<string, string>)['x-forwarded-for']).toBe('203.0.113.7')
  })

  it('the IndexNow key file answers only for the configured key', async () => {
    const key = 'ab12'.repeat(8)
    expect((await get(`/${key}.txt`)).status).toBe(404)
    process.env.INDEXNOW_KEY = key
    const res = await get(`/${key}.txt`)
    expect([res.status, await res.text()]).toEqual([200, key])
  })
})

describe('headers on the Worker\'s answers', () => {
  const security = vercel.headers.find((h) => h.source === '/(.*)' && !h.has)!.headers

  it('every answer carries the security headers of the file and the transport header', async () => {
    for (const p of ['/', '/home', '/about', '/api/geo', '/assets/gone.js', '/sitemap.xml']) {
      const res = await get(p)
      for (const h of security) expect(res.headers.get(h.key), `${h.key} on ${p}`).toBe(h.value)
      expect(res.headers.get('strict-transport-security')).toBe('max-age=63072000')
    }
  })

  it('a static file can be read from any origin, a function answer or a missing file cannot', async () => {
    // What the current host does (measured 2026-12-24); the native apps run on another origin.
    for (const p of ['/', '/home']) expect((await get(p)).headers.get('access-control-allow-origin'), p).toBe('*')
    for (const p of ['/assets/gone.js', '/sitemap.xml']) expect((await get(p)).headers.get('access-control-allow-origin'), p).toBeNull()
    expect(readFileSync(path.join(root, 'public/_headers'), 'utf8')).toContain('/*\n  Access-Control-Allow-Origin: *')
  })

  it('private app addresses are noindex, public ones are not', async () => {
    for (const p of ['/admin', '/admin/users', '/home', '/settings/account', '/auth/callback', '/reset-password', '/l/abc', '/invite/abc', '/players/id/123', '/opportunities/new', `/opportunities/${UUID}/applicants`, '/signup/email']) {
      expect((await get(p)).headers.get('x-robots-tag'), p).toBe('noindex, nofollow')
    }
    for (const p of ['/', '/about', '/terms', '/opportunities', '/world', '/players/some-name']) {
      expect((await get(p)).headers.get('x-robots-tag'), p).toBeNull()
    }
  })

  it('staging and Cloudflare test addresses are noindex on every path', async () => {
    expect((await get('https://staging.inhockia.com/about')).headers.get('x-robots-tag')).toBe('noindex, nofollow')
    expect((await get('https://hockia-web-staging.example.workers.dev/about')).headers.get('x-robots-tag')).toBe('noindex, nofollow')
    expect((await get('https://app.inhockia.com/about')).headers.get('x-robots-tag')).toBeNull()
  })

  it('every page names its charset, painted or shell', async () => {
    for (const p of ['/', '/es', '/home', '/settings/account', '/clubs/some-club', '/about', '/terms']) {
      expect((await get(p)).headers.get('content-type')?.toLowerCase(), p).toBe('text/html; charset=utf-8')
    }
  })

  it('a function keeps its own content type', async () => {
    expect((await get('/api/geo')).headers.get('content-type')).toBe('application/json')
  })
})

describe('stored answers', () => {
  function memoryCache(): AnswerCache & { size(): number } {
    const store = new Map<string, Response>()
    return {
      async match(key) { return store.get(key.url)?.clone() },
      async put(key, response) { store.set(key.url, response) },
      size: () => store.size,
    }
  }
  const viaCache = (address: string, cache: AnswerCache) => handle(new Request(`https://inhockia.com${address}`), env, null, cache)

  it('reads the time to keep from the function, and never for private answers', () => {
    expect(sharedMaxAge('public, s-maxage=600, stale-while-revalidate=3600')).toBe(600)
    expect(sharedMaxAge('private, no-store')).toBe(0)
    expect(sharedMaxAge('no-store')).toBe(0)
    expect(sharedMaxAge(null)).toBe(0)
    expect(visitorCacheControl('public, s-maxage=600, stale-while-revalidate=3600')).toBe('public')
    expect(visitorCacheControl('private, no-store')).toBe('private, no-store')
  })

  it('a second visit to a page is answered without running the function, with the same headers', async () => {
    const cache = memoryCache()
    const first = await viaCache('/terms', cache)
    const before = asked.length
    const second = await viaCache('/terms', cache)
    expect(asked.length).toBe(before)
    expect(await second.text()).toBe(await first.text())
    expect(second.headers.get('cache-control')).toBe('public')
    expect(second.headers.get('x-visitor-cache-control')).toBeNull()
    expect(second.headers.get('content-security-policy')).toBe(first.headers.get('content-security-policy'))
  })

  it("never stores the visitor's country, the shell or a failed lookup", async () => {
    const cache = memoryCache()
    await viaCache('/api/geo', cache)
    await viaCache('/home', cache)
    await viaCache('/opportunities/in/argentina', cache) // the roles cannot be read: 503, no-store
    expect(cache.size()).toBe(0)
  })
})

describe('public/_headers, for the files Cloudflare serves without the Worker', () => {
  const text = readFileSync(path.join(root, 'public/_headers'), 'utf8')
  const blocks = new Map<string, Map<string, string>>()
  let current: Map<string, string> | null = null
  for (const line of text.split('\n')) {
    if (!line.trim() || line.startsWith('#')) continue
    if (!/^\s/.test(line)) { current = new Map(); blocks.set(line.trim(), current); continue }
    const at = line.indexOf(':')
    current!.set(line.slice(0, at).trim(), line.slice(at + 1).trim())
  }

  it('stays inside Cloudflare\'s limits', () => {
    expect(blocks.size).toBeLessThanOrEqual(100)
    for (const line of text.split('\n')) expect(line.length).toBeLessThanOrEqual(2000)
  })

  it('gives every file the security headers of vercel.json, word for word', () => {
    const all = blocks.get('/*')!
    for (const h of vercel.headers.find((x) => x.source === '/(.*)' && !x.has)!.headers) expect(all.get(h.key)).toBe(h.value)
    expect(all.get('Strict-Transport-Security')).toBe('max-age=63072000')
  })

  it('carries each header rule of vercel.json that is about a file', () => {
    for (const source of ['/robots.txt', '/llms.txt', '/.well-known/apple-app-site-association', '/.well-known/assetlinks.json']) {
      const rule = vercel.headers.find((h) => h.source === source)!
      // The current host adds the charset on its own; this file has to say it.
      for (const h of rule.headers) expect(blocks.get(source)?.get(h.key)?.replace('; charset=utf-8', ''), source).toBe(h.value.replace('; charset=utf-8', ''))
    }
    for (const page of ['/*.html', '/manifest.json', '/robots.txt', '/.well-known/assetlinks.json']) {
      expect(blocks.get(page)?.get('Content-Type'), page).toContain('; charset=utf-8')
    }
    expect(blocks.get('/site/*')?.get('X-Robots-Tag')).toBe('noindex, nofollow')
    expect(blocks.get('https://staging.inhockia.com/*')?.get('X-Robots-Tag')).toBe('noindex, nofollow')
    const assets = vercel.headers.find((h) => h.source.startsWith('/assets/'))!
    for (const h of assets.headers) expect(blocks.get('/assets/*')?.get(h.key)).toBe(h.value)
  })

  it('knows every header rule of vercel.json: a new one is placed here or in the Worker on purpose', () => {
    // 13, plus the browser cache for /assets/ (one hour).
    const known = vercel.headers.filter((h) => !h.source.startsWith('/assets/'))
    expect(known).toHaveLength(13)
  })
})
