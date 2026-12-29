import { Capacitor } from '@capacitor/core'

/**
 * The switch of Camps & brands (founder approved 2026-12-28): on, the fourth
 * place of the phone menu is Camps & brands and Notifications is the bell in
 * the top bar; off, today's menu with Activity.
 *
 * The answer is remembered on the phone and fixed for the visit: the menu, the
 * bell, Activity's arrow and the back gesture all read the same value, and a
 * change on the server applies from the next time the app opens. Server:
 * camps_page_enabled() (app_settings 'camps_page_enabled').
 *
 * With nothing remembered, the store apps start with it on: a first visit must
 * not show one menu and the second another. So an app with this code must not
 * reach members before the switch is on. The web starts with it off, because it
 * is published first.
 */
const KEY = 'hockia.campsPage'
const SINCE = 'hockia.campsPage.since'
const POINTED = 'hockia.bellPointer'
const DAY = 86_400_000

function remembered(): boolean {
  const first = Capacitor.isNativePlatform()
  try {
    const known = localStorage.getItem(KEY)
    if (known !== null) return known === '1'
    // The new menu starts now on this phone: the bell's pointer counts from here.
    if (first && !localStorage.getItem(SINCE)) localStorage.setItem(SINCE, String(Date.now()))
  } catch { /* storage blocked: same start every time */ }
  return first
}

let on = remembered()
let asked = false
let pointed = false

export const campsPageOn = (): boolean => on

/** Ask the server, for the next visit. A failure keeps what was known. */
export async function refreshCampsSwitch(): Promise<void> {
  if (asked) return
  asked = true
  try {
    const { supabase } = await import('@/lib/supabase')
    const { data, error } = await supabase.rpc('camps_page_enabled' as never)
    if (error) { asked = false; return }
    const next = (data as unknown) === true
    localStorage.setItem(KEY, next ? '1' : '0')
    if (next && !localStorage.getItem(SINCE)) localStorage.setItem(SINCE, String(Date.now()))
  } catch { asked = false }
}

/** The pointer under the bell: once per phone, only for members who knew the old menu. */
export function bellPointerDue(accountCreatedAt: string | null | undefined): boolean {
  try {
    const since = Number(localStorage.getItem(SINCE))
    const born = Date.parse(accountCreatedAt ?? '')
    const due = on && since > 0 && !localStorage.getItem(POINTED) && Number.isFinite(born) && born < since - DAY
    if (due) pointed = true
    return due
  } catch { return false }
}
/** The pointer has shown on this visit: other one-time tips wait for a later one. */
export const bellPointerThisVisit = (): boolean => pointed
export function bellPointerSeen(): void {
  try { localStorage.setItem(POINTED, '1') } catch { /* private mode: it may show again */ }
}

/** Test seam. */
export function setCampsPageForTest(value: boolean): void { on = value; asked = false; pointed = false }
