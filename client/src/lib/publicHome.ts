import type { UiLanguage } from '@/i18n/languages'

/**
 * The public home page has one address per language, so each can be linked,
 * prerendered and found on its own: English (main) at "/", Spanish at "/es"
 * (founder 2026-12-20).
 */
export const HOME_PATHS: Record<UiLanguage, string> = { en: '/', es: '/es' }

export function isPublicHome(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, '') || '/'
  return path === HOME_PATHS.en || path === HOME_PATHS.es
}

export function isSpanishHome(pathname: string): boolean {
  return pathname.replace(/\/+$/, '') === HOME_PATHS.es
}
