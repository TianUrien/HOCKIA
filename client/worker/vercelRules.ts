/**
 * Reads the routing rules of vercel.json so that the Cloudflare Worker
 * (worker/index.ts) answers with the SAME rules as the current host. While
 * both hosts serve the site, vercel.json stays the one place where a
 * rewrite, a redirect or a header is written; nothing is copied by hand.
 *
 * Only the pattern syntax vercel.json uses today is supported, and a pattern
 * outside it throws when the rules are compiled, so a new rule can never be
 * silently ignored on one host:
 *   :name            one path segment
 *   :name(regex)     a segment that matches the regex
 *   :name*           the rest of the path
 *   (regex)          a plain regex group, optionally followed by ?
 * Everything else is literal text. Pure and dependency-free: it runs in the
 * Worker and in the unit tests.
 */

export interface VercelHeaderRule {
  source: string
  has?: { type: string; value: string }[]
  headers: { key: string; value: string }[]
}
export interface VercelRedirect { source: string; destination: string; statusCode?: number; permanent?: boolean }
export interface VercelRewrite { source: string; destination: string }
export interface VercelConfig {
  headers?: VercelHeaderRule[]
  redirects?: VercelRedirect[]
  rewrites?: VercelRewrite[]
}

const NAME_START = /[A-Za-z_]/
const NAME_CHAR = /\w/

/** Index of the parenthesis that closes the one at `open`. */
function closingParen(src: string, open: number): number {
  let depth = 0
  let inClass = false
  for (let i = open; i < src.length; i++) {
    const c = src[i]
    if (c === '\\') { i++; continue }
    if (inClass) { if (c === ']') inClass = false; continue }
    if (c === '[') inClass = true
    else if (c === '(') depth++
    else if (c === ')' && --depth === 0) return i
  }
  throw new Error(`Unbalanced parenthesis in route pattern: ${src}`)
}

/** A vercel.json `source` as an anchored regular expression with named groups. */
export function compileSource(source: string): RegExp {
  let out = '^'
  let i = 0
  while (i < source.length) {
    const c = source[i]
    if (c === ':' && NAME_START.test(source[i + 1] ?? '')) {
      let j = i + 1
      while (j < source.length && NAME_CHAR.test(source[j])) j++
      const name = source.slice(i + 1, j)
      if (source[j] === '(') {
        const end = closingParen(source, j)
        out += `(?<${name}>${source.slice(j + 1, end)})`
        i = end + 1
      } else if (source[j] === '*') {
        out += `(?<${name}>.*)`
        i = j + 1
      } else {
        out += `(?<${name}>[^/]+)`
        i = j
      }
    } else if (c === '(') {
      const end = closingParen(source, i)
      out += source.slice(i, end + 1)
      i = end + 1
      if (source[i] === '?') { out += '?'; i++ }
    } else if (c === '*' || c === '+' || c === '?' || c === '[' || c === '{' || c === '|' || c === '\\' || c === '^' || c === '$') {
      throw new Error(`Route pattern uses syntax the Worker does not read: "${c}" in ${source}`)
    } else {
      out += c === '.' ? '\\.' : c
      i++
    }
  }
  return new RegExp(`${out}$`)
}

/** A destination with its `:name` and `:name*` placeholders filled in. */
export function fillDestination(destination: string, groups: Record<string, string | undefined>): string {
  return destination.replace(/:([A-Za-z_]\w*)\*?/g, (whole: string, name: string, at: number) => {
    // "https://…" is a scheme, not a placeholder.
    if (destination.slice(at, at + 3) === '://') return whole
    return name in groups ? groups[name] ?? '' : whole
  })
}

export interface CompiledRules {
  /** The first redirect that matches the path, or null. */
  redirectFor(path: string): { location: string; status: number } | null
  /** The destination of the first rewrite that matches the path, or null. */
  rewriteFor(path: string): string | null
  /** Every header the rules give this host and path, later rules winning. */
  headersFor(host: string, path: string): [string, string][]
}

export function compileRules(config: VercelConfig): CompiledRules {
  const redirects = (config.redirects ?? []).map((r) => ({ re: compileSource(r.source), rule: r }))
  const rewrites = (config.rewrites ?? []).map((r) => ({ re: compileSource(r.source), rule: r }))
  const headers = (config.headers ?? []).map((r) => {
    for (const cond of r.has ?? []) {
      if (cond.type !== 'host') throw new Error(`Header rule condition the Worker does not read: ${cond.type}`)
    }
    return { re: compileSource(r.source), rule: r }
  })

  return {
    redirectFor(path) {
      for (const { re, rule } of redirects) {
        const m = re.exec(path)
        if (m) return { location: fillDestination(rule.destination, m.groups ?? {}), status: rule.statusCode ?? (rule.permanent ? 308 : 307) }
      }
      return null
    },
    rewriteFor(path) {
      for (const { re, rule } of rewrites) {
        const m = re.exec(path)
        if (m) return fillDestination(rule.destination, m.groups ?? {})
      }
      return null
    },
    headersFor(host, path) {
      const found = new Map<string, [string, string]>()
      for (const { re, rule } of headers) {
        if ((rule.has ?? []).some((cond) => cond.value !== host)) continue
        if (!re.test(path)) continue
        for (const h of rule.headers) found.set(h.key.toLowerCase(), [h.key, h.value])
      }
      return [...found.values()]
    },
  }
}
