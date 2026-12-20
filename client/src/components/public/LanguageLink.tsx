import { rememberLanguage } from '@/i18n'
import type { UiLanguage } from '@/i18n/languages'
import { HOME_PATHS } from '@/lib/publicHome'

/**
 * The public home page in another language. A plain link, not a switch: each
 * language has its own prerendered address, which search engines can follow.
 * The choice is kept on the device, so the app opens in that language too.
 * The name is in its own language, so it can be found without reading the page.
 */
const NAMES: Record<UiLanguage, string> = { en: 'English', es: 'Español' }

export default function LanguageLink({ language, current, className, short = false }: { language: UiLanguage; current?: boolean; className?: string; short?: boolean }) {
  return (
    <a
      href={HOME_PATHS[language]}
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
