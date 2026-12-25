#!/usr/bin/env node
/**
 * Fails when the built files use something the oldest supported iPhone cannot
 * run (fault 79). The app asks for iOS 15.4; before this check, one regular
 * expression with lookbehind (iOS 16.4) sat in the first file the app opens
 * and the whole file failed to parse: a blank screen on every older phone,
 * with no error report, because the reporter is in that same file.
 *
 * Only things with no guard and no graceful way to fail are listed. Run after
 * `vite build` (CI does, and so does `npm run cap:build`).
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const DIR = join(process.cwd(), 'dist', 'assets')
const RULES = [
  ['regular expression lookbehind', /\(\?<[=!]/, 'iOS 16.4'],
  ['class static block', /\bstatic\s*\{/, 'iOS 16.4'],
  ['Array toSorted / toReversed / toSpliced', /\.(toSorted|toReversed|toSpliced)\(/, 'iOS 16.0'],
  ['AbortSignal.timeout', /AbortSignal\.timeout\(/, 'iOS 16.0'],
  ['Array.fromAsync', /Array\.fromAsync\(/, 'iOS 16.4'],
  ['Object.groupBy / Map.groupBy', /\b(Object|Map)\.groupBy\(/, 'iOS 17.4'],
  ['Promise.withResolvers', /Promise\.withResolvers\(/, 'iOS 17.4'],
]

let files
try {
  files = readdirSync(DIR).filter((name) => name.endsWith('.js'))
} catch {
  console.error(`check-old-safari: no built files in ${DIR}. Run "vite build" first.`)
  process.exit(1)
}

const problems = []
for (const name of files) {
  const text = readFileSync(join(DIR, name), 'utf8')
  for (const [label, pattern, since] of RULES) {
    const at = text.search(pattern)
    if (at >= 0) problems.push(`${name}: ${label} (needs ${since}) near "${text.slice(Math.max(0, at - 40), at + 40).replace(/\s+/g, ' ')}"`)
  }
}

if (problems.length) {
  console.error('check-old-safari: these would break phones the app still supports (iOS 15.4):')
  for (const line of problems) console.error('  ' + line)
  process.exit(1)
}
console.log(`check-old-safari: ${files.length} built file(s) checked, nothing newer than iOS 15.4.`)
