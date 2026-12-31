import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { useFitTitle } from '@/hooks/useFitTitle'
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

  it('fits again when a button arrives after the title', async () => {
    size(280, 280)
    const { rerender } = render(<LargeTitleBar title="Oportunidades" trailing={<span />} />)
    expect(title().style.fontSize).toBe('')
    size(231, 280)
    rerender(<LargeTitleBar title="Oportunidades" trailing={<span><button>Bell</button></span>} />)
    await waitFor(() => expect(title().style.fontSize).toBe('33px'))
  })

  it('fits a title the page draws after its first render', () => {
    size(231, 280)
    function Page({ ready }: { ready: boolean }) {
      const ref = useFitTitle('Oportunidades')
      return ready ? <div><div><h1 ref={ref}>Oportunidades</h1></div></div> : null
    }
    const { rerender } = render(<Page ready={false} />)
    rerender(<Page ready />)
    expect(title().style.fontSize).toBe('33px')
  })

  it('a tenth of a pixel too wide is still cut, so it goes one size down', () => {
    size(180, 180)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 179.53 } as DOMRect)
    Range.prototype.getBoundingClientRect = function () { return { width: (179.6 * (parseFloat(title().style.fontSize) || 40)) / 40 } as DOMRect }
    render(<LargeTitleBar title="Oportunidades" />)
    expect(title().style.fontSize).toBe('39px')
    delete (Range.prototype as Partial<Range>).getBoundingClientRect
  })

  it('leaves a title that fits alone', () => {
    size(280, 280)
    render(<LargeTitleBar title="Oportunidades" />)
    expect(title().style.fontSize).toBe('')
  })
})
