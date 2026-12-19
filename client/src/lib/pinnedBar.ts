import { cn } from '@/lib/utils'

/** The ground of a pinned bar: the same as its page. */
export type PinnedGround = 'white' | 'subtle' | 'muted'

/** A pinned top bar (DetailNavBar `pinned`, the select bar on Applicants). */
export const pinnedBar = (ground: PinnedGround = 'white') =>
  cn('sticky top-0 z-20 pt-[env(safe-area-inset-top)]', ground === 'subtle' ? 'bg-surface-subtle' : ground === 'muted' ? 'bg-surface-muted' : 'bg-white')
