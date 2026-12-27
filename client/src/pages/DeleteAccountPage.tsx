import { useEffect, useState } from 'react'
import { Trans } from 'react-i18next'
import { Link } from 'react-router-dom'
import { buttonClassName } from '@/components/ui/buttonClasses'
import { currentLanguage } from '@/i18n'
import { useCommonT } from '@/i18n/ns/common'
import { useSiteT } from '@/i18n/ns/site'
import { chooseLanguage } from '@/i18n/saveLanguage'
import type { UiLanguage } from '@/i18n/languages'
import { useAuthStore } from '@/lib/auth'
import { getConsentStatus, onConsentChange } from '@/lib/cookieConsent'
import { signInPath } from '@/lib/redirectIntent'

const SUPPORT_EMAIL = 'team@inhockia.com'
const CARD = 'rounded-card border border-line bg-white p-5 sm:p-6'
const H2 = 'font-display text-[20px] font-bold leading-[1.25] tracking-[-0.02em] text-ink-1'
const BODY = 'text-[16px] leading-[24px] text-ink-2'
const LINK = 'font-semibold text-brand-text underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring rounded-sm'

/**
 * /delete-account: how to delete a Hockia account, readable without signing
 * in (Google Play asks for such an address; founder approved 2026-12-24).
 * Never behind the sign-in gate. The one Primary goes to Settings; a
 * signed-out visitor goes to sign in first and comes back to Settings, not Home. The tab title
 * comes from lib/seo/routeMeta, like every public page.
 *
 * The lists must stay true to what delete-account really does and to the
 * Privacy Policy, sections 7 and 8: change them together.
 */
export default function DeleteAccountPage() {
  const t = useSiteT()
  const tc = useCommonT()
  const [language, setLanguage] = useState<UiLanguage>(currentLanguage())
  const other: UiLanguage = language === 'en' ? 'es' : 'en'
  const signedIn = useAuthStore((s) => !!s.user)
  // Until the cookie question is answered its card sits over the bottom of
  // the screen: leave room so the last lines can be scrolled clear of it.
  const [cookieAsked, setCookieAsked] = useState(() => getConsentStatus() === null)
  useEffect(() => onConsentChange(() => setCookieAsked(getConsentStatus() === null)), [])

  const mailto = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(t('deleteAccount.email.subject'))}`
  const lists = [
    { key: 'deleted', title: t('deleteAccount.deleted.title'), items: [t('deleteAccount.deleted.item1'), t('deleteAccount.deleted.item2'), t('deleteAccount.deleted.item3'), t('deleteAccount.deleted.item4')] },
    { key: 'kept', title: t('deleteAccount.kept.title'), items: [t('deleteAccount.kept.item1'), t('deleteAccount.kept.item2'), t('deleteAccount.kept.item3'), t('deleteAccount.kept.item4'), t('deleteAccount.kept.item5'), t('deleteAccount.kept.item6'), t('deleteAccount.kept.item7')] },
  ]

  return (
    <div className="min-h-screen bg-white text-ink-1" data-testid="delete-account-page">
      <header className="border-b border-line pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex h-16 max-w-[640px] items-center justify-between px-5">
          <Link to="/" aria-label="Hockia" className="flex h-11 items-center focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring rounded-sm">
            <img src="/brand/lockup/hockia-lockup-horizontal-ink.svg" alt="" className="h-6 w-auto" />
          </Link>
          <button
            type="button"
            lang={other}
            data-testid="delete-account-language"
            onClick={() => { setLanguage(other); void chooseLanguage(other) }}
            className="-mr-2 flex min-h-[44px] items-center rounded-full px-2 text-[15px] font-semibold text-ink-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          >
            {tc(other === 'es' ? 'language.spanish' : 'language.english')}
          </button>
        </div>
      </header>

      <main className={`mx-auto max-w-[640px] px-5 pt-8 ${cookieAsked ? 'pb-[420px] lg:pb-16' : 'pb-16'}`}>
        <h1 className="font-display text-[28px] font-bold leading-[1.15] tracking-[-0.03em] [text-wrap:balance]">{t('deleteAccount.title')}</h1>
        <p className={`mt-3 ${BODY}`}>{t('deleteAccount.intro')}</p>

        <section aria-labelledby="delete-in-app" className={`mt-6 ${CARD}`}>
          <h2 id="delete-in-app" className={H2}>{t('deleteAccount.inApp.title')}</h2>
          <ol className="mt-3 space-y-3">
            {(['step1', 'step2', 'step3'] as const).map((step, i) => (
              <li key={step} className="flex gap-3">
                <span aria-hidden="true" className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-hockia-soft text-[13px] font-bold text-brand-text">{i + 1}</span>
                <span className="text-[16px] leading-[24px] text-ink-1">
                  <Trans t={t} i18nKey={`deleteAccount.inApp.${step}`} components={{ strong: <strong /> }} />
                </span>
              </li>
            ))}
          </ol>
          <Link to={signedIn ? '/settings' : signInPath('/settings')} data-testid="delete-account-settings" className={buttonClassName({ variant: 'primary', size: 'large', block: true, className: 'mt-5' })}>
            {t('deleteAccount.inApp.button')}
          </Link>
        </section>

        <section aria-labelledby="delete-by-email" className={`mt-4 ${CARD}`}>
          <h2 id="delete-by-email" className={H2}>{t('deleteAccount.email.title')}</h2>
          <p className={`mt-3 ${BODY}`}>
            <Trans t={t} i18nKey="deleteAccount.email.text" components={{ mail: <a href={mailto} className={LINK} /> }} />
          </p>
          <p className={`mt-3 ${BODY}`}>{t('deleteAccount.email.confirm')}</p>
          <a href={mailto} data-testid="delete-account-email" className={buttonClassName({ variant: 'secondary', size: 'large', block: true, className: 'mt-5' })}>
            {t('deleteAccount.email.button')}
          </a>
        </section>

        {lists.map(({ key, title, items }) => (
          <section key={key} aria-labelledby={`delete-${key}`} className="mt-8">
            <h2 id={`delete-${key}`} className={H2}>{title}</h2>
            <ul className={`mt-3 list-disc space-y-2 pl-6 ${BODY}`}>
              {items.map((item) => <li key={item}>{item}</li>)}
            </ul>
          </section>
        ))}

        <section aria-labelledby="delete-some" className="mt-8">
          <h2 id="delete-some" className={H2}>{t('deleteAccount.some.title')}</h2>
          <p className={`mt-3 ${BODY}`}>{t('deleteAccount.some.text')}</p>
        </section>

        <div className="mt-8 border-t border-line pt-2">
          <Link to="/privacy-policy" className={`flex min-h-[44px] items-center ${LINK}`}>{t('deleteAccount.policy')}</Link>
        </div>
      </main>
    </div>
  )
}
