import { Link, useLocation } from 'react-router-dom'
import { buttonClassName } from '@/components/ui/buttonClasses'
import { currentLanguage } from '@/i18n'
import { useCommonT } from '@/i18n/ns/common'
import { trackSignupCtaClick } from '@/lib/analytics'
import { useAuthStore } from '@/lib/auth'
import { IS_NATIVE } from '@/lib/isNative'
import { HOME_PATHS } from '@/lib/publicHome'
import { signInPath } from '@/lib/redirectIntent'

/**
 * Phones, on the website, signed out: the way back to the home page from the
 * explore screens, which hide the app header (founder 2026-12-21). It is part
 * of the page and leaves with it, so the screens' own scroll bars keep the top.
 * Members, the native apps and desktop never see it.
 */
export function VisitorBar() {
  const t = useCommonT()
  const { pathname, search } = useLocation()
  const user = useAuthStore((s) => s.user)
  const loading = useAuthStore((s) => s.loading)
  if (IS_NATIVE || loading || user) return null
  const here = pathname + search
  return (
    <nav aria-label={t('nav.visitorBar')} data-testid="visitor-bar" className="flex min-h-16 items-center px-4 pt-[env(safe-area-inset-top)] lg:hidden">
      <Link
        to={HOME_PATHS[currentLanguage()]}
        aria-label={t('nav.goHome')}
        className="flex h-11 shrink-0 items-center gap-2.5 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
      >
        <img src="/brand/svg/hockia-logo-violet.svg" alt="" width={300} height={243} className="h-[26px] w-auto" />
        <img src="/brand/wordmark/hockia-wordmark-black.svg" alt="" width={153} height={42} className="hidden h-4 w-auto min-[360px]:block" />
      </Link>
      <Link
        to={signInPath(here)}
        className="ml-auto mr-1 flex h-11 items-center rounded-full px-3 text-[15px] font-semibold text-ink-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
      >
        {t('nav.visitorLogIn')}
      </Link>
      <Link to={`/signup?next=${encodeURIComponent(here)}`} onClick={() => trackSignupCtaClick('visitor_bar')} className={buttonClassName({ size: 'small' })}>
        {t('nav.visitorJoin')}
      </Link>
    </nav>
  )
}
