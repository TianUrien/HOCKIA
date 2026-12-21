/**
 * Fire-and-forget database event tracking.
 *
 * Calls the `track_event()` RPC which handles auth.uid(), role denormalization,
 * server-side geo/IP enrichment, and insertion into the `events` table.
 *
 * Every event is stamped with the analytics context (session id, durable
 * anonymous id, device, browser, source) so the funnel is measurable per
 * visitor/session. Context is authoritative — it overrides any same-named key a
 * caller passes. Never blocks UI, never throws — failures are silently ignored.
 *
 * Follows the cookie answer (founder 2026-12-21): nothing is sent after a
 * decline; before an answer events wait in memory and go out if it is a yes.
 * The exception is MEMBER_FEATURE_EVENTS, below.
 */

import { supabase } from '@/lib/supabase'
import { analyticsContext, isAutomated } from '@/lib/analyticsIdentity'
import { submitSignupAttribution } from '@/lib/attribution'
import { phCapture } from '@/lib/posthog'
import { measurement, onConsentChange } from '@/lib/cookieConsent'

/**
 * What another member is shown because a signed-in member did it: "who viewed
 * you", an opportunity's views, a brand's campaign and product results. These
 * are features, so they work without consent, but only for signed-in members
 * and without any id, device or source from the browser.
 * memberFeatureEvents.test.ts fails when a member-facing function reads another event.
 */
export const MEMBER_FEATURE_EVENTS = new Set([
  'profile_view', 'profile_preview', 'vacancy_view',
  'brand_offer_impression', 'brand_offer_open', 'brand_offer_store_tap', 'brand_offer_contact', 'brand_offer_dismiss', 'brand_offer_code_copy',
  'brand_product_impression', 'brand_product_click', 'product_view',
])

const MAX_WAITING = 50
let waiting: Array<() => void> = []
onConsentChange(() => {
  const held = waiting
  waiting = []
  if (measurement() === 'on') held.forEach((send) => send())
})

export function trackDbEvent(
  eventName: string,
  entityType?: string,
  entityId?: string,
  properties?: Record<string, unknown>,
): void {
  const allowed = measurement()
  if (allowed !== 'on' && MEMBER_FEATURE_EVENTS.has(eventName)) {
    void sendAsMember(eventName, entityType, entityId, properties ?? {})
    return
  }
  if (allowed === 'off') return
  let merged: Record<string, unknown> = properties ?? {}
  if (typeof window !== 'undefined') {
    try {
      merged = { ...(properties ?? {}), ...analyticsContext() }
    } catch {
      merged = properties ?? {}
    }
  }
  if (allowed === 'on') send(eventName, entityType, entityId, merged)
  else if (waiting.length < MAX_WAITING) waiting.push(() => send(eventName, entityType, entityId, merged))
}

async function sendAsMember(eventName: string, entityType: string | undefined, entityId: string | undefined, properties: Record<string, unknown>): Promise<void> {
  try {
    const { data } = await supabase.auth.getSession()
    if (data.session) store(eventName, entityType, entityId, isAutomated() ? { ...properties, is_automated: true } : properties)
  } catch {
    /* tracking is best effort */
  }
}

function send(eventName: string, entityType: string | undefined, entityId: string | undefined, merged: Record<string, unknown>): void {
  store(eventName, entityType, entityId, merged)
  // Mirror to PostHog (consent-gated inside; no-ops when unavailable) so the
  // funnel builder and experiments see the SAME taxonomy as the database.
  phCapture(eventName, entityType ? { ...merged, entity_type: entityType, entity_id: entityId } : merged)
}

function store(eventName: string, entityType: string | undefined, entityId: string | undefined, merged: Record<string, unknown>): void {
  // "Never throws" includes the call itself: building the request can fail
  // synchronously (no client yet), and tracking must not break the screen.
  try {
    void Promise.resolve(
      supabase
        .rpc('track_event', {
          p_event_name: eventName,
          p_entity_type: (entityType ?? null) as string | undefined,
          p_entity_id: (entityId ?? null) as string | undefined,
          p_properties: merged as unknown as undefined,
        })
    ).then(() => {}).catch(() => {})
  } catch {
    /* tracking is best effort */
  }
}

// ── Login-wall → registration intent bridge ─────────────────────────────────
// When a logged-out visitor hits a wall and chooses to sign in/up, we stash the
// triggering action; if a registration completes soon after, that conversion is
// attributed to the wall (registration_from_wall). This is the hypothesis test:
// does thwarted exploration intent convert?
const WALL_INTENT_KEY = 'hockia_wall_intent'
const WALL_INTENT_TTL_MS = 60 * 60 * 1000

export function markWallIntent(action: string): void {
  if (measurement() !== 'on') return
  try {
    sessionStorage.setItem(WALL_INTENT_KEY, JSON.stringify({ action, ts: Date.now() }))
  } catch {
    /* storage blocked — no-op */
  }
}

/** Reads and clears a recent wall intent. Returns null if none/stale. */
export function consumeWallIntent(): string | null {
  try {
    const raw = sessionStorage.getItem(WALL_INTENT_KEY)
    if (!raw) return null
    sessionStorage.removeItem(WALL_INTENT_KEY)
    const parsed = JSON.parse(raw) as { action?: string; ts?: number }
    if (!parsed.ts || Date.now() - parsed.ts > WALL_INTENT_TTL_MS) return null
    return parsed.action ?? null
  } catch {
    return null
  }
}

/** @deprecated Use submitSignupAttribution from lib/attribution. Kept so
 *  existing call sites keep compiling; delegates to the v2 engine. */
export function linkSignupAttribution(): void {
  submitSignupAttribution()
}
