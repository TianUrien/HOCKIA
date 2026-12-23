import { useCallback, useState } from 'react'
import { forgetOnSessionEnd } from '@/lib/sessionMemory'

const KEPT = new Map<string, unknown>()
forgetOnSessionEnd(() => KEPT.clear())

/**
 * useState that opens with the last value this app session held under `key`,
 * so Back draws a screen as it was left while a fresh read runs. Memory only.
 * Put the owner's id in the key: one account never opens on another's value.
 * The key is read once, on mount.
 */
export function useKeptState<T>(key: string, initial: T): [T, (next: T | ((prev: T) => T)) => void] {
  const [at] = useState(key)
  const [value, setValue] = useState<T>(() => (KEPT.has(at) ? (KEPT.get(at) as T) : initial))
  const set = useCallback((next: T | ((prev: T) => T)) => {
    setValue((prev) => {
      const v = typeof next === 'function' ? (next as (p: T) => T)(prev) : next
      KEPT.set(at, v)
      return v
    })
  }, [at])
  return [value, set]
}
