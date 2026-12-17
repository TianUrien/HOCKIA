/**
 * Which role Community listed for this recruiter the last time, per tab. The
 * recruiting context arrives after the first frame; with this the page opens
 * in the layout it will keep. A hint only: what is read always wins.
 */
export type ScopeHint = 'player' | 'coach' | 'none'

const key = (viewerId: string, tab: string) => `hockia.communityScope.${viewerId}.${tab}`

export function readScopeHint(viewerId: string | null | undefined, tab: string): ScopeHint | null {
  if (!viewerId) return null
  try {
    const v = localStorage.getItem(key(viewerId, tab))
    return v === 'player' || v === 'coach' || v === 'none' ? v : null
  } catch { return null }
}

export function writeScopeHint(viewerId: string, tab: string, hint: ScopeHint): void {
  try { localStorage.setItem(key(viewerId, tab), hint) } catch { /* storage off: the page opens without it */ }
}
