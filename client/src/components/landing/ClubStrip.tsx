import { Link } from 'react-router-dom'
import { useLandingT } from '@/i18n/ns/landing'
import type { Club } from '@/lib/landingRoles'
import Crest from './Crest'
import { EDGE } from './Row'

/**
 * The crests of the clubs on Hockia, on the first screen: whoever arrives sees
 * the community before reading a word (founder, 2026-12-22). With a mouse the
 * strip moves by itself, slowly, and stops under the pointer or the keyboard;
 * on a phone it is swiped; with reduced motion it stays still.
 */
export default function ClubStrip({ clubs, total, onOpen }: { clubs: Club[]; total: number; onOpen: () => void }) {
  const t = useLandingT()
  const list = (copy: boolean) => (
    <ul role="list" aria-hidden={copy || undefined} aria-label={copy ? undefined : t('clubs.title', { count: total })} className={`landing-strip-list flex shrink-0 gap-3 pr-3 lg:gap-4 lg:pr-4 ${copy ? 'landing-strip-copy' : ''}`}>
      {clubs.map((club) => (
        <li key={club.id}>
          <Link
            to={`/clubs/id/${club.id}`}
            onClick={onOpen}
            title={club.name}
            aria-label={club.name}
            tabIndex={copy ? -1 : undefined}
            className="block rounded-[26%] transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary motion-safe:[@media(hover:hover)]:hover:-translate-y-1"
          >
            <Crest url={club.crestUrl} className="h-[68px] w-[68px] lg:h-[84px] lg:w-[84px]" />
          </Link>
        </li>
      ))}
    </ul>
  )
  return (
    <section aria-labelledby="clubs-on">
      <div className={`flex items-baseline justify-between gap-4 ${EDGE}`}>
        <h2 id="clubs-on" className="font-display text-[21px] font-bold leading-7 tracking-[-0.025em] text-ink-1 lg:text-[26px] lg:leading-8">{t('clubs.title', { count: total })}</h2>
        <Link to="/community/clubs" onClick={onOpen} className="shrink-0 rounded-lg text-[15px] font-semibold leading-6 text-brand-text underline-offset-4 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary">{t('clubs.all')}</Link>
      </div>
      <div data-testid="club-strip" className={`landing-strip mt-3 flex overflow-x-auto py-1.5 [scrollbar-width:none] lg:mt-3 [&::-webkit-scrollbar]:hidden ${EDGE}`}>
        {list(false)}
        {list(true)}
      </div>
    </section>
  )
}
