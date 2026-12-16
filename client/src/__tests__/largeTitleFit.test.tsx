import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { LargeTitleBar } from '@/components/ui/LargeTitleBar'

// The text is `width` wide at 40px and scales with the font size.
const size = (client: number, width: number) => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(client)
  vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockImplementation(function (this: Element) { return Math.max(client, (width * (parseFloat((this as HTMLElement).style.fontSize) || 40)) / 40) })
  vi.spyOn(window, 'getComputedStyle').mockReturnValue({ fontSize: '40px' } as CSSStyleDeclaration)
}
const title = () => screen.getByText('Oportunidades') as HTMLElement

describe('LargeTitleBar', () => {
  afterEach(() => vi.restoreAllMocks())

  it('shrinks a title that does not fit between its buttons', () => {
    size(231, 280)
    render(<LargeTitleBar title="Oportunidades" />)
    expect(title().style.fontSize).toBe('33px')
  })

  it('leaves a title that fits alone', () => {
    size(280, 280)
    render(<LargeTitleBar title="Oportunidades" />)
    expect(title().style.fontSize).toBe('')
  })
})
