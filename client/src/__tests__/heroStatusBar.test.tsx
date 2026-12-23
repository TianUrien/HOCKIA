/**
 * Batch C (2026-10-21): light status-bar glyphs over photo heroes, dark once
 * the compact glass header appears, dark again on leaving (native only; the
 * helper is a web no-op).
 */
import { render, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const setBar = vi.hoisted(() => vi.fn())
vi.mock('@/lib/nativeUi', () => ({ setStatusBarForBackground: setBar }))

import { CompactHeader } from '@/components/profile/v2/ProfileChrome'
import { useNavChrome } from '@/lib/navChrome'

describe('profile hero status bar', () => {
  beforeEach(() => setBar.mockClear())

  it('light glyphs over the hero, dark when the compact header shows, dark on leaving', async () => {
    const { rerender, unmount } = render(<CompactHeader name="Ana" visible={false} owner={false} onShare={vi.fn()} />)
    // Not before the cover is on screen: white glyphs on the light loading shapes.
    expect(setBar).not.toHaveBeenCalled()
    await waitFor(() => expect(setBar).toHaveBeenLastCalledWith('dark-bg'))
    rerender(<CompactHeader name="Ana" visible owner={false} onShare={vi.fn()} />)
    expect(setBar).toHaveBeenLastCalledWith('light-bg')
    rerender(<CompactHeader name="Ana" visible={false} owner={false} onShare={vi.fn()} />)
    await waitFor(() => expect(setBar).toHaveBeenLastCalledWith('dark-bg'))
    unmount()
    expect(setBar).toHaveBeenLastCalledWith('light-bg')
  })

  it('goes dark while a pushed screen covers the mounted hero, and back to the hero\'s own value', async () => {
    const over = (on: boolean) => useNavChrome.getState().setLeafOverStatusBar(on)
    const { rerender } = render(<CompactHeader name="Ana" visible={false} owner onShare={vi.fn()} />)
    over(true)
    expect(setBar).toHaveBeenLastCalledWith('light-bg')
    over(false)
    expect(setBar).toHaveBeenLastCalledWith('dark-bg')
    rerender(<CompactHeader name="Ana" visible owner onShare={vi.fn()} />)
    over(true)
    over(false)
    expect(setBar).toHaveBeenLastCalledWith('light-bg')
  })

  it('never turns light after the profile was left', async () => {
    render(<CompactHeader name="Ana" visible={false} owner onShare={vi.fn()} />).unmount()
    await new Promise((r) => setTimeout(r, 60))
    expect(setBar).not.toHaveBeenCalledWith('dark-bg')
  })
})
