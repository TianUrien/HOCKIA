import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useScrolled } from '@/hooks/useScrolled'

describe('useScrolled', () => {
  it('flips past the threshold and back', () => {
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })
    const { result } = renderHook(() => useScrolled(8))
    expect(result.current).toBe(false)
    act(() => {
      Object.defineProperty(window, 'scrollY', { value: 9, configurable: true })
      window.dispatchEvent(new Event('scroll'))
    })
    expect(result.current).toBe(true)
    act(() => {
      Object.defineProperty(window, 'scrollY', { value: 8, configurable: true })
      window.dispatchEvent(new Event('scroll'))
    })
    expect(result.current).toBe(false)
  })
})
