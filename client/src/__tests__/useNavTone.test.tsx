import { act, renderHook } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { useNavTone } from '@/hooks/useNavTone'

afterEach(() => { document.body.innerHTML = '' })

it('turns light while a light section is under the bar, and dark again after it', () => {
  document.body.innerHTML = '<div data-nav-tone="light"></div>'
  const section = document.querySelector('div')!
  const place = (top: number, bottom: number) => {
    section.getBoundingClientRect = () => ({ top, bottom }) as DOMRect
    act(() => { window.dispatchEvent(new Event('scroll')) })
  }
  const { result } = renderHook(() => useNavTone())
  place(600, 1400)
  expect(result.current).toBe('dark')
  place(20, 800)
  expect(result.current).toBe('light')
  place(-900, 10)
  expect(result.current).toBe('dark')
})
