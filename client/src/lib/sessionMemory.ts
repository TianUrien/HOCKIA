/**
 * What the app keeps in memory to open a screen as the member last saw it
 * (the club's opportunities, the Activity cards, kept screen state) belongs to
 * that member's session. Each keeper registers how to forget; signing out, an
 * account switch and deleting the account all end the session and call them.
 */
const forgetters = new Set<() => void>()

export function forgetOnSessionEnd(forget: () => void): void {
  forgetters.add(forget)
}

export function forgetSessionMemory(): void {
  forgetters.forEach((forget) => forget())
}
