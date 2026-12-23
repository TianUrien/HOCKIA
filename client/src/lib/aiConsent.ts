/**
 * Permission before Hockia AI sends anything (fault 71, 2026-12-23).
 *
 * What a member writes or attaches goes to our AI provider. They are told so
 * and asked once per member and device, the first time they SEND something:
 * a message, a CV, photos, links, a draft request. Opening Hockia AI or typing
 * never asks. "Not now" sends nothing and asks again at the next send.
 *
 * Two layers, so no send can slip past:
 *  - the tap handler calls `ensureAiConsent()` first, before any state
 *    changes: on "Not now" the screen stays exactly as it was;
 *  - `aiInvoke` (and the nl-search transport) checks again in front of the
 *    network call. A handler that forgot the first layer then fails like an
 *    unavailable service instead of sending.
 *
 * Calls that used to run without a tap (the recruiter's opinion card, the
 * note on a player's application, the decline draft, a campaign's "where
 * members find it") never run without permission either: each waits for
 * `hasAiConsent()` and, except the campaign step, shows a small button that
 * asks. Listed in docs/design-handoff/decisions.md.
 */
import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/lib/auth'

/** The companies that receive the data in production. Shown in the sheet. */
export const AI_PROVIDERS = 'Anthropic'

const KEY = 'hockia-ai-consent'
const listeners = new Set<() => void>()

function storageKey(): string | null {
  const id = useAuthStore.getState().user?.id
  return id ? `${KEY}:${id}` : null
}

export function hasAiConsent(): boolean {
  const key = storageKey()
  if (!key) return false
  try { return localStorage.getItem(key) === 'allowed' } catch { return false }
}

export function setAiConsent(allowed: boolean): void {
  const key = storageKey()
  if (!key) return
  try {
    if (allowed) localStorage.setItem(key, 'allowed')
    else localStorage.removeItem(key)
  } catch { /* storage blocked: asked again next time */ }
  listeners.forEach((l) => l())
}

/** For the Settings row: re-read when the answer changes. */
export function onAiConsentChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

let asking: Promise<boolean> | null = null

/** True once the member has allowed it; shows the sheet when they have not. */
export function ensureAiConsent(): Promise<boolean> {
  if (hasAiConsent()) return Promise.resolve(true)
  // Signed out: nothing to remember the answer against, and every AI function refuses anyway.
  if (!storageKey()) return Promise.resolve(false)
  asking ??= import('@/components/hockiaAi/askAiConsent')
    .then((m) => m.askAiConsent())
    .then((ok) => { if (ok) setAiConsent(true); return ok })
    .catch(() => false)
    .finally(() => { asking = null })
  return asking
}

/** The member said "Not now": nothing was sent. */
export class AiConsentDeclined extends Error {
  constructor() { super('ai_consent_declined'); this.name = 'AiConsentDeclined' }
}

/** `supabase.functions.invoke` for a function that reaches the AI provider. */
export async function aiInvoke(name: string, options?: Parameters<typeof supabase.functions.invoke>[1]): Promise<{ data: unknown; error: unknown }> {
  if (!(await ensureAiConsent())) return { data: null, error: new AiConsentDeclined() }
  return supabase.functions.invoke(name, options)
}
