import { useEffect, useState } from 'react'

/** Long enough for a slow phone connection; after it, what is ready shows. */
export const SECTIONS_WAIT_MS = 3000

/**
 * A profile's sections appear together, in their final order: each read ends
 * at its own time, and showing them one by one pushed the page down on open
 * (cold club profile, 2026-12-17). False while the reads that decide which
 * sections exist are pending, at most SECTIONS_WAIT_MS; once true it stays
 * true for this profile, so a later refresh is quiet.
 */
export function useSectionsReady(profileId: string | null | undefined, pending: boolean): boolean {
  const id = profileId ?? ''
  const [readyFor, setReadyFor] = useState<string | null>(null)
  useEffect(() => {
    if (!pending) { setReadyFor(id); return }
    const limit = setTimeout(() => setReadyFor(id), SECTIONS_WAIT_MS)
    return () => clearTimeout(limit)
  }, [id, pending])
  return !pending || readyFor === id
}
