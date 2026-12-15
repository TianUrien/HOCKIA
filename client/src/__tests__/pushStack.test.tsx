import { describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { useEffect, useState } from 'react'
import PushStack, { type StackScreen } from '@/components/nav/PushStack'
import { useHideTabBar, useNavChrome, tabBarHidden } from '@/lib/navChrome'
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
  })

  it('leaves a screen outside the stack hiding the bar on its own', () => {
    render(<Leaf label="alone" />)
    expect(useNavChrome.getState().hideTabBar).toBeGreaterThan(0)
  })
})
