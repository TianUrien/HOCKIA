import { describe, expect, it } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useKeptState } from '@/hooks/useKeptState'

describe('useKeptState', () => {
  it('opens as it was left, for the same owner only', () => {
    const first = renderHook(() => useKeptState<string[]>('prompt:club1', []))
    act(() => first.result.current[1](['a', 'b']))
    act(() => first.result.current[1]((rows) => rows.filter((r) => r !== 'a')))
    first.unmount()
    expect(renderHook(() => useKeptState<string[]>('prompt:club1', [])).result.current[0]).toEqual(['b'])
    expect(renderHook(() => useKeptState<string[]>('prompt:club2', [])).result.current[0]).toEqual([])
  })
})
