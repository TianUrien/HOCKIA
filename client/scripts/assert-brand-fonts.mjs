#!/usr/bin/env node
// Refuses to package a native app without the brand's title font.
//
// Satoshi is gitignored (its licence forbids a public repository), so a
// checkout that never fetched it builds fine and ships titles in the fallback
// font. That happened to every store build up to 1.3.30 (iPhone review,
// 2026-12-22): fetch-fonts only warned. The web is guarded on Vercel; this is
// the guard for the apps.
//
//   node scripts/assert-brand-fonts.mjs            checks dist/fonts
//   node scripts/assert-brand-fonts.mjs <folder>   checks <folder>/fonts, e.g.
//                                                  ios/App/App/public
//
// Get the files with `node scripts/fetch-fonts.mjs` (HOCKIA_ASSETS_TOKEN, or a
// GitHub CLI sign-in that can read the private assets repository).

import { existsSync, openSync, readSync, closeSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const BRAND_FONTS = ['Satoshi-Bold.woff2', 'Satoshi-Medium.woff2', 'Satoshi-Black.woff2']
const MIN_BYTES = 10_000

/** Why a file is not a usable WOFF2, or null when it is. */
export function fontProblem(path) {
  if (!existsSync(path)) return 'missing'
  if (statSync(path).size < MIN_BYTES) return 'too small to be the font'
  const head = Buffer.alloc(4)
  const fd = openSync(path, 'r')
  try { readSync(fd, head, 0, 4, 0) } finally { closeSync(fd) }
  return head.toString('latin1') === 'wOF2' ? null : 'not a WOFF2 file'
}

/** Problems of the three files under `<root>/fonts`, one line each. */
export function brandFontProblems(root) {
  return BRAND_FONTS
    .map((file) => [file, fontProblem(join(root, 'fonts', file))])
    .filter(([, problem]) => problem)
    .map(([file, problem]) => `${file}: ${problem}`)
}

const here = dirname(fileURLToPath(import.meta.url))
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(process.argv[2] ?? join(here, '..', 'dist'))
  const problems = brandFontProblems(root)
  if (problems.length > 0) {
    console.error(
      `[assert-brand-fonts] FAIL: the title font is not in ${join(root, 'fonts')}:\n` +
        problems.map((p) => `  - ${p}`).join('\n') +
        '\n  Run `node scripts/fetch-fonts.mjs`, then build again. Titles would ship in the fallback font.',
    )
    process.exit(1)
  }
  console.log(`[assert-brand-fonts] OK: ${BRAND_FONTS.length} Satoshi files in ${join(root, 'fonts')}.`)
}
