import { useState } from 'react'
import { Trans } from 'react-i18next'
import { Link } from 'react-router-dom'
import { CARD, H2, PRIMARY } from '@/components/public/look'
import { useLandingT } from '@/i18n/ns/landing'
import Phone, { Screen } from './Phone'

/**
 * What Hockia does for each of its five roles: five large names, one open at
 * a time, each with its own screen of the app. All five texts are in the page
 * from the start, so they can be found and read without opening anything.
 */

const ROLES = ['player', 'coach', 'club', 'umpire', 'brand'] as const
type Role = (typeof ROLES)[number]
const FILE: Record<Role, string> = { player: 'profile', coach: 'coach', club: 'club-applicant', umpire: 'umpire', brand: 'brand' }
const soft = <span className="text-ink-3" />

export default function FiveRoles({ screens, onJoin }: { screens: string; onJoin: (role: Role) => void }) {
  const t = useLandingT()
  const [open, setOpen] = useState<Role>('player')
  const pitch = <img src="/landing/pitch.webp" alt="" width={1200} height={1500} loading="lazy" decoding="async" className="landing-zoom absolute inset-0 h-full w-full object-cover" />
  const screen = (role: Role) => <Screen src={`${screens}/${FILE[role]}.webp`} alt={t(`roles.${role}.screen`)} />

  return (
    <section id="players" aria-labelledby="roles-title" className={`${CARD} scroll-mt-20 lg:grid lg:grid-cols-[1.12fr_1fr]`}>
      <div className="px-5 pb-6 pt-12 sm:px-8 lg:p-12 xl:p-16">
        <h2 id="roles-title" className={H2}><Trans t={t} i18nKey="roles.title" components={{ soft }} /></h2>
        <ul className="mt-10 lg:mt-14">
          {ROLES.map((role) => {
            const on = role === open
            return (
              <li key={role} className="border-t border-line">
                <h3>
                  <button
                    type="button"
                    id={`role-${role}`}
                    aria-expanded={on}
                    aria-controls={`role-${role}-text`}
                    onClick={() => setOpen(role)}
                    className={`flex min-h-[64px] w-full items-center rounded-lg py-3 text-left font-display text-[34px] font-bold leading-[1.05] tracking-[-0.04em] transition-colors duration-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary lg:text-[clamp(40px,3.9vw,60px)] ${on ? 'text-ink-1' : 'text-ink-3 hover:text-ink-1'}`}
                  >
                    {t(`roles.${role}.name`)}
                  </button>
                </h3>
                <div
                  id={`role-${role}-text`}
                  role="region"
                  aria-labelledby={`role-${role}`}
                  inert={!on}
                  className={`grid transition-[grid-template-rows,opacity] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${on ? 'grid-rows-[1fr]' : 'grid-rows-[0fr] opacity-0'}`}
                >
                  <div className="overflow-hidden">
                    <p className="pt-1 text-[21px] font-semibold leading-7 tracking-[-0.015em] text-ink-1 lg:text-[24px] lg:leading-8">{t(`roles.${role}.title`)}</p>
                    <ul className="mt-4 max-w-[33em] space-y-2.5">
                      {(['a', 'b', 'c'] as const).map((k) => (
                        <li key={k} className="[text-wrap:pretty] text-[17px] leading-[26px] text-ink-2 lg:text-[18px] lg:leading-[28px]">{t(`roles.${role}.${k}`)}</li>
                      ))}
                    </ul>
                    <Link to="/signup" onClick={() => onJoin(role)} className={`${PRIMARY} mb-8 mt-7`}>{t(`roles.${role}.cta`)}</Link>
                    <div className="relative mb-8 h-[430px] overflow-hidden rounded-[24px] lg:hidden">
                      {pitch}
                      <Phone className="absolute inset-x-0 top-10 mx-auto !w-[min(252px,74%)]">{screen(role)}</Phone>
                    </div>
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
        <p className="border-t border-line pt-4 text-[15px] leading-[22px] text-ink-3">{t('roles.sample')}</p>
      </div>
      <div className="relative hidden overflow-hidden lg:block">
        {pitch}
        <div className="sticky top-[92px] flex h-[calc(100svh-92px)] max-h-[860px] min-h-[600px] items-center justify-center">
          <Phone className="!w-[min(330px,calc((100svh-190px)*0.4613))]">
            {ROLES.map((role) => (
              <div key={role} aria-hidden={role !== open} className={`absolute inset-0 transition-[transform,opacity] duration-[600ms] ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${role === open ? '' : ROLES.indexOf(role) < ROLES.indexOf(open) ? '-translate-y-[5%] opacity-0' : 'translate-y-[12%] opacity-0'}`}>{screen(role)}</div>
            ))}
          </Phone>
        </div>
      </div>
    </section>
  )
}
