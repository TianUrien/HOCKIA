import { Link } from 'react-router-dom'
import { webButtonClassName } from '@/components/ui/buttonClasses'
import { currentLanguage } from '@/i18n'
import { useLandingT } from '@/i18n/ns/landing'
import { HOME_PATHS } from '@/lib/publicHome'
import LanguageLink from './LanguageLink'
import { useScrolled } from '@/hooks/useScrolled'
import type { NavTone } from '@/hooks/useNavTone'

/** 40 px pills with a 44 px touch area. */
const HIT = "relative before:absolute before:-inset-y-1 before:inset-x-0 before:content-['']"

const NAV_LINKS = [
  { to: '/opportunities', label: 'nav.opportunities' },
  { to: '/world', label: 'nav.clubs' },
  { to: '/community', label: 'nav.community' },
] as const

const NAV_LINK = 'flex h-11 items-center rounded-lg text-[15px] font-medium leading-5 underline-offset-4 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-current'

/**
 * The public site's top bar. Over the photo at the top, with its own shade so
 * the links read on any picture: it runs past the bar so it is still dark at
 * the foot of the words (4.5:1 over the pale stick tape of the home photo).
 * Past 8 px of scroll it becomes a floating capsule, dark or white to match
 * the section under it (`tone`). `plain`: the page opens white, with no photo
 * under the bar (the home page).
 */
export default function PublicNav({ onJoin, tone = 'dark', plain = false }: { onJoin?: () => void; tone?: NavTone; plain?: boolean }) {
  const t = useLandingT()
  const language = currentLanguage()
  const home = HOME_PATHS[language]
  const scrolled = useScrolled()
  const light = (scrolled || plain) && tone === 'light'
  return (
    // index.html sets viewport-fit=cover, so the bar clears the notch itself.
    <nav
      aria-label={t('nav.primary')}
      data-state={scrolled ? 'scrolled' : 'top'}
      className={`fixed inset-x-0 top-0 z-40 transition-[padding,background-color] duration-[240ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none ${
        scrolled ? 'px-3 pt-[calc(env(safe-area-inset-top)+10px)]' : `px-0 pt-[env(safe-area-inset-top)] ${plain ? '' : 'before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:-z-10 before:h-[210%] lg:before:h-[160%] before:bg-[linear-gradient(rgb(11_13_11/0.85),rgb(11_13_11/0.78)_22%,rgb(11_13_11/0.62)_40%,rgb(11_13_11/0.38)_57%,rgb(11_13_11/0.18)_73%,rgb(11_13_11/0.05)_88%,transparent)]'}`
      }`}
    >
      <div
        data-testid="nav-bar"
        className={`mx-auto flex w-full items-center rounded-full border ${light ? 'text-ink-1' : 'text-night-ink'} transition-[color,max-width,height,padding,background-color,border-color,box-shadow] duration-[240ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none ${
          scrolled
            ? `h-14 max-w-[1040px] pl-4 pr-2 backdrop-blur-[20px] lg:pl-6 ${light ? 'border-line bg-white/90 shadow-[0_8px_24px_rgba(15,15,20,0.10)]' : 'border-night-line bg-night-raised/90 shadow-[0_8px_24px_rgba(0,0,0,0.4)]'}`
            : 'h-16 max-w-[1440px] border-transparent bg-transparent pl-5 pr-4 shadow-none lg:h-[76px] lg:px-14'
        }`}
      >
        <Link
          to={home}
          aria-label={t('nav.home')}
          className="flex h-11 shrink-0 items-center gap-2.5 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-current"
        >
          <img src={`/brand/svg/hockia-logo-${light ? 'violet' : 'white'}.svg`} alt="" width={300} height={243} className="h-[26px] w-auto" />
          <img src={`/brand/wordmark/hockia-wordmark-${light ? 'black' : 'white'}.svg`} alt="" width={153} height={42} className="hidden h-4 w-auto min-[390px]:block" />
        </Link>

        <div className="ml-11 hidden items-center gap-8 lg:flex">
          {NAV_LINKS.map((l) => <Link key={l.to} to={l.to} className={NAV_LINK}>{t(l.label)}</Link>)}
          <a href={`${home}#clubs`} className={NAV_LINK}>{t('nav.forClubs')}</a>
        </div>

        <div className="ml-auto flex shrink-0 items-center lg:gap-2">
          <LanguageLink
            short
            language={language === 'es' ? 'en' : 'es'}
            className="flex h-11 min-w-11 items-center justify-center rounded-full px-2 text-[15px] font-medium underline-offset-4 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-current lg:px-3"
          />
          <Link
            to="/signin"
            className="flex h-11 items-center mr-1 rounded-full px-2 text-[15px] font-semibold lg:px-3 underline-offset-4 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-current"
          >
            {t('nav.logIn')}
          </Link>
          <Link to="/signup" onClick={onJoin} className={webButtonClassName({ variant: light ? 'primary' : 'onDarkPrimary', size: 'medium', className: HIT })}>
            {t('nav.join')}
          </Link>
        </div>
      </div>
    </nav>
  )
}
