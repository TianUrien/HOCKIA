/**
 * Interface languages (docs/engineering/spanish-localization-plan.md).
 *
 * English is the source language and the fallback. A member's own choice
 * always wins; without one, the app follows the device language
 * (AUTO_DETECT_DEVICE_LANGUAGE, on since 2026-11-17: founder decision
 * 2026-11-15, device language + a switch, device-following turned on once
 * the app was translated).
 */
export const UI_LANGUAGES = ['en', 'es'] as const
export type UiLanguage = (typeof UI_LANGUAGES)[number]

export const DEFAULT_LANGUAGE: UiLanguage = 'en'
export const AUTO_DETECT_DEVICE_LANGUAGE = true

/** Where a choice made before signing in is kept (copied to the profile later). */
export const LANGUAGE_STORAGE_KEY = 'hockia.uiLanguage'

export function isUiLanguage(value: unknown): value is UiLanguage {
  return typeof value === 'string' && (UI_LANGUAGES as readonly string[]).includes(value)
}

/** "es-AR" / "es_419" / "ES" → "es"; anything unsupported → null. */
export function matchUiLanguage(tag: string | null | undefined): UiLanguage | null {
  if (!tag) return null
  const base = tag.trim().toLowerCase().split(/[-_]/)[0]
  return isUiLanguage(base) ? base : null
}

export interface ResolveLanguageInput {
  /** profiles.ui_language: the member's saved choice (null = follow the device). */
  profileChoice?: string | null
  /** The choice made on this device (the switch, signed in or not). */
  storedChoice?: string | null
  /** navigator.languages, most preferred first. */
  deviceLanguages?: readonly string[]
  autoDetect?: boolean
}

/**
 * First match wins: the choice made on this device, the profile's saved
 * choice, device language (most preferred first, unless auto-detect is off),
 * English. This device's choice comes first: the profile can arrive late or
 * from a cache older than the switch (Android, 2026-12-18: English picked in
 * Settings, Spanish again after a relaunch), and a member who picked a
 * language here must never see the app change it back.
 */
export function resolveLanguage(input: ResolveLanguageInput): UiLanguage {
  const explicit = matchUiLanguage(input.storedChoice) ?? matchUiLanguage(input.profileChoice)
  if (explicit) return explicit
  if (input.autoDetect ?? AUTO_DETECT_DEVICE_LANGUAGE) {
    for (const tag of input.deviceLanguages ?? []) {
      const match = matchUiLanguage(tag)
      if (match) return match
    }
  }
  return DEFAULT_LANGUAGE
}
