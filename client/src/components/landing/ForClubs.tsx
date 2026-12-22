import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Lines from '@/components/public/Lines'
import { CARD, H2, LEAD, PRIMARY } from '@/components/public/look'
import { webButtonClassName } from '@/components/ui/buttonClasses'
import { useSeen } from '@/hooks/useSeen'
import { formatNumber } from '@/i18n/format'
import { useLandingT } from '@/i18n/ns/landing'
import { bakedPlayers, fetchPlayersOpen, handOver, isPrerendering } from '@/lib/landingRoles'
import { logger } from '@/lib/logger'
import Phone, { Screen } from './Phone'

/**
 * The clubs' own door: how many players are open to play today, and where a
 * club reads who applied. One number and one screen (founder, 2026-12-22: no
 * drawing of the players on a pitch, no numbers by position).
 */
export default function ForClubs({ screens, onJoin, onSee }: { screens: string; onJoin: () => void; onSee: () => void }) {
  const t = useLandingT()
  const [total, setTotal] = useState(() => bakedPlayers() ?? 0)
  // Read a little before it is on screen, and never by a visitor who leaves earlier.
  const { ref, seen: near } = useSeen<HTMLElement>('0px 0px 60% 0px')

  useEffect(() => {
    if (!near && !isPrerendering()) return
    let cancelled = false
    fetchPlayersOpen().then(
      (live) => { handOver({ players: live }); if (!cancelled) setTotal(live) },
      (err) => logger.debug('[Landing] available players unavailable', err),
    )
    return () => { cancelled = true }
  }, [near])

  return (
    <section id="clubs" ref={ref} aria-labelledby="clubs-title" className={`${CARD} grid scroll-mt-20 lg:grid-cols-[1.12fr_1fr]`}>
      <div className="flex flex-col items-start justify-center px-5 pb-10 pt-12 sm:px-8 lg:p-12 xl:p-16">
        <h2 id="clubs-title" className={H2}><Lines>{total > 1 ? t('clubs.title', { total: formatNumber(total) }) : t('clubs.titleNone')}</Lines></h2>
        <p className={LEAD}>{t('clubs.lead')}</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link to="/signup" onClick={onJoin} className={PRIMARY}>{t('clubs.cta')}</Link>
          <Link to="/community/players" onClick={onSee} className={webButtonClassName({ variant: 'secondary', size: 'large' })}>{t('clubs.see')}</Link>
        </div>
      </div>
      <div className="relative h-[480px] overflow-hidden bg-surface-muted lg:h-auto lg:min-h-[720px]">
        <Phone className="landing-drift absolute inset-x-0 top-12 mx-auto !w-[min(280px,82%)] lg:top-20 lg:!w-[350px]"><Screen src={`${screens}/club-home.webp`} alt={t('clubs.screen')} /></Phone>
      </div>
    </section>
  )
}
