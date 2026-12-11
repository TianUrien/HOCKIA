import { create } from 'zustand'

/**
 * One start sheet on every create entry (Create with Hockia AI, slice 1,
 * founder decision 3 of 2026-12-10): "Tell Hockia AI", "Post again" (or "Run
 * again" for a campaign) and "Start from scratch". Mounted once for the app
 * (CreateStartHost) and opened from any entry through `startCreate`.
 *
 * Phone only for now: desktop keeps today's editors until the web design has
 * its own build go, so on a wide screen `startCreate` opens the editor as before.
 */
export type CreateKind = 'opportunity' | 'campaign'

export const NEW_OPPORTUNITY_PATH = '/dashboard/opportunities/new'
export const NEW_CAMPAIGN_PATH = '/dashboard/offers/new'

interface CreateStartState {
  kind: CreateKind | null
  open: (kind: CreateKind) => void
  close: () => void
}

export const useCreateStart = create<CreateStartState>((set) => ({
  kind: null,
  open: (kind) => set({ kind }),
  close: () => set({ kind: null }),
}))

const WIDE = '(min-width: 1024px)'
const isWide = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(WIDE).matches

/** Open the start sheet on a phone; on a wide screen go straight to the editor, as today. */
export function startCreate(kind: CreateKind, navigate: (to: string) => void): void {
  if (isWide()) { navigate(kind === 'opportunity' ? NEW_OPPORTUNITY_PATH : NEW_CAMPAIGN_PATH); return }
  useCreateStart.getState().open(kind)
}

/**
 * For entries that hold an address (goal rows, "next step" cards): the plain
 * "new" address opens the start sheet; any other address is followed.
 */
export function goOrStartCreate(to: string, navigate: (to: string) => void): void {
  if (to === NEW_OPPORTUNITY_PATH) startCreate('opportunity', navigate)
  else if (to === NEW_CAMPAIGN_PATH) startCreate('campaign', navigate)
  else navigate(to)
}

export type EndedOffer = { id: string; title: string | null; ended_at: string | null }

/** The brand's most recently ended campaign, from the same list the campaigns page reads. */
export function lastEnded(offers: ReadonlyArray<EndedOffer & { status: string }>): EndedOffer | null {
  const ended = offers.filter((o) => o.status === 'ended')
  ended.sort((a, b) => (b.ended_at ?? '').localeCompare(a.ended_at ?? ''))
  return ended[0] ?? null
}
