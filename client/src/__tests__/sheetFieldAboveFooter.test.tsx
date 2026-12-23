import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { BottomSheet } from '@/components/ui/BottomSheet'

// jsdom has no layout: the sheet's parts get the boxes they have on an iPhone 16.
let resized: (() => void)[] = []
class FakeResizeObserver {
  run: () => void
  constructor(run: () => void) { this.run = run }
  observe(el: Element) { if (el.matches('.overflow-y-auto')) resized.push(() => this.run()) }
  unobserve() {}
  disconnect() {}
}
const box = (el: Element, top: number, bottom: number) => { el.getBoundingClientRect = () => ({ top, bottom, left: 0, right: 393, width: 393, height: bottom - top, x: 0, y: top, toJSON: () => ({}) }) }

beforeEach(() => { resized = []; vi.stubGlobal('ResizeObserver', FakeResizeObserver) })
afterEach(() => { vi.unstubAllGlobals() })

function open() {
  render(
    <BottomSheet open onClose={() => {}} ariaLabel="Send feedback" initialFocus="panel">
      <div data-sheet-header="" data-testid="title">Send feedback</div>
      <textarea aria-label="Tell us more" />
      <div data-sheet-footer=""><button type="button">Send</button></div>
    </BottomSheet>,
  )
  const field = screen.getByLabelText('Tell us more')
  const scroller = field.parentElement as HTMLElement
  const scrollTo = vi.fn()
  scroller.scrollTo = scrollTo
  box(scroller, 70, 500)
  box(screen.getByTestId('title'), 70, 120)
  box(scroller.querySelector('[data-sheet-footer]') as Element, 430, 500)
  act(() => field.focus())
  return { field, scrollTo }
}

describe('a field in a sheet stays in view above the pinned button (iPhone review 2026-12-19)', () => {
  it('scrolls the field above the button when the keyboard makes the sheet shorter', () => {
    const { field, scrollTo } = open()
    box(field, 600, 740)
    act(() => resized.forEach((run) => run()))
    expect(scrollTo).toHaveBeenCalledWith({ top: 346, behavior: 'instant' })
  })

  it('never pushes the top of a tall field under the title', () => {
    const { field, scrollTo } = open()
    box(field, 400, 900)
    act(() => resized.forEach((run) => run()))
    expect(scrollTo).toHaveBeenCalledWith({ top: 268, behavior: 'instant' })
  })

  it('brings the label of a search to the top, so its results have the room', () => {
    const { field, scrollTo } = open()
    const section = document.createElement('section')
    section.setAttribute('data-sheet-search', '')
    field.closest = ((q: string) => (q === '[data-sheet-search]' ? section : null)) as typeof field.closest
    box(section, 350, 700)
    box(field, 380, 430)
    act(() => resized.forEach((run) => run()))
    expect(scrollTo).toHaveBeenCalledWith({ top: 218, behavior: 'instant' })
  })

  it('leaves a field already in view alone', () => {
    const { field, scrollTo } = open()
    box(field, 200, 340)
    act(() => resized.forEach((run) => run()))
    expect(scrollTo).not.toHaveBeenCalled()
  })
})
