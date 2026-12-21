/**
 * Prerender the public site (runs as npm postbuild).
 *
 * WHY: the landing was a CSR SPA page — first paint waited for the full JS
 * boot (Lighthouse prod mobile: LCP 6.1s, later 4.1s, with the LCP element
 * being the cookie banner). A 2026 marketing page is HTML-first.
 *
 * WHAT: renders the REAL built Landing in headless Chromium against dist/,
 * captures the HTML, and overwrites dist/index.html with it. app.html (a
 * prebuild copy, built as a second Vite input) remains the pure SPA shell:
 * every non-root route (vercel.json rewrite), the service-worker
 * navigateFallback, and the installed-PWA start_url point there — so deep
 * links, the PWA, and logged-in users never see a landing flash.
 *
 * TWO LANGUAGES: English at / (dist/index.html) and Spanish at /es
 * (dist/es/index.html), each with its own head and hreflang links to the other.
 * On / an inline check sends a visitor who reads Hockia in Spanish to /es
 * before anything is painted (the rule of src/i18n: own choice, then device).
 *
 * ABOUT, QUESTIONS, DEVELOPERS: painted the same way into dist/site/*.html, in
 * both languages. Nobody opens those files directly: api/page-head.ts serves
 * them at their public address with their head and today's numbers. One that
 * fails is left out, and that address keeps the plain shell.
 *
 * Native note: Capacitor's entry stays index.html, so the snapshot includes
 * an inline gate that hides web-only store badges before hydration when
 * window.Capacitor reports native (the bridge script is injected by the
 * native webview ahead of ours).
 *
 * FAILURE POLICY: this script must NEVER fail the build. Any error keeps
 * the untouched SPA shell as index.html — exactly yesterday's behaviour —
 * and prints a loud warning instead.
 */
// Browsers install INSIDE node_modules so Vercel's build cache keeps them
// between deploys (a bare ~/.cache install would re-download ~130MB every
// build — or fail entirely on locked-down runners). Must be set before
// playwright is imported.
process.env.PLAYWRIGHT_BROWSERS_PATH = '0'

import { createServer } from 'node:http'
import { readFile, writeFile, mkdir, stat, readdir } from 'node:fs/promises'
import { execSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const DIST = fileURLToPath(new URL('../dist', import.meta.url))
const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.json': 'application/json',
}

async function serveDist() {
  const server = createServer(async (req, res) => {
    try {
      const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname)
      let file = path.join(DIST, urlPath)
      try {
        const st = await stat(file)
        if (st.isDirectory()) file = path.join(file, 'index.html')
        await stat(file)
      } catch {
        file = path.join(DIST, 'index.html') // SPA fallback (still the shell here)
      }
      const body = await readFile(file)
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' })
      res.end(body)
    } catch {
      res.writeHead(404); res.end()
    }
  })
  await new Promise((resolve) => server.listen(0, resolve))
  return { server, port: server.address().port }
}

async function launchChromium() {
  // Path 1: full playwright (dev machines, GitHub CI — proven there).
  try {
    const { chromium } = await import('playwright')
    try {
      return await chromium.launch()
    } catch {
      console.warn('[prerender] chromium launch failed, installing…')
      execSync('npx playwright install chromium', { stdio: 'inherit', timeout: 300_000 })
      return await chromium.launch()
    }
  } catch (pwErr) {
    console.warn('[prerender] playwright path failed:', String(pwErr).slice(0, 140))
  }
  // Path 2: @sparticuz/chromium — a lambda-grade chromium that SHIPS ITS
  // OWN system libraries, built exactly for build containers (Vercel)
  // where `playwright install` binaries can't run.
  const sparticuz = (await import('@sparticuz/chromium')).default
  const { chromium: pwCore } = await import('playwright-core')
  return await pwCore.launch({
    executablePath: await sparticuz.executablePath(),
    args: sparticuz.args,
  })
}

const SITE = 'https://inhockia.com'
const PAGES = [
  { path: '/', lang: 'en', file: 'index.html' },
  { path: '/es', lang: 'es', file: 'es/index.html' },
]
const SITE_PAGES = [
  { name: 'about', title: (copy) => copy.about.title, chunk: 'AboutPage' },
  { name: 'faq', title: (copy) => copy.faq.title, chunk: 'FaqPage' },
  { name: 'developers', title: (copy) => copy.dev.title, chunk: 'DevelopersPage' },
].flatMap((page) => [
  { ...page, path: `/${page.name}`, lang: 'en', file: `site/${page.name}.html` },
  { ...page, path: `/es/${page.name}`, lang: 'es', file: `site/es/${page.name}.html` },
])
const ALTERNATES =
  `<link rel="alternate" hreflang="en" href="${SITE}/">` +
  `<link rel="alternate" hreflang="es" href="${SITE}/es">` +
  `<link rel="alternate" hreflang="x-default" href="${SITE}/">`

