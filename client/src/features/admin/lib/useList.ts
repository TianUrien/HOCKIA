import { useCallback, useEffect, useState } from 'react'

/** Reads a list, and again after each change. What was on screen stays while it reads. */
export function useList<T>(read: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null)
  const [failed, setFailed] = useState(false)
  const load = useCallback(async () => { setFailed(false); try { setData(await read()) } catch { setFailed(true) } }, [read])
  useEffect(() => { void load() }, [load])
  return { data, failed, load }
}
