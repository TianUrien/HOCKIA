import { useLocation } from 'react-router-dom'
import { rememberLanguage } from '@/i18n'
import type { UiLanguage } from '@/i18n/languages'
import { inLanguage } from '@/lib/publicHome'

/**
 * This public page in another language. A plain link, not a switch: each
 * language has its own prerendered address, which search engines can follow.
 * The choice is kept on the device, so the app opens in that language too.
 * The name is in its own language, so it can be found without reading the page.
 */
const NAMES: Record<UiLanguage, string> = { en: 'English', es: 'Español' }

export default function LanguageLink({ language, current, className, short = false }: { language: UiLanguage; current?: boolean; className?: string; short?: boolean }) {
  const { pathname } = useLocation()
  return (
    <a
      href={inLanguage(pathname, language)}
      hrefLang={language}
      lang={language}
      aria-current={current ? 'true' : undefined}
      onClick={() => rememberLanguage(language)}
      className={className}
    >
      {short && <span aria-hidden="true" className="lg:hidden">{language.toUpperCase()}</span>}
      <span className={short ? 'max-lg:sr-only' : undefined}>{NAMES[language]}</span>
    </a>
  )
}
