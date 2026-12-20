/**
 * /about, /faq and /developers arrive already painted (2026-12-20):
 * api/page-head.ts starts from the file scripts/prerender-landing.mjs built,
 * and from the plain shell when a build has none.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import handler from '../../api/page-head'

const HEAD = '<head><meta charset="UTF-8" /><title>t</title><meta name="description" content="d" /></head>'
const SHELL = `<!doctype html><html lang="en" translate="no">${HEAD}<body><div id="root"></div></body></html>`
const painted = (lang: string, body: string) =>
  `<!doctype html><html lang="${lang}" translate="no">${HEAD.replace('<title>', '<script>window.__PRERENDERED_PAGE__=true</script><title>')}<body><div id="root"><main>${body}</main></div></body></html>`

let files: Record<string, string>
let directoryUp: boolean

beforeEach(() => {
  files = {}
  directoryUp = true
  vi.stubEnv('VITE_SUPABASE_URL', 'https://db.test')
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'public')
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const url = new URL(input)
    if (url.host === 'db.test') {
      if (!directoryUp) return new Response('', { status: 500 })
      return Response.json(url.pathname.endsWith('world_clubs') ? [{ id: 'c' }] : [{ total_clubs: 4 }, { total_clubs: 9 }, { total_clubs: 0 }])
    }
    // Vercel answers a missing file with app.html (the last rewrite).
    return new Response(files[url.pathname] ?? SHELL)
  }))
})
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

const open = async (path: string) => (await handler(new Request(`https://inhockia.com/api/page-head?path=${path}`))).text()

describe('a page painted at build time', () => {
  it('is served as it is, with its own head', async () => {
    files['/site/es/about.html'] = painted('es', '<h1>La red</h1>')
    const html = await open('/es/about')
    expect(html).toContain('<div id="root"><main><h1>La red</h1></main></div>')
    expect(html).not.toContain('data-server-body')
    expect(html).toContain('lang="es"')
    expect(html).toContain('<link rel="canonical" href="https://inhockia.com/es/about" />')
    expect(html.match(/hreflang=/g)).toHaveLength(3)
    expect(html).toContain('"@type":"AboutPage"')
  })

  it.each([
    ['/faq', 'en', 'Hockia is open worldwide.', 'The directory lists clubs in 2 countries, and new clubs are added every week.'],
    ['/es/faq', 'es', 'Hockia está abierta a todo el mundo.', 'El directorio tiene clubes de 2 países, y todas las semanas se suman clubes nuevos.'],
  ])('%s shows the number of countries of today, and hands it to the app', async (path, lang, without, live) => {
    files[`/site${path}.html`] = painted(lang, `<p>${without}</p>`)
    const html = await open(path)
    expect(html).toContain(`<p>${without} ${live}</p>`)
    expect(html).toContain('window.__DIRECTORY_FACTS__={"countries":2,"addedEveryWeek":true}')
  })

  it('keeps the sentence without a number when the directory cannot be read', async () => {
    files['/site/faq.html'] = painted('en', '<p>Hockia is open worldwide.</p>')
    directoryUp = false
    const html = await open('/faq')
    expect(html).toContain('<p>Hockia is open worldwide.</p>')
    expect(html).not.toContain('__DIRECTORY_FACTS__')
  })

  it('a build without it answers with the shell and the text for crawlers', async () => {
    const html = await open('/faq')
    expect(html).toContain('data-server-body')
    expect(html).toContain('<h1>Frequently asked questions</h1>')
  })
})
