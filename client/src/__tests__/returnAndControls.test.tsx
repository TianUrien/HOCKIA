import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { CompactBar, FiltersButton } from '@/components/nav/CompactBar'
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

describe('One views card for a brand', () => {
  it('the general views card gives way to the brand step, which opens its viewers', () => {
    expect(read('components/pulse/ActivityCards.tsx')).toContain("views > 0 && !primary.some((s) => s.key === 'brand')")
  })
})
