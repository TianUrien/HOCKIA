import { useEffect, type ReactNode } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Capacitor } from '@capacitor/core'
import { ArrowLeft } from 'lucide-react'
import { currentLanguage } from '@/i18n'
import { useSiteT } from '@/i18n/ns/site'
import { useNavTone } from '@/hooks/useNavTone'
import { trackSignupCtaClick } from '@/lib/analytics'
import { useAuthStore } from '@/lib/auth'
import { setStatusBarForBackground } from '@/lib/nativeUi'
import { hasPersistedSession } from '@/lib/persistedSession'
import { publicPath } from '@/lib/publicHome'
import { trackDbEvent } from '@/lib/trackDbEvent'
import JoinCard from './JoinCard'
import PublicFooter from './PublicFooter'
import PublicNav from './PublicNav'
import { CONTAINER, SHEET } from './look'

/**
 * About, Questions and Developers: a dark opening, then white cards, like the
 * home page. A member, and anyone inside the app, gets a Back button in place
 * of the website's top bar, its invitation to join and its footer.
 */
export default function PublicPage({ name, hero, children }: { name: 'about' | 'faq' | 'developers'; hero: ReactNode; children: ReactNode }) {
  const t = useSiteT()
  const navigate = useNavigate()
  const { pathname, search, hash } = useLocation()
  const user = useAuthStore((s) => s.user)
  const inApp = Capacitor.isNativePlatform() || !!user
  const tone = useNavTone()
  useEffect(() => {
    void setStatusBarForBackground(tone === 'dark' ? 'dark-bg' : 'light-bg')
    const root = document.documentElement
    root.classList.toggle('bg-night', tone === 'dark')
    return () => {
      root.classList.remove('bg-night')
      void setStatusBarForBackground('light-bg')
    }
  }, [tone])

  // One address per language, as on the home page. A member keeps the address they opened.
  const own = publicPath(pathname, currentLanguage())
  if (own !== pathname.replace(/\/+$/, '') && !inApp && !hasPersistedSession()) return <Navigate to={own + search + hash} replace />

  const join = () => {
    trackDbEvent('cta_click', undefined, undefined, { cta: 'create_profile', location: name })
    trackSignupCtaClick(`public_${name}`)
  }

  return (
    <div className="min-h-screen bg-night text-night-ink">
      {inApp ? (
        <div className={`${CONTAINER} pt-[calc(env(safe-area-inset-top)+8px)]`}>
          <button type="button" onClick={() => navigate(-1)} className="-ml-2 flex h-11 items-center gap-2 rounded-full px-2 text-[15px] font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-white">
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />{t('back')}
          </button>
        </div>
      ) : <PublicNav tone={tone} onJoin={join} />}
      <div className="overflow-x-clip">
        <div className={`${CONTAINER} ${inApp ? 'pt-8 lg:pt-12' : 'pt-[calc(env(safe-area-inset-top)+112px)] lg:pt-44'} pb-12 lg:pb-24`}>{hero}</div>
        <div data-nav-tone="light" className={SHEET}>
          <div className="mx-auto max-w-[1440px] space-y-3 lg:space-y-6">
            {children}
            {!inApp && <JoinCard source={`${name}_closing`} onJoin={join} />}
          </div>
        </div>
      </div>
      {!inApp && <PublicFooter />}
    </div>
  )
}
