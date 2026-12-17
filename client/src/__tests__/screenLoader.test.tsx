import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { PageLoader, ScreenLoader } from '@/components/PageLoader'
import { ProfileSkeleton } from '@/components/ScreenSkeletons'
import { useNavChrome } from '@/lib/navChrome'

/** A cold start into Opportunities showed the tab bar over an empty page (UX lead, 2026-12-17). */
describe('a page that waits twice', () => {
  const waiting = () => useNavChrome.getState().pageLoading
  beforeEach(() => useNavChrome.setState({ pageLoading: 0 }))

  it('carries the first loader on, and the tab bar keeps waiting', () => {
    const { rerender, unmount } = render(<PageLoader />)
    rerender(<ScreenLoader />)
    expect(screen.getByText(/loading/i)).toBeInTheDocument()
    expect(waiting()).toBeGreaterThan(0)
    unmount()
    expect(waiting()).toBe(0)
  })

  it('between two pages it is a plain blank frame, not the launch screen', () => {
    render(<ScreenLoader />)
    expect(screen.queryByText(/loading/i)).not.toBeInTheDocument()
    expect(waiting()).toBe(1)
  })

  it('a visited profile holds the bar while it loads; your own does not', () => {
    const { unmount } = render(<ProfileSkeleton visited />)
    expect(waiting()).toBe(1)
    unmount()
    render(<ProfileSkeleton />)
    expect(waiting()).toBe(0)
  })
})