/**
 * Same order as resolveLanguage (src/i18n/languages.ts): the choice kept on this
 * device, else the first device language Hockia has. Left alone: the native
 * app, a signed-in member (on the way to Home) and an address that carries a
 * sign-in or an error, which the app must read here.
 */
const toSpanish = (address) =>
  '<script>try{(function(){' +
  "if(document.documentElement.classList.contains('is-native')||/[?&#](code|error|error_code|access_token|token_hash)=/.test(location.search+location.hash))return;" +
  "if(localStorage.getItem('hockia-auth'))return;" +
  "var m=/^(en|es)([-_]|$)/i,c=[localStorage.getItem('hockia.uiLanguage')||''].concat(navigator.languages||[]);" +
  "for(var j=0;j<c.length;j++){var x=m.exec(c[j]);if(x){if(x[1].toLowerCase()==='es')location.replace('" + address + "'+location.search+location.hash);return}}" +
  '})()}catch(e){}</script>'

const escapeAttr = (value) => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')

/** Title, description and address of the page, as RouteMeta left them in the running page. */
function pageHead(head, { title, description, url }) {
  const set = (html, re, value) => html.replace(re, (_, before, after) => before + escapeAttr(value) + after)
  let out = head.replace(/<title>[\s\S]*?<\/title>/, () => `<title>${escapeAttr(title)}</title>`)
  for (const name of ['name="title"', 'property="og:title"', 'name="twitter:title"']) out = set(out, new RegExp(`(<meta ${name} content=")[^"]*(")`), title)
  for (const name of ['name="description"', 'property="og:description"', 'name="twitter:description"']) out = set(out, new RegExp(`(<meta ${name} content=")[^"]*(")`), description)
  for (const name of ['property="og:url"', 'name="twitter:url"']) out = set(out, new RegExp(`(<meta ${name} content=")[^"]*(")`), url)
  return set(out, /(<link rel="canonical" href=")[^"]*(")/, url)
}

function postProcess(html, shellHtml, { roles, preloads, page, meta }) {
  // HEAD comes from the SHELL, not the runtime DOM: at snapshot time the
  // Vite runtime has injected modulepreload links for every chunk the
  // booted app touched — measured on prod: charts (109KB, admin-only) plus
  // ~150KB of lazy-chunk preloads, all fetched at High priority against
  // the render-blocking CSS on every landing view. The shell's head is the
  // curated resource list (entry, filtered preloads, css); the snapshot
  // contributes ONLY its painted <body>.
  const shellHead = shellHtml.match(/<head>[\s\S]*?<\/head>/)
  const snapBody = html.match(/<body[\s\S]*<\/body>/)
  let out = html
  if (shellHead && snapBody) {
    const htmlOpen = html.match(/<html[^>]*>/)?.[0] ?? '<html lang="en">'
    // English keeps the shell's own head, word for word.
    const head = page.lang === 'en' ? shellHead[0] : pageHead(shellHead[0], meta)
    out = `${htmlOpen}${head}${snapBody[0]}</html>`
  }

  // Head-start gates:
  //  - __PRERENDERED_LANDING__ marks this file as already processed.
  //  - __LANDING_ROLES__ is the data behind the open opportunities in this HTML: React
  //    starts from it (lib/landingRoles), so the list does not blink on boot.
  //  - the Capacitor check hides web-only store badges before hydration in
  //    the native webview (its bridge script runs before ours).
  const gate =
    '<script>window.__PRERENDERED_LANDING__=true;' +
    'try{if(window.Capacitor&&window.Capacitor.isNativePlatform&&window.Capacitor.isNativePlatform()){' +
    "document.documentElement.classList.add('is-native')}}catch(e){}" +
    // "<" escaped: a club's text can never close the script tag.
    (roles ? `window.__LANDING_ROLES__=${JSON.stringify(roles).replaceAll('<', '\\u003c')};` : '') +
    '</script>' +
    (page.path === '/' ? toSpanish('/es') : '') +
    ALTERNATES +
    preloads
  // A function: "$" in the data must not be read as a replacement pattern.
  out = out.replace('<head>', () => '<head>' + gate)

  if (!out.startsWith('<!DOCTYPE') && !out.startsWith('<!doctype')) {
    out = '<!doctype html>\n' + out
  }
  return out
}


/**
 * app.html is the shell for EVERY non-root route, so it must not carry the
 * homepage canonical / og:url / twitter:url (Google read every route as a
 * copy of the homepage). <RouteMeta> sets them per route on the client, and
 * api/opportunity-page.ts injects them server-side for roles.
 */
function stripRouteMeta(html) {
  return html
    .replace(/[ \t]*<link rel="canonical"[^>]*>\s*/g, '')
    .replace(/[ \t]*<meta property="og:url"[^>]*>\s*/g, '')
    .replace(/[ \t]*<meta name="twitter:url"[^>]*>\s*/g, '')
}

async function snapshot(browser, port, target, shell) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  // Suppress overlays that must not be baked into static HTML.
  await page.addInitScript(() => { window.__PRERENDER__ = true })
  await page.goto(`http://127.0.0.1:${port}${target.path}`, { waitUntil: 'networkidle', timeout: 45_000 })
  await page.waitForSelector('h1', { timeout: 15_000 })
  // The list needs one read. Without it (a build with no database) the
  // page is baked with its loading shapes.
  await page.waitForFunction(() => window.__LANDING_ROLES__, null, { timeout: 15_000 })
    .catch(() => console.warn('[prerender] no open opportunities in the snapshot'))
  await page.waitForTimeout(300)

  const html = await page.evaluate(() => document.documentElement.outerHTML)

  // Sanity gates: a broken snapshot, or one in the wrong language, must never
  // replace the shell. Read as text: the headline has its own line breaks.
  const copy = JSON.parse(await readFile(new URL(`../src/locales/${target.lang}/landing.json`, import.meta.url), 'utf8'))
  const words = (value) => value.replace(/\s+/g, ' ').trim()
  const seen = await page.evaluate(() => ({
    h1: document.querySelector('h1')?.textContent ?? '',
    lang: document.documentElement.lang,
    title: document.title,
    description: document.querySelector('meta[name="description"]')?.getAttribute('content') ?? '',
    roles: window.__LANDING_ROLES__ ?? null,
  }))
  if (words(seen.h1) !== words(copy.hero.title)) throw new Error(`hero headline missing from the ${target.lang} snapshot`)
  if (seen.lang !== target.lang) throw new Error(`the ${target.lang} snapshot says lang="${seen.lang}"`)
  if (!/assets\/(index|main)-/.test(html)) throw new Error('entry script missing from snapshot')
  await page.close()

  // Only the home pages need these, so they are not in the shared shell: the hero
  // photo (ahead of the scripts, it is the largest paint) and the landing's chunk.
  const chunk = (await readdir(path.join(DIST, 'assets'))).find((f) => /^Landing-.*\.js$/.test(f))
  const preloads =
    '<link rel="preload" as="image" fetchpriority="high" href="/landing/keeper-phone.webp" media="(max-width: 1023px)">' +
    '<link rel="preload" as="image" fetchpriority="high" href="/landing/keeper-desktop.webp" media="(min-width: 1024px)">' +
    (chunk ? `<link rel="modulepreload" crossorigin href="/assets/${chunk}">` : '')
  return postProcess(html, shell, {
    roles: seen.roles, preloads, page: target,
    meta: { title: seen.title, description: seen.description, url: `${SITE}${target.path}` },
  })
}

/**
 * About, Questions and Developers for a member show a Back button in place of
 * the site's bar, so the painted copy is not for them: hidden from the first
 * paint and emptied before the app starts.
 */
const MEMBER_HIDE = "<style>.is-member #root{display:none}</style><script>try{if(localStorage.getItem('hockia-auth'))document.documentElement.classList.add('is-member')}catch(e){}</script>"
const MEMBER_EMPTY = "<script>(function(c){if(c.contains('is-member')){document.getElementById('root').textContent='';c.remove('is-member')}})(document.documentElement.classList)</script>"

async function siteSnapshot(browser, port, target, shell) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  try {
    await page.addInitScript(() => { window.__PRERENDER__ = true })
    await page.goto(`http://127.0.0.1:${port}${target.path}`, { waitUntil: 'networkidle', timeout: 30_000 })
    await page.waitForSelector('h1', { timeout: 15_000 })
    await page.waitForTimeout(300)
    const seen = await page.evaluate(() => ({
      h1: document.querySelector('h1')?.textContent ?? '',
      lang: document.documentElement.lang,
      path: location.pathname,
      html: document.documentElement.outerHTML,
    }))
    const copy = JSON.parse(await readFile(new URL(`../src/locales/${target.lang}/site.json`, import.meta.url), 'utf8'))
    const words = (value) => value.replace(/\s+/g, ' ').trim()
    if (words(seen.h1) !== words(target.title(copy))) throw new Error('its headline is missing')
    if (seen.lang !== target.lang || seen.path !== target.path) throw new Error(`it says lang="${seen.lang}" at ${seen.path}`)
    const body = seen.html.match(/<body[\s\S]*<\/body>/)?.[0]
    const head = stripRouteMeta(shell).match(/<head>[\s\S]*?<\/head>/)?.[0]
    const open = seen.html.match(/<html[^>]*>/)?.[0]
    if (!body || !head || !open) throw new Error('it has no head or body')
    const chunk = (await readdir(path.join(DIST, 'assets'))).find((f) => f.startsWith(`${target.chunk}-`) && f.endsWith('.js'))
    const first =
      '<script>window.__PRERENDERED_PAGE__=true</script>' +
      MEMBER_HIDE +
      (target.lang === 'en' ? toSpanish(`/es${target.path}`) : '') +
      (target.name === 'about'
        ? '<link rel="preload" as="image" fetchpriority="high" href="/landing/about-phone.webp" media="(max-width: 1023px)">' +
          '<link rel="preload" as="image" fetchpriority="high" href="/landing/about.webp" media="(min-width: 1024px)">'
        : '') +
      // Pages of text: without it they paint in the system's letter first, then move.
      '<link rel="preload" href="/fonts/inter-latin.woff2" as="font" type="font/woff2" crossorigin>' +
      (chunk ? `<link rel="modulepreload" crossorigin href="/assets/${chunk}">` : '')
    return `<!doctype html>\n${open}${head.replace(/<meta charset="[^"]*"\s*\/?>/i, (charset) => charset + first)}${body.replace('</body>', () => `${MEMBER_EMPTY}</body>`)}</html>`
  } finally {
    await page.close()
  }
}

