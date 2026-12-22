import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Shield } from 'lucide-react'
import Lines from '@/components/public/Lines'
import { CONTAINER, H2, LEAD } from '@/components/public/look'
import { webButtonClassName } from '@/components/ui/buttonClasses'
import { useSeen } from '@/hooks/useSeen'
import { formatList } from '@/i18n/format'
import { countryLabel } from '@/i18n/countryNames'
import { useLandingT } from '@/i18n/ns/landing'
import { getImageUrl } from '@/lib/imageUrl'
import { teamLines, type LandingRoles, type OpenClub } from '@/lib/landingRoles'
import { countryCode } from '@/lib/seo/countryCodes'
import { countrySlug } from '@/lib/seo/opportunitiesCountry'

/**
 * The clubs looking right now, one country at a time: the format of Hockia's
 * most shared posts (country, crest, city, positions; December 2026), live.
 */

const ROUND = 'flex h-12 w-12 items-center justify-center rounded-full border border-line bg-white text-ink-1 transition-[opacity,background-color] duration-200 hover:bg-surface-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary disabled:opacity-35'

/** A round flag. Decorative: the country's name is always next to it. */
function RoundFlag({ country }: { country: string }) {
  const code = countryCode(country)
  return (
    <span className="h-7 w-7 shrink-0 overflow-hidden rounded-full bg-surface-muted shadow-[inset_0_0_0_1px_rgba(15,15,20,0.08)]">
      {code && <img src={`https://flagcdn.com/w80/${code.toLowerCase()}.png`} alt="" width={28} height={28} loading="lazy" decoding="async" className="h-full w-full object-cover" />}
    </span>
  )
}

/** A crest on white. Its own corners are rounded too, so one that arrives on a coloured square sits well. */
export function Crest({ url, className }: { url: string | null; className: string }) {
  return (
    <span className={`flex shrink-0 items-center justify-center overflow-hidden rounded-[27%] bg-white p-[1.8%] ${className}`}>
      {url
        ? <img src={getImageUrl(url, 'avatar-lg') ?? undefined} alt="" width={128} height={128} loading="lazy" decoding="async" className="h-[88%] w-[88%] rounded-[20%] object-contain" />
        : <Shield aria-hidden="true" className="h-1/2 w-1/2 text-ink-3" />}
    </span>
  )
}

