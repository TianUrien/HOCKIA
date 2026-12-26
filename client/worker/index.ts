/**
 * Cloudflare Worker for the web (docs/engineering/web-move-to-cloudflare-plan.md).
 *
 * Files of the build are served by Cloudflare before this code runs, and
 * cost nothing. This code answers only what is not a file, with the rules of
 * vercel.json read as they are (worker/vercelRules.ts), in the order the
 * current host applies them:
 *   1. www to the bare domain
 *   2. redirects
 *   3. the page functions at their own /api addresses
 *   4. a folder's index.html ("/" and "/es")
 *   5. rewrites: a page function, the sitemap on the database provider, or
 *      the app shell for every other path that is not under /assets/
 *   6. 404
 * Every answer gets the header rules of vercel.json for its path, because
 * Cloudflare's _headers file covers files only.
 *
 * The six functions in api/ are called unchanged. What they read from the
 * current host is given to them under the same names: the visitor's country
 * and address as request headers, the site's own files through
 * setSiteFileFetcher, and the environment through process.env (nodejs_compat).
 */
// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- an ambient declaration cannot be imported
/// <reference path="./json.d.ts" />
import vercelConfig from '../vercel.json'
import geo from '../api/geo'
import indexNowKey from '../api/indexnow-key'
import opportunitiesCountry from '../api/opportunities-country'
import opportunityPage from '../api/opportunity-page'
import pageHead from '../api/page-head'
import worldPage from '../api/world-page'
import { setSiteFileFetcher } from '../api/_publicData'
import { compileRules, type VercelConfig } from './vercelRules'

interface AssetsBinding { fetch(input: Request | URL | string): Promise<Response> }
export interface WorkerEnv { ASSETS: AssetsBinding }
interface WaitContext { waitUntil(promise: Promise<unknown>): void }
/** The part of Cloudflare's cache this Worker uses. Absent in unit tests. */
export interface AnswerCache {
  match(key: Request): Promise<Response | undefined>
  put(key: Request, response: Response): Promise<void>
}
type Handler = (req: Request) => Response | Promise<Response>

const HANDLERS: Record<string, Handler> = {
  '/api/geo': geo,
  '/api/indexnow-key': indexNowKey,
  '/api/opportunities-country': opportunitiesCountry,
  '/api/opportunity-page': opportunityPage,
  '/api/page-head': pageHead,
  '/api/world-page': worldPage,
}
/** The visitor's country must never be stored, and the key file is tiny. */
const NEVER_STORED = new Set(['/api/geo', '/api/indexnow-key'])

const rules = compileRules(vercelConfig as VercelConfig)

/** The current host adds this to every answer; vercel.json does not carry it. */
const HSTS = 'max-age=63072000'
/** Kept on a stored answer so that the visitor gets the same header on a stored answer as on a fresh one. */
const VISITOR_CACHE_CONTROL = 'x-visitor-cache-control'
const REVALIDATE = 'public, max-age=0, must-revalidate'

/** Hosts whose pages search engines must not list: staging and Cloudflare's own test addresses. */
function isTestHost(host: string): boolean {
  return host.endsWith('.workers.dev')
}

