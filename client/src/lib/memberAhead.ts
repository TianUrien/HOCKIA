import { cachedAvatarFull, prefetchAvatarFull } from '@/hooks/useAvatarFull'
import { preloadAhead } from '@/lib/imageWarm'
import { queryClient } from '@/lib/queryClient'
import { qk } from '@/lib/queryKeys'

/** What the grid and the preview know about a member's photos. */
export interface PhotoMember {
  id: string
  role: string | null
  avatar_url: string | null
}

/** The photo a member's card opens on: the avatar for people, the first media photo for clubs. */
export function firstPhotoOf(m: PhotoMember): string | null {
  if (m.role === 'brand') return null
  if (m.role !== 'club' && m.avatar_url) return cachedAvatarFull(m.id) ?? m.avatar_url
  return queryClient.getQueryData<string[]>(qk.memberPhotos(m.id))?.[0] ?? null
}

/**
 * Load ahead of the tap (founder request 2026-12-01): when a member's card
 * has painted in the Community grid, the full-screen photo their preview
 * opens on starts downloading, so the tap finds it already in the browser.
 * Cards that appear together are handled in one batch.
 */
const waiting = new Map<string, PhotoMember>()
let timer: ReturnType<typeof setTimeout> | null = null

async function flush(): Promise<void> {
  timer = null
  const batch = [...waiting.values()]
  waiting.clear()
  const people = batch.filter((m) => m.role !== 'club' && m.role !== 'brand' && m.avatar_url).map((m) => m.id)
  if (people.length > 0) await prefetchAvatarFull(people).catch(() => undefined)
  for (const m of batch) preloadAhead(firstPhotoOf(m))
}

export function memberCardShown(m: PhotoMember): void {
  if (m.role === 'brand') return
  waiting.set(m.id, m)
  timer ??= setTimeout(() => { void flush() }, 250)
}