/** Resolves like `work`, or rejects after `ms`. */
function within(ms, work, what) {
  let timer
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${what} took more than ${ms / 1000} s`)), ms) })
  return Promise.race([work, late]).finally(() => clearTimeout(timer))
}

/**
 * Every page in one browser. The browser of a build container sometimes starts
 * and then never answers (2026-12-20: a deploy stood still for 25 minutes and
 * held the queue), so an attempt has a time limit and one second chance.
 */
async function snapshots(port, shell) {
  for (let attempt = 1; ; attempt++) {
    let browser
    try {
      browser = await within(60_000, launchChromium(), 'starting the browser')
      const ready = []
      for (const target of PAGES) ready.push([target, await within(75_000, snapshot(browser, port, target, shell), `the ${target.lang} page`)])
      // After the home pages, and never at their cost: one that fails is skipped.
      for (const target of SITE_PAGES) {
        try {
          ready.push([target, await within(50_000, siteSnapshot(browser, port, target, shell), 'the page')])
        } catch (err) {
          console.warn(`[prerender] ${target.path} keeps the plain shell:`, String(err).slice(0, 200))
        }
      }
      return ready
    } catch (err) {
      if (attempt === 2) throw err
      console.warn('[prerender] trying again:', String(err).slice(0, 200))
    } finally {
      if (browser) await within(5_000, browser.close(), 'closing the browser').catch(() => {})
    }
  }
}

async function main() {
  const shell = await readFile(path.join(DIST, 'index.html'), 'utf8')
  // Idempotency: a second run against an already-prerendered dist would
  // snapshot the snapshot and overwrite app.html with landing content.
  if (shell.includes('__PRERENDERED_LANDING__')) {
    console.log('[prerender] dist/index.html is already prerendered — skipping (rebuild to refresh)')
    return
  }
  // The SPA shell survives as app.html: the vercel.json rewrite, the SW
  // navigateFallback and the PWA start_url all point non-root navigation
  // here. Byte-copy of the BUILT shell — same hashed assets, no second
  // Vite input (which changes the output shape entirely).
  await writeFile(path.join(DIST, 'app.html'), stripRouteMeta(shell))
  const { server, port } = await serveDist()
  try {
    // Both are read from the untouched shell, then written: the server falls
    // back to index.html, which must still be the shell for the second one.
    const ready = await snapshots(port, shell)
    for (const [{ file }, processed] of ready) {
      await mkdir(path.dirname(path.join(DIST, file)), { recursive: true })
      await writeFile(path.join(DIST, file), processed)
      const grew = Math.round((processed.length - shell.length) / 1024)
      console.log(`[prerender] dist/${file} is now prerendered (+${grew}KB over shell)`)
    }
  } finally {
    server.close()
  }
}

// exit(0) also on success: a browser that never closed must not hold the build.
main().then(() => process.exit(0), async (err) => {
  // Even on failure the rewrite target must exist: app.html = the shell.
  try {
    const shell = await readFile(path.join(DIST, 'index.html'), 'utf8')
    await writeFile(path.join(DIST, 'app.html'), stripRouteMeta(shell))
  } catch { /* dist missing entirely — nothing to do */ }
  console.warn('────────────────────────────────────────────────────────')
  console.warn('[prerender] FAILED — keeping the plain SPA shell for /.')
  console.warn('[prerender]', String(err).slice(0, 300))
  console.warn('────────────────────────────────────────────────────────')
  process.exit(0) // never fail the build
})
