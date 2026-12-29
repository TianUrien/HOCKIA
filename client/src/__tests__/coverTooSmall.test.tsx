import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'

/** Fault 84: a club learns why its first photo is not its cover. */
const asked: string[] = []
beforeEach(() => {
  vi.resetModules()
  asked.length = 0
  vi.stubGlobal('Image', class {
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    naturalWidth = 0
    set src(v: string) {
      asked.push(v)
      const w = Number(/w(\d+)/.exec(v)?.[1] ?? 0)
      queueMicrotask(() => { if (!w) return this.onerror?.(); this.naturalWidth = w; this.onload?.() })
    }
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const url = (name: string) => `https://photos.test/${name}.jpg`
const draw = async (...names: string[]) => {
  const { CoverTooSmallLine } = await import('@/components/club/CoverTooSmallLine')
  return { CoverTooSmallLine, ...render(<CoverTooSmallLine urls={names.map(url)} />) }
}
const line = () => screen.queryByTestId('cover-too-small')?.textContent ?? null

describe('the first photo of a club is too small for the cover', () => {
  it('another one is big enough: says the next one is shown', async () => {
    await draw('a-w399', 'b-w500', 'c-w1200', 'd-w1300')
    await waitFor(() => expect(line()).toContain('so we show the next one'))
    expect(asked.some((u) => u.includes('d-w1300'))).toBe(false) // stops at the first that works
  })
  it('none is: says the club colours are shown', async () => {
    await draw('a-w399', 'b-w599')
    await waitFor(() => expect(line()).toContain('so we show your club colours'))
  })
  it('a big first photo, a broken one or no photos say nothing', async () => {
    for (const names of [['a-w600', 'b-w300'], ['broken', 'b-w300'], []]) {
      await draw(...names)
      await new Promise((r) => setTimeout(r, 20))
      expect(line()).toBeNull()
      cleanup()
    }
  })
  it('goes away after a reorder', async () => {
    const { CoverTooSmallLine, rerender } = await draw('a-w399', 'c-w1200')
    await waitFor(() => expect(line()).toContain('next one'))
    rerender(<CoverTooSmallLine urls={[url('c-w1200'), url('a-w399')]} />)
    await waitFor(() => expect(line()).toBeNull())
  })
})
