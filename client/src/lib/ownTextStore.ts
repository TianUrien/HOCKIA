import type { TwoTexts } from '@/lib/ownText'

/**
 * The person's own text of an opportunity draft, kept on this device until the
 * draft is posted or deleted, or they sign out. A phone closes the app while
 * somebody looks up a detail elsewhere; coming back to a draft with only
 * Hockia AI's text would lose theirs (design 2026-12-30). Never sent anywhere:
 * the draft row holds only the text on screen.
 */
const PREFIX = 'hockia.roleOwnText:'
const MAX_DRAFTS = 20
// The description's own limit. Written here, not imported: sign-out loads this file, and it must stay small.
const TEXT_MAX = 2000
const NONE: TwoTexts = { other: '', shown: 'mine', aiWrote: '' }
type Kept = TwoTexts & { at: number }

const keyOf = (userId: string) => `${PREFIX}${userId}`
function readAll(userId: string): Record<string, Kept> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(keyOf(userId)) ?? '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, Kept>) : {}
  } catch {
    return {}
  }
}
function writeAll(userId: string, all: Record<string, Kept>): void {
  try {
    if (Object.keys(all).length === 0) localStorage.removeItem(keyOf(userId))
    else localStorage.setItem(keyOf(userId), JSON.stringify(all))
  } catch {
    // Private mode or a full store: the text lives while the screen is open, as before.
  }
}

/** Keep the draft's other text, or forget it when there is none. The oldest drafts go first past the limit. */
export function keepOwnText(userId: string, draftId: string, texts: TwoTexts): void {
  const all = readAll(userId)
  if (!texts.other.trim()) {
    if (!(draftId in all)) return
    delete all[draftId]
  } else {
    all[draftId] = { other: texts.other.slice(0, TEXT_MAX), shown: texts.shown, aiWrote: texts.aiWrote.slice(0, TEXT_MAX), at: Date.now() }
    const ids = Object.keys(all).sort((a, b) => (all[b].at ?? 0) - (all[a].at ?? 0))
    for (const old of ids.slice(MAX_DRAFTS)) delete all[old]
  }
  writeAll(userId, all)
}

/** The kept texts of a draft, checked field by field: a damaged entry reads as none. */
export function keptOwnText(userId: string, draftId: string): TwoTexts {
  const k = readAll(userId)[draftId] as Partial<Kept> | undefined
  if (!k || typeof k.other !== 'string' || typeof k.aiWrote !== 'string' || (k.shown !== 'mine' && k.shown !== 'ai')) return NONE
  return { other: k.other, shown: k.shown, aiWrote: k.aiWrote }
}

export function forgetOwnText(userId: string, draftId: string): void {
  const all = readAll(userId)
  if (!(draftId in all)) return
  delete all[draftId]
  writeAll(userId, all)
}

/** Sign-out: nobody's texts stay on a shared device. */
export function forgetAllOwnTexts(): void {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(PREFIX)) localStorage.removeItem(key)
  } catch {
    // No storage: nothing was kept.
  }
}
