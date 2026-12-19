/**
 * Home on phones (founder 2026-12-19): the post field goes away and comes back
 * with the header. One field in every state, and at the top nothing changes.
 */
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PostEntry } from '@/components/home/v1/PostEntry'
import { POST_FIELD_BAR, usePostFieldBar } from '@/components/home/v1/postFieldBar'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))

// The field's own place: 80 pt down the page, under a 61 pt header.
const PLACE = 80
let y = 0
const scrollTo = (to: number) => {
  y = to
  Object.defineProperty(window, 'scrollY', { configurable: true, value: to })
  act(() => { window.dispatchEvent(new Event('touchmove')); window.dispatchEvent(new Event('scroll')) })
}
const entry = () => screen.getByTestId('home-post-entry')
const oneField = () => {
  expect(screen.getAllByTestId('home-post-entry-button')).toHaveLength(1)
  expect(screen.getAllByRole('button', { name: 'Add photos' })).toHaveLength(1)
}

describe('the Home post field and the header', () => {
  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { cb(0); return 0 })
    vi.stubGlobal('cancelAnimationFrame', () => {})
    window.matchMedia = vi.fn().mockReturnValue({ matches: false }) as never
    document.documentElement.style.setProperty('--app-header-height', '61px')
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ top: PLACE - y }) as DOMRect)
    scrollTo(0)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    document.documentElement.style.removeProperty('--app-header-height')
  })
  const show = () => render(<PostEntry onCompose={() => undefined} onPhotos={() => undefined} />)

  it('at the top sits in the page, not stuck', () => {
    show()
    expect(entry()).not.toHaveAttribute('data-stuck')
    expect(entry().style.transform).toBe('')
    oneField()
  })

  it('scrolling down takes it away with the header', () => {
    show()
    scrollTo(100); scrollTo(400)
    expect(entry()).toHaveAttribute('data-away')
    expect(entry().style.transform).toContain(`${POST_FIELD_BAR}px`)
    expect(usePostFieldBar.getState()).toEqual({ stuck: true, showing: false })
    oneField()
  })

  it('stays while its own place is still on screen, wherever that is', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(60)
    show()
    scrollTo(60); scrollTo(100); scrollTo(139)
    expect(entry()).not.toHaveAttribute('data-away')
    scrollTo(141)
    expect(entry()).toHaveAttribute('data-away')
  })

  it('a small scroll up mid-feed brings it back, and the top lets it go', () => {
    show()
    scrollTo(100); scrollTo(900); scrollTo(890)
    expect(entry()).toHaveAttribute('data-stuck')
    expect(entry()).not.toHaveAttribute('data-away')
    expect(usePostFieldBar.getState()).toEqual({ stuck: true, showing: true })
    oneField()
    scrollTo(10)
    expect(entry()).not.toHaveAttribute('data-stuck')
    oneField()
  })

  it('under Reduce Motion it stays with the header, which never hides', () => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: true }) as never
    show()
    scrollTo(100); scrollTo(400)
    expect(entry()).toHaveAttribute('data-stuck')
    expect(entry()).not.toHaveAttribute('data-away')
  })

  it('leaving Home leaves the header of the next screen alone', () => {
    const { unmount } = show()
    scrollTo(400)
    unmount()
    expect(usePostFieldBar.getState()).toEqual({ stuck: false, showing: false })
  })
})
