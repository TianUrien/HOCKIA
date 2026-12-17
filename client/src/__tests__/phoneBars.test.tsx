import { useRef } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

const statusBar = vi.hoisted(() => vi.fn())
vi.mock('@/lib/nativeUi', () => ({ setStatusBarForBackground: statusBar }))

import { CoverStatusBar } from '@/components/ui/CoverStatusBar'
import { DetailNavBar } from '@/components/ui/DetailNavBar'
import { StatusBarStrip } from '@/components/nav/StatusBarStrip'
import { isPageScrollHeld, pageScrollY, useBodyScrollLock } from '@/hooks/useBodyScrollLock'

const setScrollY = (y: number) => Object.defineProperty(window, 'scrollY', { value: y, configurable: true })
afterEach(() => { setScrollY(0); statusBar.mockClear() })

function Lock({ on }: { on: boolean }) { useBodyScrollLock(on); return null }

describe('a sheet over a scrolled page', () => {
  it('holds the page by scrolling the body, so sticky bars stay at the top', () => {
    setScrollY(640)
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
    const view = render(<Lock on />)
    expect(document.body.style.position).toBe('fixed')
    expect(document.body.style.top).toBe('0px')
    expect(document.body.scrollTop).toBe(640)
    // The window reads 0 while held; the page's own place does not.
    setScrollY(0)
    expect(pageScrollY()).toBe(640)
    expect(isPageScrollHeld()).toBe(true)
    view.rerender(<Lock on={false} />)
    expect(document.body.style.position).toBe('')
    expect(isPageScrollHeld()).toBe(false)
    expect(scrollTo).toHaveBeenCalledWith({ top: 640, left: 0, behavior: 'instant' })
    scrollTo.mockRestore()
  })

  it('keeps the strip under the clock', async () => {
    setScrollY(640)
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
    const view = render(<><StatusBarStrip /><Lock on /></>)
    setScrollY(0)
    await act(async () => { fireEvent.scroll(window); await new Promise((r) => requestAnimationFrame(() => r(null))) })
    expect(screen.getByTestId('status-bar-strip').style.opacity).toBe('1')
    view.unmount()
    scrollTo.mockRestore()
  })
})

describe('DetailNavBar pinned', () => {
  it('stays at the top with its own ground and the safe area', () => {
    render(<MemoryRouter><DetailNavBar pinned="subtle" title="Detail" /></MemoryRouter>)
    expect(screen.getByTestId('pinned-bar')).toHaveClass('sticky', 'top-0', 'bg-surface-subtle', 'pt-[env(safe-area-inset-top)]', 'lg:hidden')
  })
  it('is a plain bar without it', () => {
    render(<MemoryRouter><DetailNavBar title="Detail" /></MemoryRouter>)
    expect(screen.queryByTestId('pinned-bar')).toBeNull()
  })
})

describe('the clock over a cover', () => {
  function Screen({ bottom }: { bottom: { now: number } }) {
    const ref = useRef<HTMLDivElement>(null)
    return (
      <>
        <CoverStatusBar cover={ref} />
        <div ref={(el) => { ref.current = el; if (el) el.getBoundingClientRect = () => ({ bottom: bottom.now }) as DOMRect }} />
      </>
    )
  }
  it('is light until the cover has passed, then dark over a white strip', async () => {
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(59)
    const bottom = { now: 440 }
    const view = render(<Screen bottom={bottom} />)
    await waitFor(() => expect(statusBar).toHaveBeenLastCalledWith('dark-bg'))
    bottom.now = 70
    fireEvent.scroll(document)
    await waitFor(() => expect(statusBar).toHaveBeenLastCalledWith('dark-bg'))
    expect(screen.getByTestId('cover-status-strip')).toHaveAttribute('data-past', 'false')
    bottom.now = 50
    fireEvent.scroll(document)
    expect(statusBar).toHaveBeenLastCalledWith('light-bg')
    expect(screen.getByTestId('cover-status-strip')).toHaveAttribute('data-past', 'true')
    bottom.now = 300
    fireEvent.scroll(document)
    await waitFor(() => expect(statusBar).toHaveBeenLastCalledWith('dark-bg'))
    view.unmount()
    expect(statusBar).toHaveBeenLastCalledWith('light-bg')
    height.mockRestore()
  })
})
