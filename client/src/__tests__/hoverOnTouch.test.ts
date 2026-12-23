import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = join(dir, e.name)
  return e.isDirectory() ? (/__tests__|admin/.test(e.name) ? [] : files(p)) : /\.tsx$/.test(p) ? [p] : []
})

describe('hover on touch screens', () => {
  it('hover styles need a real pointer', () => {
    expect(readFileSync('tailwind.config.js', 'utf8')).toContain('hoverOnlyWhenSupported: true')
  })

  // With that flag, a control that only appears on hover never shows on a phone.
  it('what appears on hover also shows, or is replaced, on touch', () => {
    const left = files('src').flatMap((f) => readFileSync(f, 'utf8').split('\n').filter((l) => /group-hover(\/\w+)?:opacity-100/.test(l) && !/touch:opacity-100|hover:none/.test(l)).map(() => f.split('/').pop()))
    // Chat: phones press and hold the bubble instead (founder 2026-11-10).
    expect(left).toEqual(['MessageBubble.tsx'])
  })
})
