import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * iPhone review, fault 21: a second question left its answer below the fold,
 * because the view went to the end of the list once and the answer kept
 * growing. The view now rests on the last question and is put back as the
 * answer grows, until the member touches the answers. jsdom has no layout, so
 * this pins the wiring; the behaviour is checked in the simulator.
 */
const sheet = readFileSync(resolve(__dirname, '../components/hockiaAi/HockiaAiSheet.tsx'), 'utf8')

describe('Hockia AI: a new answer stays in view', () => {
  it('never scrolls to the end of the list', () => {
    expect(sheet).not.toContain('scrollIntoView')
  })
  it('follows the growing answer, and stops when the member touches it', () => {
    expect(sheet).toContain('new ResizeObserver(() => { if (followRef.current) restOnLastQuestion(!reduced) })')
    expect(sheet).toContain("const events = ['touchstart', 'wheel', 'pointerdown', 'keydown'] as const")
    expect(sheet).toContain('const mine = () => { followRef.current = false }')
  })
  it('respects Reduce Motion and does not animate the return to a chat', () => {
    expect(sheet).toContain('restOnLastQuestion(!arriving && !reduced)')
  })
})
