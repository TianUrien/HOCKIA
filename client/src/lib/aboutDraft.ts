/** Longest bio a member can save. */
export const BIO_MAX = 1500

/** Typed, unsaved About text per member, kept for the session: closing the
 *  sheet by swipe or scrim never costs what was written (design spec
 *  2026-12-13). */
const drafts = new Map<string, string>()

export const aboutDrafts = {
  get: (userId: string) => drafts.get(userId),
  set: (userId: string, text: string) => { drafts.set(userId, text) },
  clear: (userId: string) => { drafts.delete(userId) },
  /** Test hook: forget every kept draft. */
  reset: () => drafts.clear(),
}
