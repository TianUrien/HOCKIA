import { afterEach, describe, expect, it, vi } from 'vitest'
import { holdInView } from '@/lib/holdInView'

describe('holdInView (About save, founder 2026-12-13)', () => {
  afterEach(() => { vi.restoreAllMocks() })

  const frames: FrameRequestCallback[] = []
  const flush = () => { const f = frames.splice(0); f.forEach((cb) => cb(performance.now())) }

  it('scrolls by the drift so the element stays put, and a touch ends it', () => {
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => { frames.push(cb); return frames.length })
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})
    const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})
    const el = document.createElement('section')
    document.body.appendChild(el)
    let top = 620
    vi.spyOn(el, 'getBoundingClientRect').mockImplementation(() => ({ top } as DOMRect))
    holdInView(el)
    top = 664
    flush()
    expect(scrollBy).toHaveBeenCalledWith(0, 44)
    window.dispatchEvent(new Event('touchstart'))
    scrollBy.mockClear()
    top = 700
    flush()
    expect(scrollBy).not.toHaveBeenCalled()
    el.remove()
  })
})
