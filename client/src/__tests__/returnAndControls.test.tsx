import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { useState } from 'react'
import userEvent from '@testing-library/user-event'
import { CompactBar, FiltersButton } from '@/components/nav/CompactBar'
import { quietFocus } from '@/lib/quietFocus'
import { rememberPreview, usePreviewOnReturn } from '@/lib/previewReturn'

const read = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8')

describe('Back from a chat (UX lead 2026-12-19)', () => {
  beforeEach(() => { vi.useFakeTimers(); return () => vi.useRealTimers() })
  const Deck = ({ open }: { open: (p: { memberId: string }) => boolean }) => { usePreviewOnReturn(open); return null }

  it('opens the preview the member left, once, on the same history entry', () => {
    window.history.replaceState({ key: 'list' }, '')
    rememberPreview({ key: 'list', memberId: 'm11', ids: ['m10', 'm11'], label: 'All members' })
    const open = vi.fn(() => true)
    const first = render(<Deck open={open} />)
    act(() => { vi.advanceTimersByTime(200) })
    expect(open).toHaveBeenCalledTimes(1)
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ memberId: 'm11' }))
    first.unmount()
    render(<Deck open={open} />)
    act(() => { vi.advanceTimersByTime(200) })
    expect(open).toHaveBeenCalledTimes(1)
  })

  it('opens nothing on another visit to the list', () => {
    window.history.replaceState({ key: 'other' }, '')
    rememberPreview({ key: 'list', memberId: 'm11', ids: ['m11'], label: '' })
    const open = vi.fn(() => true)
    render(<Deck open={open} />)
    act(() => { vi.advanceTimersByTime(4000) })
    expect(open).not.toHaveBeenCalled()
  })

  it('leaves the list alone when the member already moves it', () => {
    window.history.replaceState({ key: 'list' }, '')
    rememberPreview({ key: 'list', memberId: 'm11', ids: ['m11'], label: '' })
    const open = vi.fn(() => true)
    render(<Deck open={open} />)
    fireEvent.touchStart(window)
    act(() => { vi.advanceTimersByTime(4000) })
    expect(open).not.toHaveBeenCalled()
  })
})

describe('The compact bar of Community and Opportunities', () => {
  const bar = (shown: boolean, hidden: boolean) => render(<CompactBar shown={shown} hidden={hidden} testId="bar"><FiltersButton count={2} label="Filters, 2 active" onClick={() => {}} /></CompactBar>)
  it('cannot be reached while the page controls are on screen, or while it is away', () => {
    const a = bar(false, false)
    expect(screen.getByTestId('bar')).toHaveAttribute('aria-hidden', 'true')
    a.unmount()
    bar(true, true)
    expect(screen.getByTestId('bar')).toHaveAttribute('aria-hidden', 'true')
  })
  it('carries the filters with how many are on', () => {
    bar(true, false)
    expect(screen.getByRole('button', { name: 'Filters, 2 active' })).toHaveTextContent('2')
  })
})

describe('Searching in the compact bar', () => {
  const open = vi.fn()
  // The bar stays only while its field is focused, like Community's after typing.
  const Bar = () => {
    const [focused, setFocused] = useState(false)
    return (
      <>
        <button type="button" onClick={() => setFocused(true)}>show</button>
        <CompactBar shown={focused} hidden={false} testId="bar">
          <input aria-label="Search" onMouseDown={quietFocus} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} />
          <FiltersButton count={0} label="Filters" onClick={open} />
        </CompactBar>
      </>
    )
  }

  it('one tap on Filters opens them while the keyboard is up, and the field lets go', async () => {
    open.mockClear()
    render(<Bar />)
    const field = screen.getByLabelText('Search')
    act(() => field.focus())
    let heldAtClick = false
    open.mockImplementation(() => { heldAtClick = screen.getByTestId('bar').getAttribute('aria-hidden') !== 'true' })
    const filters = screen.getByRole('button', { name: 'Filters' })
    const down = fireEvent.mouseDown(filters)
    expect(down).toBe(false) // the tap does not take the focus
    expect(field).toHaveFocus()
    fireEvent.mouseUp(filters)
    fireEvent.click(filters)
    expect(open).toHaveBeenCalledTimes(1)
    expect(heldAtClick).toBe(true)
    expect(field).not.toHaveFocus()
  })

  it('tapping the field focuses it without scrolling the page', async () => {
    render(<Bar />)
    const field = screen.getByLabelText('Search')
    const focus = vi.spyOn(field, 'focus')
    await userEvent.click(screen.getByText('show'))
    expect(fireEvent.mouseDown(field)).toBe(false)
    expect(focus).toHaveBeenCalledWith({ preventScroll: true })
    expect(field).toHaveFocus()
    // Already focused: the tap moves the caret as usual.
    expect(fireEvent.mouseDown(field)).toBe(true)
  })
})

describe('One views card for a brand', () => {
  it('the general views card gives way to the brand step, which opens its viewers', () => {
    expect(read('components/pulse/ActivityCards.tsx')).toContain("views > 0 && !primary.some((s) => s.key === 'brand')")
  })
})
