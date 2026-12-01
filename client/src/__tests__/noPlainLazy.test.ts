import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

/**
 * Every lazily loaded component goes through lazyWithRetry. A plain
 * React.lazy has no stale-chunk recovery: after a deploy, an old file that
 * answers the import crashes the screen with "reading 'default'" instead of
 * reloading (prod 2026-12-01, JAVASCRIPT-REACT-F4/F5 on /opportunities).
 */
const SRC = join(__dirname, '..')

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : sourceFiles(path)
    return /\.(ts|tsx)$/.test(name) ? [path] : []
  })
}

describe('lazy loading', () => {
  it('uses lazyWithRetry, never a plain React.lazy', () => {
    const offenders = sourceFiles(SRC)
      .filter((file) => !file.endsWith('lazyWithRetry.ts'))
      .filter((file) => /(^|[^\w.])lazy\(|React\.lazy\(/m.test(readFileSync(file, 'utf8')))
      .map((file) => relative(SRC, file))
    expect(offenders).toEqual([])
  })
})
