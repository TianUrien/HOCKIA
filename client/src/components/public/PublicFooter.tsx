import { Link } from 'react-router-dom'
import { currentLanguage } from '@/i18n'
import { useLandingT } from '@/i18n/ns/landing'
import { UI_LANGUAGES } from '@/i18n/languages'
import LanguageLink from './LanguageLink'
import CookieChoiceButton from '@/components/CookieChoiceButton'
import HockiaSocials from '@/components/HockiaSocials'
import { publicPath } from '@/lib/publicHome'
import { useContactModal } from '@/lib/contact'

const ITEM = 'flex min-h-11 items-center rounded-lg text-left text-[15px] leading-5 text-ink-2 underline-offset-4 hover:text-ink-1 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring'

const GROUPS = [
  { title: 'footer.explore', links: [['/opportunities', 'nav.opportunities'], ['/world', 'nav.clubs'], ['/community', 'nav.community'], ['/marketplace', 'footer.brands']] },
  { title: null, links: [['/about', 'footer.about'], ['/faq', 'footer.faq'], ['/developers', 'footer.developers']] },
  { title: 'footer.legal', links: [['/privacy-policy', 'footer.privacy'], ['/terms', 'footer.terms']] },
] as const

export default function PublicFooter() {
  const t = useLandingT()
  const language = currentLanguage()
  const openContact = useContactModal((s) => s.open)
  return (
    <footer data-nav-tone="light" className="bg-surface-subtle">
      <div className="mx-auto w-full max-w-[1440px] px-5 pb-[calc(env(safe-area-inset-bottom)+32px)] lg:px-14">
      <div className="grid grid-cols-2 gap-x-6 gap-y-8 pt-12 lg:pt-16 lg:grid-cols-[2fr_1fr_1fr_1fr_1fr]">
        <div className="col-span-2 flex flex-col items-start lg:col-span-1">
          <img src="/brand/wordmark/hockia-wordmark-black.svg" alt="Hockia" width={153} height={42} className="h-[18px] w-auto" />
          <button type="button" onClick={openContact} className={`${ITEM} mt-3`}>team@inhockia.com</button>
          <HockiaSocials tone="ink" iconClassName="h-5 w-5" className="-ml-3" />
        </div>
        {GROUPS.map((g) => {
          const title = g.title ? t(g.title) : 'Hockia'
          return (
            <nav key={title} aria-label={title}>
              <h2 className="text-[15px] font-semibold leading-5 text-ink-1">{title}</h2>
              <ul className="mt-2">
                {g.links.map(([to, label]) => <li key={to}><Link to={publicPath(to, language)} className={ITEM}>{t(label)}</Link></li>)}
                {g.title === 'footer.legal' && <li><CookieChoiceButton className={ITEM}>{t('footer.cookies')}</CookieChoiceButton></li>}
              </ul>
            </nav>
          )
        })}
        <nav aria-label={t('footer.language')}>
          <h2 className="text-[15px] font-semibold leading-5 text-ink-1">{t('footer.language')}</h2>
          <ul className="mt-2">
            {UI_LANGUAGES.map((l) => <li key={l}><LanguageLink language={l} current={l === language} className={`${ITEM} aria-[current]:font-semibold aria-[current]:text-ink-1`} /></li>)}
          </ul>
        </nav>
      </div>
      </div>
    </footer>
  )
}
