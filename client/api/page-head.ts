/**
 * Vercel Edge Function: serves a static public route (/opportunities,
 * /community, /world …) with its own head in the initial HTML: title,
 * description, self canonical and og:*, from the same table RouteMeta
 * applies on the client (src/lib/seo/routeMeta.ts). Routed by vercel.json
 * rewrites, one per path. Without this, Google read the shell's generic
 * title for every route.
 *
 * /opportunities, /world and /community also get a body block (open roles;
 * countries; what the directory is, with no people data) for crawlers that
 * do not run JavaScript; the app replaces it on boot. A failed lookup serves
 * the head alone, as before. /about and /faq get the founder-approved text
 * (src/lib/seo/aboutFaq.ts) as body and JSON-LD, in English or, under /es, Spanish.
 *
 * /about, /faq and /developers start from their own page, painted at build time
 * (scripts/prerender-landing.mjs → /site/*.html), so the visitor sees them
 * before any script runs. A build without it answers with the shell, as before.
 */
import { renderStaticHtml } from '../src/lib/seo/opportunityHead'
import { ROUTE_META, resolveRouteMeta } from '../src/lib/seo/routeMeta'
import { communityBody, injectServerBody, opportunitiesBody, worldBody } from '../src/lib/seo/serverBody'
import { aboutBody, aboutJsonLd, faqBody, faqJsonLd, fillCountries, injectJsonLd } from '../src/lib/seo/aboutFaq'
import { fetchDirectoryFacts, fetchOpenRoles, restAnon } from './_publicData'

export const config = { runtime: 'edge' }

const HTML = { 'content-type': 'text/html; charset=utf-8' }
const STATIC_PATHS = new Set(ROUTE_META.map((e) => e.match).filter((m): m is string => typeof m === 'string'))

function siteUrlFor(host: string): string {
  return host === 'inhockia.com' || host === 'www.inhockia.com' ? 'https://inhockia.com' : `https://${host}`
}

/** The page's own language, and its address in each one for search engines. */
function markLanguages(html: string, page: string, lang: 'en' | 'es'): string {
  const link = (hreflang: string, prefix: string) => `<link rel="alternate" hreflang="${hreflang}" href="https://inhockia.com${prefix}${page}" />`
  return html
    .replace(/<html([^>]*) lang="[^"]*"/, `<html$1 lang="${lang}"`)
    .replace('</head>', `${link('en', '')}\n${link('es', '/es')}\n${link('x-default', '')}\n</head>`)
}

export default async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url)
  const host = req.headers.get('x-forwarded-host') ?? url.host
  const origin = `https://${host}`
  const path = url.searchParams.get('path') ?? ''
  if (!STATIC_PATHS.has(path)) return Response.redirect(`${origin}${path.startsWith('/') ? path : '/'}`, 302)

  // About, Questions and Developers exist in English and, under /es, in Spanish.
  const lang = path.startsWith('/es/') ? 'es' : 'en'
  const page = lang === 'es' ? path.slice(3) : path
  const translated = STATIC_PATHS.has(`/es${page}`)

  let shell: string
  try {
    // A missing /site file is answered with app.html (the last rewrite in vercel.json).
    const res = await fetch(`${origin}${translated ? `/site${path}.html` : '/app.html'}`, { headers: { accept: 'text/html' } })
    if (!res.ok) throw new Error(`shell ${res.status}`)
    shell = await res.text()
  } catch {
    return Response.redirect(`${origin}/`, 302)
  }
  let html = renderStaticHtml(shell, path, siteUrlFor(host))
  if (translated) html = markLanguages(html, page, lang)
  const intro = resolveRouteMeta(path).description
  if (path === '/opportunities') {
    const clientIp = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? req.headers.get('x-real-ip')
    const roles = await fetchOpenRoles(clientIp)
    if (roles) html = injectServerBody(html, opportunitiesBody(roles, intro))
  } else if (path === '/world') {
    const rows = await restAnon<{ country_code: string; country_name: string; total_clubs: number | null }>(
      'world_countries_with_directory?select=country_code,country_name,total_clubs&order=country_name.asc',
    )
    if (rows) html = injectServerBody(html, worldBody(rows.map((r) => ({ code: r.country_code, name: r.country_name, totalClubs: r.total_clubs ?? 0 })), intro))
  } else if (path === '/community') {
    html = injectServerBody(html, communityBody(intro))
  } else if (page === '/faq' || page === '/about') {
    // The approved text, with the country count read from the directory now.
    const facts = await fetchDirectoryFacts()
    if (shell.includes('__PRERENDERED_PAGE__')) html = page === '/faq' ? fillCountries(html, facts, lang) : html
    else html = injectServerBody(html, page === '/faq' ? faqBody(facts, lang) : aboutBody(facts, lang))
    html = injectJsonLd(html, page === '/faq' ? faqJsonLd(facts, siteUrlFor(host), lang) : aboutJsonLd(siteUrlFor(host), lang))
  }
  return new Response(html, {
    status: 200,
    headers: { ...HTML, 'cache-control': 'public, s-maxage=600, stale-while-revalidate=3600' },
  })
}
