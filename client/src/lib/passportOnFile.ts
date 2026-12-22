import { supabase } from '@/lib/supabase'
import { logger } from '@/lib/logger'
import type { Country } from '@/hooks/useCountries'

type Passports = { nationality_country_id?: number | null; nationality2_country_id?: number | null }

/** No passport on file at all (fault 57: 40 of 583 players on 2026-12-22). */
export function hasNoNationality(profile: Passports | null | undefined): boolean {
  return !!profile && profile.nationality_country_id == null && profile.nationality2_country_id == null
}

/** Which passport a new pick fills: the first while there is none, then the second. Null when both are set. */
export function nextPassportSlot(profile: Passports | null | undefined): 'first' | 'second' | null {
  if (!profile) return null
  if (profile.nationality_country_id == null) return 'first'
  return profile.nationality2_country_id == null ? 'second' : null
}

/**
 * Saves one passport the member picked. The first one also writes the legacy
 * `nationality` text (the demonym), as set-up does. Never called with a guess.
 */
export async function saveNationality(profileId: string, country: Pick<Country, 'id' | 'nationality_name'>, slot: 'first' | 'second'): Promise<boolean> {
  const patch = slot === 'first'
    ? { nationality_country_id: country.id, nationality: country.nationality_name ?? '' }
    : { nationality2_country_id: country.id }
  const { error } = await supabase.from('profiles').update(patch).eq('id', profileId)
  if (error) logger.error('[passportOnFile] save failed', error)
  return !error
}

const ASK_SNOOZE_DAYS = 14
const askSnoozeKey = (id: string) => `hockia-nationality-ask-snooze-${id}`

/** Home asks a player with no passport on file, unless they said "Not now" in the last 14 days. */
export function nationalityAskDue(profile: ({ id: string; role?: string | null } & Passports) | null | undefined): boolean {
  if (!profile || profile.role !== 'player' || !hasNoNationality(profile)) return false
  try {
    return !(Number(localStorage.getItem(askSnoozeKey(profile.id)) ?? 0) > Date.now())
  } catch {
    return true
  }
}

/** "Not now" on the Home card: quiet for 14 days. */
export function snoozeNationalityAsk(profileId: string): void {
  try { localStorage.setItem(askSnoozeKey(profileId), String(Date.now() + ASK_SNOOZE_DAYS * 86_400_000)) } catch { /* private mode: hidden for this visit only */ }
}