function ClubCard({ club, index, onOpen }: { club: OpenClub; index: number; onOpen: () => void }) {
  const t = useLandingT()
  return (
    <li
      style={{ '--i': Math.min(index, 7) } as React.CSSProperties}
      className="landing-deal group/club flex w-[min(300px,80vw)] shrink-0 snap-start flex-col rounded-[28px] bg-white p-5 shadow-[0_1px_2px_rgba(15,15,20,0.05),0_18px_40px_-22px_rgba(15,15,20,0.22)] lg:w-[340px] lg:p-6"
    >
      {/* The crest takes the room a shorter list leaves, so every card is full. */}
      <div className="flex min-h-[164px] flex-1 items-center justify-center rounded-[20px] bg-surface-muted/70 lg:min-h-[184px]">
        <Crest url={club.crestUrl} className="h-28 w-28 shadow-[0_0_0_1px_rgba(15,15,20,0.05),0_16px_32px_-12px_rgba(15,15,20,0.28)] transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-safe:[@media(hover:hover)]:group-hover/club:scale-[1.07] lg:h-32 lg:w-32" />
      </div>
      <h3 className="mt-5 font-display text-[24px] font-bold leading-[1.1] tracking-[-0.03em] text-ink-1 [overflow-wrap:anywhere] lg:text-[27px]">
        {club.name ?? (club.city ? t('open.team', { city: club.city }) : t('open.teamUnnamed'))}
      </h3>
      <p className="mt-1.5 text-[16px] leading-6 text-ink-2">{club.name ? club.city : t('open.teamUnnamed')}</p>
      <div className="space-y-2.5 pt-4">
        {teamLines(club.roles).map(({ team, roles }) => (
          <div key={team} className="flex flex-wrap items-center gap-2">
            {team && <p className="mr-1 text-[15px] font-semibold leading-9 text-ink-1">{team}</p>}
            <ul className="contents">
              {roles.map((r) => (
                <li key={r.id}>
                  <Link
                    to={`/opportunities/${r.id}`}
                    onClick={onOpen}
                    data-testid="open-role"
                    aria-label={[r.label, team, club.name].filter(Boolean).join(', ')}
                    className="relative flex h-9 items-center rounded-full bg-hockia-soft px-3.5 text-[15px] font-semibold text-brand-text transition-colors before:absolute before:-inset-y-1 before:inset-x-0 before:content-[''] hover:bg-brand-primary hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary focus-visible:ring-offset-2"
                  >
                    {r.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {club.offers.length > 0 && (
          <p className="!mt-4 border-t border-line pt-3.5 text-[15px] leading-[22px] text-ink-2">
            {t('open.offers', { list: formatList(club.offers.slice(0, 3).map((o) => t(`offers.${o as 'housing'}`))) })}
          </p>
        )}
      </div>
    </li>
  )
}

/** `open` null = still loading: the same shapes, empty. */
export default function OpenNow({ open, onOpen, onAll }: { open: LandingRoles | null; onOpen: () => void; onAll: () => void }) {
  const t = useLandingT()
  const [chosen, setChosen] = useState<string | null>(null)
  const { ref, seen } = useSeen<HTMLElement>()
  const deck = useRef<HTMLUListElement>(null)
  const [edge, setEdge] = useState({ start: true, end: false })
  const countries = open?.countries ?? []
  const country = countries.find((c) => c.name === chosen) ?? countries[0]

  // The arrows know when there is nothing more on their side.
  useEffect(() => {
    const el = deck.current
    if (!el) return
    const read = () => setEdge({ start: el.scrollLeft < 8, end: el.scrollLeft + el.clientWidth > el.scrollWidth - 8 })
    read()
    el.addEventListener('scroll', read, { passive: true })
    window.addEventListener('resize', read)
    return () => {
      el.removeEventListener('scroll', read)
      window.removeEventListener('resize', read)
    }
  }, [country?.name, open])

  const choose = (name: string) => {
    setChosen(name)
    deck.current?.scrollTo({ left: 0 })
  }
  const move = (side: 1 | -1) => {
    const el = deck.current
    el?.scrollBy({ left: side * Math.max(320, el.clientWidth * 0.7), behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }

  const total = open?.total ?? 0
  const title = total < 2 ? t('open.title') : open?.complete && countries.length > 1 ? t('open.titleCountries', { total, countries: countries.length }) : t('open.titleTotal', { total })

  return (
    <section aria-labelledby="open-title" ref={ref} data-seen={seen} className="pb-20 pt-20 lg:pb-28 lg:pt-28">
      <div className={CONTAINER}>
        <div className="lg:flex lg:items-end lg:justify-between lg:gap-12">
          <h2 id="open-title" className={H2}><Lines>{title}</Lines></h2>
          <p className={`${LEAD} lg:mb-2 lg:mt-0 lg:max-w-[19em]`}>{t('open.lead')}</p>
        </div>
          <div role="group" aria-label={t('open.countries')} className="-mx-5 mt-7 flex min-h-[56px] gap-2 overflow-x-auto px-5 py-1 lg:mt-12 [scrollbar-width:none] lg:mx-0 lg:flex-wrap lg:px-0 [&::-webkit-scrollbar]:hidden">
            {countries.map((c) => {
              const on = c.name === country?.name
              return (
                <button
                  key={c.name}
                  type="button"
                  aria-pressed={on}
                  onClick={() => choose(c.name)}
                  className={`flex h-12 shrink-0 items-center gap-2.5 rounded-full pl-2.5 pr-4 text-[16px] font-semibold transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary ${on ? 'bg-hockia-soft text-brand-text' : 'bg-white text-ink-1 hover:bg-surface-muted'}`}
                >
                  <RoundFlag country={c.name} />
                  {countryLabel(c.name)}{' '}
                  <span className={`tabular-nums ${on ? '' : 'text-ink-3'}`}>{c.total}</span>
                </button>
              )
            })}
          </div>
      </div>

      {/* The row runs to the edges of the screen; its first card lines up with the words above. */}
      <ul
        ref={deck}
        key={country?.name}
        role="list"
        data-testid={open ? 'open-clubs' : 'roles-loading'}
        aria-hidden={open ? undefined : true}
        className="mt-6 flex snap-x scroll-pl-5 items-stretch gap-3 overflow-x-auto px-5 pb-10 pt-2 [scrollbar-width:none] lg:mt-8 lg:gap-5 lg:[--edge:max(56px,calc((100vw-1440px)/2+56px))] lg:[padding-inline:var(--edge)] lg:[scroll-padding-inline:var(--edge)] [&::-webkit-scrollbar]:hidden"
      >
        {country
          ? country.clubs.map((club, i) => <ClubCard key={`${club.name}${club.city}`} club={club} index={i} onOpen={onOpen} />)
          : Array.from({ length: 5 }, (_, i) => <li key={i} className="h-[430px] w-[min(300px,78vw)] shrink-0 rounded-[28px] bg-white/70 lg:w-[332px]" />)}
      </ul>

      <div className={`${CONTAINER} flex flex-wrap items-center gap-3`}>
        {country && country.total > 1 && countries.length > 1 && (
          <Link to={`/opportunities/in/${countrySlug(country.name)}`} onClick={onAll} className={webButtonClassName({ variant: 'secondary', size: 'large' })}>
            {t('open.allIn', { total: country.total, country: countryLabel(country.name) })}
          </Link>
        )}
        <Link to="/opportunities" onClick={onAll} className={webButtonClassName({ variant: country && countries.length > 1 && country.total > 1 ? 'link' : 'secondary', size: 'large' })}>{t('open.all')}</Link>
          <div className={`ml-auto hidden gap-2 ${edge.start && edge.end ? '' : 'lg:flex'}`}>
            <button type="button" aria-label={t('open.previous')} disabled={edge.start} onClick={() => move(-1)} className={ROUND}><ChevronLeft aria-hidden="true" className="h-5 w-5" /></button>
            <button type="button" aria-label={t('open.next')} disabled={edge.end} onClick={() => move(1)} className={ROUND}><ChevronRight aria-hidden="true" className="h-5 w-5" /></button>
          </div>
      </div>
    </section>
  )
}
