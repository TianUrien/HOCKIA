import { useEffect, useState } from 'react'

/** Reads a page once, with its own "try again". */
export function usePortalRead<T>(read: () => Promise<T>, title: string): { data: T | null; failed: boolean; retry: () => void } {
  const [state, setState] = useState<{ data: T | null; failed: boolean }>({ data: null, failed: false })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => { document.title = `${title} | Hockia Admin` }, [title])
  useEffect(() => {
    let live = true
    setState({ data: null, failed: false })
    read().then((data) => { if (live) setState({ data, failed: false }) }, () => { if (live) setState({ data: null, failed: true }) })
    return () => { live = false }
  }, [read, attempt])
  return { ...state, retry: () => setAttempt((a) => a + 1) }
}