function notFound(): Response {
  return new Response('The page could not be found\n\nNOT_FOUND\n', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': REVALIDATE } })
}

/** A file of the build, read through the assets binding with the visitor's validators (304 answers keep working). */
function assetRequest(request: Request, path: string): Request {
  const headers = new Headers()
  for (const name of ['if-none-match', 'if-modified-since', 'accept', 'accept-encoding']) {
    const value = request.headers.get(name)
    if (value) headers.set(name, value)
  }
  return new Request(new URL(path, request.url), { method: request.method === 'HEAD' ? 'HEAD' : 'GET', headers })
}

async function serveFile(request: Request, env: WorkerEnv, path: string): Promise<Response | null> {
  const res = await env.ASSETS.fetch(assetRequest(request, path))
  if (res.status === 404) return null
  // The previous host lets any origin read a static file; keep that, so
  // nothing that fetches one from another origin (the native apps) changes.
  const open = new Response(res.body, res)
  if (!open.headers.has('access-control-allow-origin')) open.headers.set('Access-Control-Allow-Origin', '*')
  // Cloudflare names a page's type without its charset. The painted home page
  // declares it too late in the file for readers that scan only the start.
  if (open.headers.get('content-type')?.trim().toLowerCase() === 'text/html') open.headers.set('Content-Type', 'text/html; charset=utf-8')
  return open
}

/**
 * The request a page function gets: the address the rewrite points to, and
 * the three headers the functions read on the current host. They are always
 * overwritten, so a visitor cannot send their own.
 */
function functionRequest(request: Request, url: URL, destination: string): Request {
  const headers = new Headers(request.headers)
  const cf = (request as Request & { cf?: { country?: string } }).cf
  const country = cf?.country ?? request.headers.get('cf-ipcountry') ?? ''
  if (country) headers.set('x-vercel-ip-country', country)
  else headers.delete('x-vercel-ip-country')
  headers.set('x-forwarded-host', url.host)
  const ip = request.headers.get('cf-connecting-ip')
  if (ip) headers.set('x-forwarded-for', ip)
  else headers.delete('x-forwarded-for')
  headers.delete('x-real-ip')
  return new Request(new URL(destination, url.origin), { method: request.method, headers })
}

/** Seconds a shared cache may keep the answer, from the function's own s-maxage. */
export function sharedMaxAge(cacheControl: string | null): number {
  if (!cacheControl || /\b(no-store|private)\b/i.test(cacheControl)) return 0
  const m = /\bs-maxage=(\d+)/i.exec(cacheControl)
  return m ? Number(m[1]) : 0
}

/** What the visitor's browser is told: the function's header without the shared-cache parts, as the current host sends it. */
export function visitorCacheControl(cacheControl: string | null): string | null {
  if (!cacheControl) return null
  const kept = cacheControl.split(',').map((p) => p.trim()).filter((p) => p && !/^(s-maxage|stale-while-revalidate)=/i.test(p))
  return kept.length > 0 ? kept.join(', ') : null
}

async function runFunction(request: Request, url: URL, destination: string, cache: AnswerCache | null, ctx: WaitContext | null): Promise<Response> {
  const target = new URL(destination, url.origin)
  const handler = HANDLERS[target.pathname]
  if (!handler) return notFound()

  // Stored answers are keyed by the address the visitor asked for, on this host.
  const storable = cache !== null && request.method === 'GET' && !NEVER_STORED.has(target.pathname)
  const key = new Request(url.toString(), { method: 'GET' })
  if (storable) {
    const hit = await cache.match(key)
    if (hit) {
      const again = new Response(hit.body, hit)
      const forVisitor = again.headers.get(VISITOR_CACHE_CONTROL)
      if (forVisitor) again.headers.set('cache-control', forVisitor)
      else again.headers.delete('cache-control')
      again.headers.delete(VISITOR_CACHE_CONTROL)
      return again
    }
  }

  const res = await handler(functionRequest(request, url, destination))
  const original = res.headers.get('cache-control')
  const out = new Response(res.body, res)
  const forVisitor = visitorCacheControl(original)
  if (forVisitor) out.headers.set('cache-control', forVisitor)
  else out.headers.delete('cache-control')

  const seconds = sharedMaxAge(original)
  if (storable && seconds > 0 && [200, 301, 404].includes(out.status)) {
    const stored = out.clone()
    // Cloudflare's cache reads max-age as the time to keep the entry.
    stored.headers.set('cache-control', `public, max-age=${seconds}`)
    if (forVisitor) stored.headers.set(VISITOR_CACHE_CONTROL, forVisitor)
    const put = cache.put(key, stored).catch(() => undefined)
    if (ctx) ctx.waitUntil(put)
    else await put
  }
  return out
}

/** An outside address a rewrite points to (the sitemap): fetched and passed on with its type and cache header. */
async function proxy(request: Request, destination: string): Promise<Response> {
  const res = await fetch(destination, { method: request.method === 'HEAD' ? 'HEAD' : 'GET', headers: { accept: request.headers.get('accept') ?? '*/*' } })
  const headers = new Headers()
  for (const name of ['content-type', 'cache-control', 'etag', 'last-modified']) {
    const value = res.headers.get(name)
    if (value) headers.set(name, value)
  }
  return new Response(res.body, { status: res.status, headers })
}

async function route(request: Request, env: WorkerEnv, url: URL, cache: AnswerCache | null, ctx: WaitContext | null): Promise<Response> {
  const path = url.pathname

  if (url.hostname.startsWith('www.')) {
    return new Response(null, { status: 301, headers: { location: `https://${url.hostname.slice(4)}${path}${url.search}`, 'cache-control': REVALIDATE } })
  }

  const redirect = rules.redirectFor(path)
  if (redirect) return new Response(null, { status: redirect.status, headers: { location: redirect.location, 'cache-control': REVALIDATE } })

  if (path in HANDLERS) return runFunction(request, url, `${path}${url.search}`, cache, ctx)

  const destination = rules.rewriteFor(path)
  if (destination !== null && /^https?:\/\//.test(destination)) return proxy(request, destination)
  if (destination !== null && destination.startsWith('/api/')) return runFunction(request, url, destination, cache, ctx)

  // A folder's own page comes before the app shell: "/" is the painted home page, "/es" its Spanish one.
  const folder = path.replace(/\/+$/, '')
  if (!folder.includes('.')) {
    const index = await serveFile(request, env, `${folder}/index.html`)
    if (index) return index
  }
  if (destination === null) return notFound()
  // A rewrite to a file. When Cloudflare had the file it never called this code,
  // so reaching this line with a rule that points to itself means the file is missing.
  if (destination === path) return notFound()
  return (await serveFile(request, env, destination)) ?? notFound()
}

export async function handle(request: Request, env: WorkerEnv, ctx: WaitContext | null = null, cache: AnswerCache | null = null): Promise<Response> {
  const url = new URL(request.url)
  // The page functions read the shell and the painted pages from this Worker's own files.
  // A painted page that was not built is answered with the shell, as on the current host.
  setSiteFileFetcher(async (_origin, path) => (await serveFile(new Request(url.origin), env, path)) ?? (await env.ASSETS.fetch(new URL('/app.html', url.origin))))

  let res: Response
  try {
    res = await route(request, env, url, cache, ctx)
  } catch (err) {
    console.error('[worker] unhandled', err instanceof Error ? err.message : String(err))
    res = new Response('Something went wrong', { status: 500, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } })
  }

  const out = new Response(res.body, res)
  for (const [name, value] of rules.headersFor(url.hostname, url.pathname)) {
    // A function's own content type is right for what it returns; a file's type rule is for the file.
    if (name.toLowerCase() === 'content-type' && out.headers.has('content-type')) continue
    out.headers.set(name, value)
  }
  out.headers.set('strict-transport-security', HSTS)
  if (isTestHost(url.hostname)) out.headers.set('x-robots-tag', 'noindex, nofollow')
  return out
}

export default {
  fetch(request: Request, env: WorkerEnv, ctx: WaitContext): Promise<Response> {
    const store = (globalThis as unknown as { caches?: { default?: AnswerCache } }).caches?.default ?? null
    return handle(request, env, ctx, store)
  },
}
