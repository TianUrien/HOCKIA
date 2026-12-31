import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

// Fault 96 (Samsung and iPhone, 2026-12-31): "sr-only" places an input
// absolutely. With no positioned parent it is laid out against the page, far
// below its row, and the document becomes taller than the screen: the whole
// page slides and the title goes under the clock. jsdom has no layout, so the
// rule is checked where it is written.
const read = (p: string) => readFileSync(p, 'utf8')

describe('fault 96: a hidden input never makes the page taller than the screen', () => {
  it('each passport answer keeps its hidden radio inside its own row', () => {
    const src = read('src/components/club/PassportAnswerField.tsx')
    const label = src.slice(src.indexOf('<label'), src.indexOf('</label>'))
    expect(label).toContain('className="sr-only"')
    expect(label).toMatch(/'relative flex min-h-\[60px\]/)
  })

  it('the opportunity form scroller is a positioned parent for anything hidden inside it', () => {
    expect(read('src/components/club/PostRoleScreen.tsx')).toMatch(/data-keyboard-scroller className="relative flex-1 overflow-y-auto/)
  })

  it('every sr-only input in the opportunity form files sits in a positioned parent', () => {
    for (const f of ['src/components/club/PostRoleScreen.tsx', 'src/components/club/PassportAnswerField.tsx', 'src/components/club/OwnTextControls.tsx', 'src/components/club/AutoGrowTextarea.tsx']) {
      const src = read(f)
      for (const m of src.matchAll(/<input[^>]*className="sr-only"[^>]*>/g)) {
        // The nearest opening tag before the input that carries classes must be positioned.
        const before = src.slice(0, m.index)
        const parent = before.slice(before.lastIndexOf('<label'))
        expect(`${f}: ${/\brelative\b/.test(parent)}`).toBe(`${f}: true`)
      }
    }
  })
})
