import { describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import { SectionAnchors } from '@/components/profile/v2/ProfileChrome'

describe('SectionAnchors never scrolls the page (2026-11-28)', () => {
  it('centres the active chip by scrolling the row only', () => {
    const intoView = vi.fn()
    const rowScroll = vi.fn()
    const winScroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
    Element.prototype.scrollIntoView = intoView
    HTMLElement.prototype.scrollTo = rowScroll as unknown as HTMLElement['scrollTo']

    render(<SectionAnchors items={[{ id: 'overview', label: 'Overview' }, { id: 'media', label: 'Media' }]} />)

    expect(intoView).not.toHaveBeenCalled()
    expect(winScroll).not.toHaveBeenCalled()
    expect(rowScroll).toHaveBeenCalledWith(expect.objectContaining({ behavior: 'smooth' }))
    winScroll.mockRestore()
  })
})
