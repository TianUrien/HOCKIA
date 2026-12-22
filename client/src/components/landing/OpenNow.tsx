import { useState } from 'react'
import { Link } from 'react-router-dom'
import Lines from '@/components/public/Lines'
import { CONTAINER, ROW_TITLE } from '@/components/public/look'
import { webButtonClassName } from '@/components/ui/buttonClasses'
import { useSeen } from '@/hooks/useSeen'
import { formatList } from '@/i18n/format'
import { countryLabel } from '@/i18n/countryNames'
import { useLandingT } from '@/i18n/ns/landing'
import { teamLines, type LandingRoles, type OpenClub } from '@/lib/landingRoles'
import { countryCode } from '@/lib/seo/countryCodes'
import { countrySlug } from '@/lib/seo/opportunitiesCountry'
import Crest from './Crest'
import Row, { EDGE } from './Row'

/**
 * The clubs looking right now, one country at a time: the format of Hockia's
 * most shared posts (country, crest, city, positions; December 2026), live.
 */

/** A round flag. Decorative: the country's name is always next to it. */
function RoundFlag({ country }: { country: string }) {
  const code = countryCode(country)
  return (
    <span className="h-7 w-7 shrink-0 overflow-hidden rounded-full bg-surface-muted shadow-[inset_0_0_0_1px_rgba(15,15,20,0.08)]">
      {code && <img src={`https://flagcdn.com/w80/${code.toLowerCase()}.png`} alt="" width={28} height={28} loading="lazy" decoding="async" className="h-full w-full object-cover" />}
    </span>
  )
}

function ClubCard({ club, index, onOpen }: { club: OpenClub; index: number; onOpen: () => void }) {
  const t = useLandingT()
  return (
    <li style={{ '--i': Math.min(index, 7) } as React.CSSProperties} className="landing-deal group/club w-[min(240px,64vw)] shrink-0 snap-start lg:w-[250px]">
      <div className="relative flex h-[172px] items-center justify-center rounded-[24px] bg-surface-muted lg:h-[184px]">
        <Crest url={club.crestUrl} className="h-24 w-24 shadow-[0_14px_28px_-12px_rgba(15,15,20,0.3)] transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-safe:[@media(hover:hover)]:group-hover/club:scale-[1.08] lg:h-[104px] lg:w-[104px]" />
      </div>
      <h3 className="mt-4 font-display text-[20px] font-bold leading-[1.15] tracking-[-0.025em] text-ink-1 [overflow-wrap:anywhere] lg:text-[21px]">
        {club.name ?? (club.city ? t('open.team', { city: club.city }) : t('open.teamUnnamed'))}
      </h3>
      <p className="mt-1 text-[15px] leading-[22px] text-ink-2">{club.name ? club.city : t('open.teamUnnamed')}</p>
      {teamLines(club.roles).map(({ team, roles }) => (
        <div key={team} className="mt-2.5 flex flex-wrap items-center gap-x-1.5 gap-y-2">
          {team && <p className="mr-0.5 text-[14px] font-semibold leading-8 text-ink-1">{team}</p>}
          <ul className="contents">
            {roles.map((r) => (
              <li key={r.id}>
                <Link
                  to={`/opportunities/${r.id}`}
                  onClick={onOpen}
                  data-testid="open-role"
                  aria-label={[r.label, team, club.name].filter(Boolean).join(', ')}
                  className="relative flex h-8 items-center rounded-full bg-hockia-soft px-3 text-[14px] font-semibold text-brand-text transition-colors before:absolute before:-inset-y-1.5 before:inset-x-0 before:content-[''] hover:bg-brand-primary hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary focus-visible:ring-offset-2"
                >
                  {r.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {club.offers.length > 0 && (
        <p className="mt-2.5 text-[14px] leading-5 text-ink-2">{t('open.offers', { list: formatList(club.offers.slice(0, 3).map((o) => t(`offers.${o as 'housing'}`))) })}</p>
      )}
    </li>
  )
}

/** `open` null = still loading: the same shapes, empty. */
export default function OpenNow({ open, onOpen, onAll }: { open: LandingRoles | null; onOpen: () => void; onAll: () => void }) {
  const t = useLandingT()
  const [chosen, setChosen] = useState<string | null>(null)
  const { ref, seen } = useSeen<HTMLElement>('0px 0px -8% 0px')
  const countries = open?.countries ?? []
  const country = countries.find((c) => c.name === chosen) ?? countries[0]
  const total = open?.total ?? 0
  const title = total < 2 ? t('open.title') : open?.complete && countries.length > 1 ? t('open.titleCountries', { total, countries: countries.length }) : t('open.titleTotal', { total })

  return (
    <section aria-labelledby="open-title" ref={ref} data-seen={seen}>
      <Row
        id={country?.name}
        testId={open ? 'open-clubs' : 'roles-loading'}
        hidden={!open}
        className="mt-6 gap-4 pb-2 lg:mt-7 lg:gap-6"
        head={<h2 id="open-title" className={ROW_TITLE}><Lines>{title}</Lines></h2>}
        between={
          <div role="group" aria-label={t('open.countries')} className={`mt-4 flex min-h-[52px] gap-2 overflow-x-auto py-1 [scrollbar-width:none] lg:mt-6 [&::-webkit-scrollbar]:hidden ${EDGE}`}>
            {countries.map((c) => {
              const on = c.name === country?.name
              return (
                <button
                  key={c.name}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setChosen(c.name)}
                  className={`flex h-11 shrink-0 items-center gap-2.5 rounded-full border pl-2 pr-4 text-[15px] font-semibold transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary ${on ? 'border-transparent bg-hockia-soft text-brand-text' : 'border-line bg-white text-ink-1 hover:bg-surface-muted'}`}
                >
                  <RoundFlag country={c.name} />
                  {countryLabel(c.name)}{' '}
                  <span className={`tabular-nums ${on ? '' : 'text-ink-3'}`}>{c.total}</span>
                </button>
              )
            })}
          </div>
        }
      >
        {country
          ? country.clubs.map((club, i) => <ClubCard key={`${club.name}${club.city}`} club={club} index={i} onOpen={onOpen} />)
          : Array.from({ length: 5 }, (_, i) => <li key={i} className="h-[330px] w-[min(240px,64vw)] shrink-0 rounded-[24px] bg-surface-muted lg:w-[250px]" />)}
      </Row>
      <div className={`${CONTAINER} mt-8 flex flex-wrap items-center gap-3`}>
        {country && country.total > 1 && countries.length > 1 && (
          <Link to={`/opportunities/in/${countrySlug(country.name)}`} onClick={onAll} className={webButtonClassName({ variant: 'secondary', size: 'large' })}>
            {t('open.allIn', { total: country.total, country: countryLabel(country.name) })}
          </Link>
        )}
        <Link to="/opportunities" onClick={onAll} className={webButtonClassName({ variant: country && countries.length > 1 && country.total > 1 ? 'link' : 'secondary', size: 'large' })}>{t('open.all')}</Link>
      </div>
    </section>
  )
}
