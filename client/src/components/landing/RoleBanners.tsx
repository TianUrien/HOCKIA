import { Link } from 'react-router-dom'
import { ROW_TITLE } from '@/components/public/look'
import { webButtonClassName } from '@/components/ui/buttonClasses'
import { formatNumber } from '@/i18n/format'
import { useLandingT } from '@/i18n/ns/landing'
import type { Club } from '@/lib/landingRoles'
import Crest from './Crest'
import Phone, { Screen } from './Phone'
import Row, { EDGE } from './Row'
import { roleAnchor, ROLES, type Role } from './roles'

/**
 * One banner per role, in a row: who it is for, what they get, one button and
 * the screen of the app that shows it. The role tiles above lead here.
 */

const LOOK: Record<Role, { file: string; card: string; soft: string; dark?: boolean; photo?: string }> = {
  player: { file: 'profile', card: 'bg-night text-night-ink', soft: 'text-white/85', dark: true, photo: '/landing/pitch.webp' },
  club: { file: 'club-home', card: 'bg-brand-soft text-ink-1', soft: 'text-ink-2' },
  coach: { file: 'coach', card: 'bg-night text-night-ink', soft: 'text-night-ink/80', dark: true },
  umpire: { file: 'umpire', card: 'bg-surface-muted text-ink-1', soft: 'text-ink-2' },
  brand: { file: 'brand', card: 'bg-brand-soft text-ink-1', soft: 'text-ink-2' },
}

export default function RoleBanners({ screens, players, brands, onJoin }: { screens: string; players: number; brands: Club[]; onJoin: (role: Role) => void }) {
  const t = useLandingT()
  return (
    <section aria-labelledby="roles-title">
      <Row className="mt-6 gap-4 pb-2 lg:mt-9 lg:gap-6" testId="role-banners" head={<h2 id="roles-title" className={ROW_TITLE}>{t('roles.title')}</h2>}>
        {ROLES.map((role) => {
          const look = LOOK[role]
          const title = role === 'club' && players > 1 ? t('roles.club.titleTotal', { total: formatNumber(players) }) : t(`roles.${role}.title`)
          return (
            <li
              key={role}
              id={roleAnchor(role)}
              className={`relative isolate flex h-[560px] w-[min(340px,86vw)] shrink-0 snap-start scroll-mt-24 flex-col overflow-hidden rounded-[28px] lg:h-[460px] lg:w-[680px] lg:rounded-[36px] ${look.card}`}
            >
              {look.photo && (
                <>
                  <img src={look.photo} alt="" width={1200} height={1500} loading="lazy" decoding="async" className="absolute inset-0 -z-20 h-full w-full object-cover object-[50%_72%]" />
                  <span aria-hidden="true" className="absolute inset-0 -z-10 bg-[linear-gradient(rgb(11_13_11/0.72),rgb(11_13_11/0.35)_55%,transparent)] lg:bg-[linear-gradient(90deg,rgb(11_13_11/0.78),rgb(11_13_11/0.55)_45%,transparent_75%)]" />
                </>
              )}
              <div className="flex shrink-0 flex-col items-start p-6 lg:h-full lg:w-[57%] lg:p-10">
                <p className={`text-[16px] font-semibold leading-6 ${look.soft}`}>{t(`roles.${role}.name`)}</p>
                <h3 className="mt-1.5 font-display text-[30px] font-bold leading-[1.06] tracking-[-0.035em] [text-wrap:balance] lg:mt-2 lg:text-[42px] lg:leading-[1.03]">{title}</h3>
                <p className={`mt-3 [text-wrap:pretty] text-[16px] leading-6 lg:mt-4 lg:text-[18px] lg:leading-7 ${look.soft}`}>{t(`roles.${role}.text`)}</p>
                {role === 'brand' && brands.length > 3 && (
                  <span className="mt-4 hidden gap-2 lg:flex">{brands.slice(0, 5).map((b) => <Crest key={b.id} url={b.crestUrl} className="h-12 w-12" />)}</span>
                )}
                <Link to="/signup" onClick={() => onJoin(role)} className={webButtonClassName({ variant: look.dark ? 'onDarkPrimary' : 'primary', size: 'large', className: 'mt-5 lg:mt-auto' })}>{t(`roles.${role}.cta`)}</Link>
              </div>
              <Phone className="mx-auto mt-1 !w-[232px] shrink-0 lg:absolute lg:right-10 lg:top-12 lg:mx-0 lg:mt-0 lg:!w-[242px]">
                <Screen src={`${screens}/${look.file}.webp`} alt={t(`roles.${role}.screen`)} />
              </Phone>
            </li>
          )
        })}
      </Row>
      <p className={`mt-5 text-[14px] leading-5 text-ink-3 ${EDGE}`}>{t('roles.sample')}</p>
    </section>
  )
}
