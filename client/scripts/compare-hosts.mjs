#!/usr/bin/env node
/**
 * Compare two hosts that should serve the same site.
 *
 * Used while the web moves between hosts: ask both for the same list of
 * addresses and print every difference in status, content type, redirect
 * target and the headers that matter. Read-only: GET requests, no cookies,
 * no sign-in.
 *
 *   node scripts/compare-hosts.mjs <reference-origin> <candidate-origin> [--body] [--paths a,b,c]
 *
 * Example:
 *   node scripts/compare-hosts.mjs https://staging.inhockia.com http://localhost:8791
 *
 * Exit code 0 when nothing differs, 1 when something does.
 */

const PATHS = [
  // Landing and the app shell
  '/', '/es', '/es/', '/index.html', '/app.html',
  // Painted public pages
  '/about', '/faq', '/developers', '/es/about', '/es/faq', '/es/developers',
  '/site/about.html',
  // Public page linked from a store listing: must open without a sign-in
  '/delete-account',
  // App routes that fall through to the shell
  '/dashboard', '/messages', '/settings', '/login', '/signup', '/community',
  '/a/deep/unknown/route',
  // Public data pages
  '/opportunities', '/opportunities/argentina', '/world', '/world/argentina',
  '/opportunities/00000000-0000-0000-0000-000000000000',
  // Files with their own content type or headers
  '/robots.txt', '/llms.txt', '/manifest.json', '/sw.js', '/push-sw.js',
  '/favicon.ico', '/.well-known/apple-app-site-association',
  '/.well-known/assetlinks.json', '/.well-known/ai-plugin.json',
  // Things that must be a real 404, never the shell
  '/assets/does-not-exist.js', '/assets/does-not-exist.css',
  // Functions and redirects
  '/api/geo', '/api/indexnow-key', '/api/opportunity-page', '/api/does-not-exist',
  '/sitemap.xml', '/about?utm_source=test', '/about/',
]

const HEADERS = [
  'content-type', 'cache-control', 'x-robots-tag', 'content-security-policy',
  'strict-transport-security', 'x-frame-options', 'x-content-type-options',
  'referrer-policy', 'permissions-policy', 'access-control-allow-origin',
]

const args = process.argv.slice(2)
const flags = new Set(args.filter((a) => a.startsWith('--')))
const [reference, candidate] = args.filter((a) => !a.startsWith('--'))
if (!reference || !candidate) {
  console.error('usage: compare-hosts.mjs <reference-origin> <candidate-origin> [--body]')
  process.exit(2)
}
const pathsArg = args.find((a) => a.startsWith('--paths='))
const paths = pathsArg ? pathsArg.slice('--paths='.length).split(',') : PATHS
const compareBody = flags.has('--body')

/** Content types differ in spelling between hosts; compare the meaning. */
function normaliseType(value) {
  if (!value) return ''
  return value.toLowerCase().replace(/\s+/g, '').replace(';charset=utf-8', '')
}

/** A redirect to the host itself should compare equal on both hosts. */
function normaliseLocation(value, origin) {
  if (!value) return ''
  return value.startsWith(origin) ? value.slice(origin.length) || '/' : value
}

async function probe(origin, path) {
  try {
    const res = await fetch(origin + path, {
      redirect: 'manual',
      headers: { 'user-agent': 'hockia-host-compare' },
      signal: AbortSignal.timeout(20000),
    })
    const body = await res.text()
    const out = { status: res.status, length: body.length }
    for (const h of HEADERS) out[h] = res.headers.get(h) ?? ''
    out['content-type'] = normaliseType(out['content-type'])
    out.location = normaliseLocation(res.headers.get('location'), origin)
    return out
  } catch (err) {
    return { status: `failed: ${err.message}` }
  }
}

let differences = 0
for (const path of paths) {
  const [a, b] = await Promise.all([probe(reference, path), probe(candidate, path)])
  const keys = ['status', 'location', ...HEADERS, ...(compareBody ? ['length'] : [])]
  const diffs = keys.filter((k) => (a[k] ?? '') !== (b[k] ?? ''))
  if (diffs.length === 0) {
    console.log(`same  ${path}  (${a.status})`)
    continue
  }
  differences += diffs.length
  console.log(`DIFF  ${path}`)
  for (const k of diffs) {
    const short = (v) => (String(v ?? '').length > 110 ? String(v).slice(0, 110) + '…' : String(v ?? ''))
    console.log(`        ${k}\n          reference: ${short(a[k])}\n          candidate: ${short(b[k])}`)
  }
}

console.log(`\n${differences === 0 ? 'No differences' : differences + ' differences'} across ${paths.length} addresses.`)
process.exit(differences === 0 ? 0 : 1)
