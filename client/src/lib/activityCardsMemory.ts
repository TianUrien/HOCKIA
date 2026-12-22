import { forgetOnSessionEnd } from '@/lib/sessionMemory'

/**
 * What the Activity cards showed each member on the last visit of this
 * session. The cards used to arrive one by one as each source answered,
 * pushing the list down and slipping one card above another under the finger
 * (fault 66). Now the last visit's cards are there at once, and the fresh ones
 * replace them together once every source has answered.
 */
const lastShown = new Map<string, unknown>()
forgetOnSessionEnd(() => lastShown.clear())

export const keptActivityCards = <T,>(memberId: string | null | undefined): T | undefined => (memberId ? (lastShown.get(memberId) as T | undefined) : undefined)

export function keepActivityCards(memberId: string, shown: unknown): void {
  lastShown.set(memberId, shown)
}
