import { describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { backOverlayCount, handleNativeBack, hasEarlierScreen, registerBackGuard, registerBackOverlay, runBackGuard, type BackDeps } from '@/lib/nativeBack'
import { activeFocusTrapCount } from '@/hooks/useFocusTrap'
import { useBackGuard } from '@/hooks/useBackGuard'
import { BottomSheet } from '@/components/ui/BottomSheet'

/**
 * Android system Back (lib/nativeBack.ts): with a sheet or modal open it
 * closes the top one, like Escape on the web; otherwise it navigates; at the
 * first screen it sends the app to the background. Before, Back navigated
 * the screen behind an open sheet (device lab, 2026-11-21).
 */
const deps = (over: Partial<BackDeps> & { counts: number[] }): BackDeps & { goBack: ReturnType<typeof vi.fn>; leaveApp: ReturnType<typeof vi.fn>; pressEscape: ReturnType<typeof vi.fn> } => {
  const counts = [...over.counts]
  return {
    overlayCount: () => (counts.length > 1 ? (counts.shift() as number) : counts[0]),
    pressEscape: vi.fn(),
    goBack: vi.fn(),
    leaveApp: vi.fn(),
    wait: () => Promise.resolve(),
    ...over,
  } as never
}

describe('one Back press', () => {
  it('closes the open overlay and does not navigate', async () => {
    const d = deps({ counts: [1, 0] })
    expect(await handleNativeBack(true, d)).toBe('closed-overlay')
    expect(d.pressEscape).toHaveBeenCalledTimes(1)
    expect(d.goBack).not.toHaveBeenCalled()
    expect(d.leaveApp).not.toHaveBeenCalled()
  })

  it('with two stacked overlays closes one layer only', async () => {
    const d = deps({ counts: [2, 1] })
    expect(await handleNativeBack(true, d)).toBe('closed-overlay')
    expect(d.pressEscape).toHaveBeenCalledTimes(1)
    expect(d.goBack).not.toHaveBeenCalled()
  })

  it('with nothing open navigates back, as before', async () => {
    const d = deps({ counts: [0] })
    expect(await handleNativeBack(true, d)).toBe('navigated')
    expect(d.pressEscape).not.toHaveBeenCalled()
    expect(d.goBack).toHaveBeenCalledTimes(1)
  })

  it('at the first screen sends the app to the background', async () => {
    const d = deps({ counts: [0] })
    expect(await handleNativeBack(false, d)).toBe('left-app')
    expect(d.leaveApp).toHaveBeenCalledTimes(1)
    expect(d.goBack).not.toHaveBeenCalled()
  })

  it('a screen that asks before losing changes answers Back itself', async () => {
    const d = deps({ counts: [0], guard: () => true })
    expect(await handleNativeBack(true, d)).toBe('answered')
    expect(d.goBack).not.toHaveBeenCalled()
  })

  it('the question it opened closes first, and the guard goes with its screen', () => {
    const back = vi.fn()
    const off = registerBackGuard({ back, holdsSwipe: () => true })
    const closeOverlay = registerBackOverlay()
    expect(runBackGuard()).toBe(false)
    closeOverlay()
    expect(runBackGuard()).toBe(true)
    expect(back).toHaveBeenCalledTimes(1)
    off()
    expect(runBackGuard()).toBe(false)
  })

  it('an overlay that ignores Escape never traps the member: Back falls through to navigation', async () => {
    const d = deps({ counts: [1, 1] })
    expect(await handleNativeBack(true, d)).toBe('navigated')
    expect(d.pressEscape).toHaveBeenCalledTimes(1)
    expect(d.goBack).toHaveBeenCalledTimes(1)
  })
})

function Sheets() {
  const [first, setFirst] = useState(true)
  const [second, setSecond] = useState(true)
  return (
    <>
      <BottomSheet open={first} onClose={() => setFirst(false)} ariaLabel="First"><button type="button">one</button></BottomSheet>
      <BottomSheet open={second} onClose={() => setSecond(false)} ariaLabel="Second"><button type="button">two</button></BottomSheet>
    </>
  )
}

describe('with the real sheets', () => {
  const real = (): BackDeps & { goBack: ReturnType<typeof vi.fn> } => ({
    overlayCount: activeFocusTrapCount,
    pressEscape: () => { (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })) },
    goBack: vi.fn(),
    leaveApp: vi.fn(),
    wait: () => act(async () => { await Promise.resolve() }),
  }) as never

  it('Back closes the top sheet, then the one under it, then navigates', async () => {
    render(<Sheets />)
    expect(screen.getByRole('dialog', { name: 'Second' })).toBeInTheDocument()
    expect(activeFocusTrapCount()).toBe(2)

    const d = real()
    let done = ''
    await act(async () => { done = await handleNativeBack(true, d) })
    expect(done).toBe('closed-overlay')
    expect(screen.queryByRole('dialog', { name: 'Second' })).not.toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'First' })).toBeInTheDocument()

    await act(async () => { done = await handleNativeBack(true, d) })
    expect(done).toBe('closed-overlay')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(d.goBack).not.toHaveBeenCalled()

    await act(async () => { done = await handleNativeBack(true, d) })
    expect(done).toBe('navigated')
    expect(d.goBack).toHaveBeenCalledTimes(1)
  })
})

describe('an overlay with no focus trap (the Hockia AI sheet)', () => {
  it('counts while it is registered, so Back closes it instead of navigating the page behind', async () => {
    const before = backOverlayCount()
    const unregister = registerBackOverlay()
    expect(backOverlayCount()).toBe(before + 1)
    const goBack = vi.fn()
    // The sheet closes on Escape and takes itself off the count.
    const done = await handleNativeBack(true, { overlayCount: backOverlayCount, pressEscape: unregister, goBack, leaveApp: vi.fn(), wait: () => Promise.resolve() })
    expect(done).toBe('closed-overlay')
    expect(goBack).not.toHaveBeenCalled()
    expect(backOverlayCount()).toBe(before)
  })

  it('unregistering twice takes it off the count once', () => {
    const before = backOverlayCount()
    const unregister = registerBackOverlay()
    unregister(); unregister()
    expect(backOverlayCount()).toBe(before)
  })
})

describe('a form with several steps on one page', () => {
  function Form() {
    const [step, setStep] = useState(3)
    useBackGuard(step > 1, () => setStep((n) => n - 1))
    return <p>{`step ${step}`}</p>
  }
  it('Back goes one step back each time, leaves from the first step, and lets go when closed', () => {
    const view = render(<Form />)
    act(() => { expect(runBackGuard()).toBe(true) })
    expect(screen.getByText('step 2')).toBeTruthy()
    act(() => { expect(runBackGuard()).toBe(true) })
    expect(screen.getByText('step 1')).toBeTruthy()
    expect(runBackGuard()).toBe(false)
    view.unmount()
    render(<Form />).unmount()
    expect(runBackGuard()).toBe(false)
  })
})

describe('a screen a notification opened with the app closed', () => {
  it('counts the Home behind it, which the WebView leaves out; the first screen still leaves', () => {
    window.history.replaceState({ idx: 1 }, '')
    expect(hasEarlierScreen(false)).toBe(true)
    window.history.replaceState({ idx: 0 }, '')
    expect(hasEarlierScreen(false)).toBe(false)
    expect(hasEarlierScreen(true)).toBe(true)
    window.history.replaceState(null, '')
  })
})
