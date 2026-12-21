import type { UiLanguage } from '@/i18n/languages'

/**
 * The public site has one address per language, so each page can be linked and
 * found on its own: English (main) at "/…", Spanish at "/es/…" (founder
 * 2026-12-20). Only the pages listed here have a Spanish address.
 */
export const HOME_PATHS: Record<UiLanguage, string> = { en: '/', es: '/es' }

const clean = (pathname: string) => pathname.replace(/\/+$/, '') || '/'

/** Public pages written in both languages, by their English address. */
const TRANSLATED = ['/', '/about', '/faq', '/developers']

export function isPublicHome(pathname: string): boolean {
  const path = clean(pathname)
  return path === HOME_PATHS.en || path === HOME_PATHS.es
}

export function isSpanishHome(pathname: string): boolean {
  return clean(pathname) === HOME_PATHS.es
}

/** Any page of the Spanish site: its address decides the language. */
export function isSpanishSite(pathname: string): boolean {
  return /^\/es(\/|$)/.test(pathname)
}

/** A page that arrives already painted (scripts/prerender-landing.mjs), in either language. */
export function isPaintedPage(pathname: string): boolean {
  return TRANSLATED.includes(publicPath(pathname, 'en'))
}

/** The address of a public page in a language. Pages without a Spanish one keep theirs. */
export function publicPath(path: string, language: UiLanguage): string {
  const english = clean(path).replace(/^\/es(?=\/|$)/, '') || '/'
  if (!TRANSLATED.includes(english)) return english
  if (language === 'en') return english
  return english === '/' ? HOME_PATHS.es : `${HOME_PATHS.es}${english}`
}

/** This page in another language, or that language's home page when it has no translation. */
export function inLanguage(pathname: string, language: UiLanguage): string {
  const english = publicPath(pathname, 'en')
  return publicPath(TRANSLATED.includes(english) ? english : '/', language)
}
