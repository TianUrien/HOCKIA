/**
 * The Community search box and ?q= (Sentry JAVASCRIPT-REACT-FV, 2026-12-22):
 * two writes still on the way made the box and the address swap two values
 * until React stopped the screen. The address we write comes back later as
 * new search params; here the test decides when each echo arrives.
 */
import { act, renderHook } from '@testing-library/react'
import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ params: new URLSearchParams(), writes: [] as string[] }))

vi.mock('react-router-dom', () => ({
  useSearchParams: () => [h.params, (next: URLSearchParams) => {
    const q = next.get('q') ?? ''
    h.writes.push(q)
    // The address itself changes at once; the params the hook reads lag behind.
    window.history.replaceState(null, '', q ? `/community?q=${encodeURIComponent(q)}` : '/community')
  }],
}))

import { useSearchTextInUrl } from '@/hooks/useSearchTextInUrl'

function useBox(initial: string) {
  const [text, setText] = useState(initial)
  useSearchTextInUrl(text, setText)
  return { text, setText }
}

/** The router hands the hook new params: an echo of a write, or a navigation. */
const deliver = (q: string, rerender: () => void) => {
  h.params = new URLSearchParams(q ? { q } : {})
  act(() => { rerender() })
}

describe('search box and ?q=', () => {
  beforeEach(() => {
    h.params = new URLSearchParams()
    h.writes = []
    window.history.replaceState(null, '', '/community')
  })

  it('two writes on the way: the older echo does not put the old text back', () => {
    const { result, rerender } = renderHook(() => useBox(''))
    act(() => { result.current.setText('spain') })
    act(() => { result.current.setText('spain hockey need') })
    expect(h.writes).toEqual(['spain', 'spain hockey need'])

    deliver('spain', rerender)
    expect(result.current.text).toBe('spain hockey need')
    deliver('spain hockey need', rerender)
    expect(result.current.text).toBe('spain hockey need')
    // No further writes: the two values never swap.
    expect(h.writes).toEqual(['spain', 'spain hockey need'])
  })

  it('a trailing space survives the echo of the trimmed text', () => {
    const { result, rerender } = renderHook(() => useBox(''))
    act(() => { result.current.setText('spain') })
    act(() => { result.current.setText('spain ') })
    deliver('spain', rerender)
    expect(result.current.text).toBe('spain ')
    expect(h.writes).toEqual(['spain'])
  })

  it('a navigation made elsewhere is read into the box', () => {
    const { result, rerender } = renderHook(() => useBox(''))
    act(() => { result.current.setText('spain') })
    deliver('spain', rerender)
    window.history.replaceState(null, '', '/community?q=ana')
    deliver('ana', rerender)
    expect(result.current.text).toBe('ana')
    expect(h.writes).toEqual(['spain'])
  })

  it('an echo that never arrives does not hide a later navigation to the same text', () => {
    const { result, rerender } = renderHook(() => useBox(''))
    act(() => { result.current.setText('a') })
    act(() => { result.current.setText('ab') })
    // Only the last write comes back; the first was skipped by the router.
    deliver('ab', rerender)
    act(() => { result.current.setText('abc') })
    deliver('abc', rerender)
    window.history.replaceState(null, '', '/community?q=a')
    deliver('a', rerender)
    expect(result.current.text).toBe('a')
  })

  it('clearing the box removes ?q=', () => {
    window.history.replaceState(null, '', '/community?q=ana')
    h.params = new URLSearchParams({ q: 'ana' })
    const { result, rerender } = renderHook(() => useBox('ana'))
    expect(h.writes).toEqual([])
    act(() => { result.current.setText('') })
    expect(h.writes).toEqual([''])
    deliver('', rerender)
    expect(result.current.text).toBe('')
  })
})
