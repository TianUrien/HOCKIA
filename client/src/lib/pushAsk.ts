import { useEffect, useReducer } from 'react'
import { Capacitor } from '@capacitor/core'

/**
 * The notification ask (design audit 2026-10-21, Batch A1; founder ruling
 * 2026-12-10: ask on entry and retry, too few phones had push on).
 *
 * The "Stay in the loop" sheet opens on a moment: a successful Apply, posting
 * a role, sending a first message, or, in the native apps, a few seconds
 * after a signed-in member opens the app ('entry'). It is a modal sheet,
 * never a floating card over a screen (that used to cover the sticky Apply /
 * Add friend / Shortlist bars).
 *
 * A member who says Not now (or closes it) is asked again after
 * PUSH_ASK_RETRY_DAYS, at most PUSH_ASK_MAX times on this device. Members who
 * saw the old once-only ask count as asked once, long ago.
 *
 * Moments are in-memory; the ask record is per member in localStorage
 * ('1' = the old once-only flag, otherwise {"n": asks, "at": ms}). There is
 * no server preference for this today.
 */
export type PushAskMoment = 'apply' | 'role_posted' | 'first_message' | 'entry'

export const PUSH_ASK_MAX = 3
export const PUSH_ASK_RETRY_DAYS = 14
/** How long after the app opens the entry ask waits, so it never beats the first paint. */
export const PUSH_ASK_ENTRY_DELAY_MS = 2500

const DONE_KEY_PREFIX = 'hockia-push-ask-done:'
/**
 * Until 1.31 the Android app could not open the system's dialog (fault 86), so
 * those asks led nowhere. Android counts from zero once, under a new name.
 */
const ANDROID_DONE_KEY_PREFIX = 'hockia-push-ask-done-2:'

let pending: PushAskMoment | null = null
const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((l) => l())
}

/** A moment of intent happened: the ask may show (if it hasn't for this member). */
export function requestPushAsk(moment: PushAskMoment): void {
  pending = moment
  emit()
}

/** The ask was handled (shown or skipped): forget the pending moment. */
export function clearPushAsk(): void {
  if (pending === null) return
  pending = null
  emit()
}

function doneKey(userId: string) {
  return `${Capacitor.getPlatform() === 'android' ? ANDROID_DONE_KEY_PREFIX : DONE_KEY_PREFIX}${userId}`
}

interface AskRecord { n: number; at: number }

function readRecord(userId: string): AskRecord {
  const raw = localStorage.getItem(doneKey(userId))
  if (!raw) return { n: 0, at: 0 }
  if (raw === '1') return { n: 1, at: 0 }
  try {
    const v = JSON.parse(raw) as Partial<AskRecord>
    return { n: Number(v.n) || 0, at: Number(v.at) || 0 }
  } catch {
    return { n: 1, at: 0 }
  }
}

/**
 * True while this member must not be asked: asked PUSH_ASK_MAX times, or
 * asked less than PUSH_ASK_RETRY_DAYS ago.
 */
export function pushAskDone(userId: string | null | undefined, now: number = Date.now()): boolean {
  if (!userId) return false
  try {
    const { n, at } = readRecord(userId)
    if (n >= PUSH_ASK_MAX) return true
    return n > 0 && now - at < PUSH_ASK_RETRY_DAYS * 86_400_000
  } catch {
    // Storage blocked: never nag. Treat as done.
    return true
  }
}

/** Records one ask for this member (call once per time the ask is shown). */
export function markPushAskDone(userId: string | null | undefined, now: number = Date.now()): void {
  if (!userId) return
  try {
    const { n } = readRecord(userId)
    localStorage.setItem(doneKey(userId), JSON.stringify({ n: n + 1, at: now }))
  } catch {
    /* storage blocked: pushAskDone already reads as done */
  }
}

export interface PushAskGate {
  moment: PushAskMoment | null
  done: boolean
  supported: boolean
  subscribed: boolean
  permission: string
  signedIn: boolean
  onboarded: boolean
  onHiddenRoute: boolean
  /** Another overlay (Terms, cookies, install, an in-page ask) is up. */
  otherOverlay: boolean
}

/** Whether the ask sheet should open now. Pure, for tests. */
export function shouldShowPushAsk(g: PushAskGate): boolean {
  return (
    g.moment !== null &&
    !g.done &&
    g.supported &&
    !g.subscribed &&
    g.permission !== 'denied' &&
    g.permission !== 'granted' &&
    g.signedIn &&
    g.onboarded &&
    !g.onHiddenRoute &&
    !g.otherOverlay
  )
}

/** Reactive read of the pending moment. */
export function usePendingPushAsk(): PushAskMoment | null {
  const [, rerender] = useReducer((x: number) => x + 1, 0)
  useEffect(() => {
    listeners.add(rerender)
    return () => {
      listeners.delete(rerender)
    }
  }, [])
  return pending
}

/** Test helper: reset module state. */
export function __resetPushAskForTests(): void {
  pending = null
  emit()
}
