/**
 * Vercel Edge Function: serves /opportunities/:id with a per-role head.
 *
 * Routed by the vercel.json rewrite `/opportunities/:id(uuid)` →
 * `/api/opportunity-page?id=:id`. It fetches the SPA shell (app.html) from
 * this deployment and one row of the public_opportunities view, and returns
 * the shell with the role's title, description, canonical, og:* and a
 * JobPosting JSON-LD injected (see src/lib/seo/opportunityHead.ts). The app
 * then boots exactly as before. Roles not in the public view (closed, draft,
 * unknown) get the shell with noindex so Google drops them.
 *
 * Browsers with the service worker installed never reach this function
 * (navigateFallback serves app.html from cache); crawlers always do.
 */
import { fromPublicApi, isStaleOpenRole, renderNoindexHtml, renderOpportunityHtml, type PublicApiOpportunity, type PublicOpportunityRow } from '../src/lib/seo/opportunityHead'
import { injectServerBody, roleBody } from '../src/lib/seo/serverBody'
import { fetchSiteFile } from './_publicData'

export const config = { runtime: 'edge' }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const HTML = { 'content-type': 'text/html; charset=utf-8' }

function siteUrlFor(host: string): string {
  return host === 'inhockia.com' || host === 'www.inhockia.com' ? 'https://inhockia.com' : `https://${host}`
}

async function fetchShell(origin: string): Promise<string> {
  const res = await fetchSiteFile(origin, '/app.html')
  if (!res.ok) throw new Error(`shell ${res.status}`)
  return res.text()
}

/** Why a role was not served, for the HTML comment crawl checks read. */
type Lookup = { row: PublicOpportunityRow | null; why: string }

/**
 * One role through the public-opportunities edge function (service role
 * behind it). A direct anon read of the public_opportunities view fails:
 * the view is security_invoker and joins profiles, which anon cannot read.
 * The visitor's IP is forwarded so the API's per-IP rate limit counts the
 * visitor, not this function's egress address.
 */
async function fetchRole(id: string, clientIp: string | null): Promise<Lookup> {
  const base = (process.env.VITE_SUPABASE_URL ?? '').trim().replace(/\/+$/, '')
  const key = (process.env.VITE_SUPABASE_ANON_KEY ?? '').trim()
  if (!base || !key) return { row: null, why: 'no-env' }
  try {
    const res = await fetch(`${base}/functions/v1/public-opportunities/${id}`, {
      headers: {
        apikey: key,
        authorization: `Bearer ${key}`,
        accept: 'application/json',
        ...(clientIp ? { 'x-forwarded-for': clientIp } : {}),
      },
    })
    if (res.status === 404) return { row: null, why: 'not-public' }
    if (!res.ok) return { row: null, why: `api-${res.status}` }
    const body = (await res.json()) as { data?: PublicApiOpportunity }
    if (!body.data) return { row: null, why: 'empty' }
    const row = fromPublicApi(body.data)
    // 90 days with no deadline: still open inside HOCKIA, no longer advertised.
    if (isStaleOpenRole(row)) return { row: null, why: 'stale-90d' }
    return { row, why: 'ok' }
  } catch (err) {
    console.error('[opportunity-page] lookup failed', err instanceof Error ? err.message : String(err))
    return { row: null, why: 'fetch-error' }
  }
}

export default async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url)
  const host = req.headers.get('x-forwarded-host') ?? url.host
  const origin = `https://${host}`
  const id = url.searchParams.get('id') ?? ''

  let shell: string
  try {
    shell = await fetchShell(origin)
  } catch {
    // Without the shell there is nothing sensible to serve; let the client
    // retry the plain route (the SPA fallback) rather than show an error.
    return Response.redirect(`${origin}/opportunities`, 302)
  }

  if (!UUID.test(id)) {
    return new Response(renderNoindexHtml(shell), { status: 404, headers: { ...HTML, 'cache-control': 'public, s-maxage=60' } })
  }

  const clientIp = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? req.headers.get('x-real-ip')
  const { row, why } = await fetchRole(id, clientIp)
  if (!row) {
    // Exists-but-closed and unknown look the same to the public view: both
    // are noindex. Status stays 200 so an owner previewing a draft or a
    // closed role still gets the app. The comment says why, for checks.
    const html = renderNoindexHtml(shell).replace('</head>', `<!-- opportunity-page: ${why} -->\n</head>`)
    return new Response(html, { status: 200, headers: { ...HTML, 'cache-control': 'public, s-maxage=60, stale-while-revalidate=300' } })
  }

  // Head plus the role as body text for crawlers that do not run JavaScript.
  const html = injectServerBody(renderOpportunityHtml(shell, row, siteUrlFor(host)), roleBody(row))
  return new Response(html, { status: 200, headers: { ...HTML, 'cache-control': 'public, s-maxage=300, stale-while-revalidate=3600' } })
}
