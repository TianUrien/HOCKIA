import { describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { useEffect, useState } from 'react'
import PushStack, { type StackScreen } from '@/components/nav/PushStack'
import { placeStackBar, useHideTabBar, useNavChrome, tabBarHidden } from '@/lib/navChrome'
import { currentEdgeDrag } from '@/lib/edgeBack'

// Reduce Motion: the stack crossfades over 200 ms, driven by requestAnimationFrame.
vi.mock('@/lib/spring', async (orig) => ({ ...(await orig<typeof import('@/lib/spring')>()), prefersReducedMotion: () => true }))

function Leaf({ label }: { label: string }) {
  useHideTabBar(true)
  return <p>{label}</p>
}

let renders = 0
function Host({ leaf }: { leaf: string | null }) {
  const [, setTick] = useState(0)
  renders++
  // A parent that re-renders on its own: every render builds a new element.
  useEffect(() => { const id = setTimeout(() => setTick((t) => t + 1), 0); return () => clearTimeout(id) }, [])
  const top: StackScreen | null = leaf ? { key: leaf, depth: 1, back: () => {}, node: <Leaf label={leaf} /> } : null
  return <PushStack enabled top={top} base={<p>profile</p>} />
}

async function settle() {
  await act(async () => { await new Promise((r) => setTimeout(r, 300)) })
}

describe('PushStack (UX polish I, 2026-12-15)', () => {
  it('opens a screen at the field it was asked for', async () => {
    const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const ui = (top: StackScreen | null) => <PushStack enabled top={top} base={<p>profile</p>} />
    const { rerender } = render(ui(null))
    rerender(ui({ key: 'edit-1', depth: 1, back: () => {}, openAt: (layer) => (layer.textContent === 'edit' ? 420 : 0), node: <Leaf label="edit" /> }))
    await settle()
    expect(scroll.mock.calls.some((c) => JSON.stringify(c).includes('420'))).toBe(true)
    scroll.mockRestore()
  })

  it('keeps the base mounted under a pushed screen and does not loop on new elements', async () => {
    renders = 0
    const { rerender } = render(<Host leaf={null} />)
    await settle()
    rerender(<Host leaf="edit" />)
    await settle()
    expect(renders).toBeLessThan(20)
    expect(screen.getByText('profile')).toBeTruthy()
    expect(screen.getByText('edit')).toBeTruthy()
    expect(document.querySelector('[data-stack-layer="base"]')?.getAttribute('inert')).toBe('')
    expect(tabBarHidden(useNavChrome.getState())).toBe(true)
    expect(currentEdgeDrag()).not.toBeNull()
    expect(useNavChrome.getState().leafOverStatusBar).toBe(true)
  })

  it('pops back to the base and shows the tab bar again', async () => {
    const { rerender } = render(<Host leaf="edit" />)
    await settle()
    rerender(<Host leaf={null} />)
    await settle()
    expect(screen.queryByText('edit')).toBeNull()
    expect(document.querySelector('[data-stack-layer="base"]')?.hasAttribute('inert')).toBe(false)
    expect(tabBarHidden(useNavChrome.getState())).toBe(false)
    expect(currentEdgeDrag()).toBeNull()
    expect(useNavChrome.getState().leafOverStatusBar).toBe(false)
  })

  it('a touch in the edge zone that is not a swipe leaves both screens as they were', async () => {
    const { rerender } = render(<Host leaf={null} />)
    await settle()
    rerender(<Host leaf="edit" />)
    await settle()
    const base = document.querySelector<HTMLElement>('[data-stack-layer="base"]')!
    const leaf = document.querySelector<HTMLElement>('[data-stack-layer="edit"]')!
    act(() => currentEdgeDrag()!.prepare())
    expect(base.style.visibility).toBe('visible')
    expect(base.hasAttribute('inert')).toBe(true)
    act(() => currentEdgeDrag()!.release())
    expect(base.style.visibility).toBe('hidden')
    expect(leaf.style.cssText).toBe('')
  })

  it('a cancelled swipe keeps the pushed screen and its status bar', async () => {
    const { rerender } = render(<Host leaf={null} />)
    await settle()
    rerender(<Host leaf="edit" />)
    await settle()
    act(() => { const d = currentEdgeDrag()!; d.prepare(); d.begin(); d.move(40); d.end(false, 900) })
    await settle()
    expect(document.querySelector<HTMLElement>('[data-stack-layer="base"]')!.style.visibility).toBe('hidden')
    expect(useNavChrome.getState().leafOverStatusBar).toBe(true)
    expect(tabBarHidden(useNavChrome.getState())).toBe(true)
  })

  it('the tab bar stays still over a pushed screen that keeps it', async () => {
    const bar = <nav ref={placeStackBar} data-stack-bar data-testid="bar" />
    const screenFor = (key: string, hides: boolean): StackScreen => ({ key, depth: 1, back: () => {}, node: hides ? <Leaf label={key} /> : <p>{key}</p> })
    const ui = (top: StackScreen | null) => <>{bar}<PushStack enabled top={top} base={<p>profile</p>} /></>
    const { rerender } = render(ui(null))
    await settle()
    rerender(ui(screenFor('career', false)))
    expect(screen.getByTestId('bar').style.zIndex).toBe('44')
    await settle()
    expect(screen.getByTestId('bar').style.zIndex).toBe('')
    rerender(ui(null))
    await settle()
    rerender(ui(screenFor('edit', true)))
    expect(screen.getByTestId('bar').style.zIndex).toBe('')
    await settle()
  })

  it('leaves a screen outside the stack hiding the bar on its own', () => {
    render(<Leaf label="alone" />)
    expect(useNavChrome.getState().hideTabBar).toBeGreaterThan(0)
  })
})
