import Lines from '@/components/public/Lines'
import { CONTAINER, H2 } from '@/components/public/look'
import { useSeen } from '@/hooks/useSeen'
import { useLandingT } from '@/i18n/ns/landing'
import Phone, { Screen } from './Phone'

/**
 * How a player and a club reach each other: three real screens of the app,
 * next to each other. Nothing pinned, no drawing between them (founder,
 * 2026-12-22: the version told with a ball rolling between two phones was
 * turned down). Hockia HC is a sample club and the page says so.
 */
const STEPS = [['apply', 'player-role'], ['read', 'club-applicant'], ['talk', 'player-chat']] as const

export default function InTouch({ screens }: { screens: string }) {
  const t = useLandingT()
  const { ref, seen } = useSeen<HTMLOListElement>()
  return (
    <section aria-labelledby="touch-title" className="rounded-[32px] bg-night pb-16 pt-20 text-night-ink lg:rounded-[56px] lg:pb-24 lg:pt-28">
      <div className={CONTAINER}>
        <h2 id="touch-title" className={H2}><Lines>{t('touch.title')}</Lines></h2>
        <p className="mt-5 max-w-[30em] [text-wrap:pretty] text-[17px] leading-[26px] text-night-ink/85 lg:mt-7 lg:text-[21px] lg:leading-[31px]">{t('touch.lead')}</p>
      </div>
      {/* A row to swipe on phones, three columns on a computer. */}
      <ol
        ref={ref}
        data-seen={seen}
        data-testid="touch-steps"
        className="mx-auto mt-12 flex max-w-[1440px] snap-x snap-mandatory scroll-px-5 gap-5 overflow-x-auto px-5 pb-4 [scrollbar-width:none] lg:mt-20 lg:grid lg:grid-cols-3 lg:gap-16 lg:overflow-visible lg:px-14 xl:gap-24 [&::-webkit-scrollbar]:hidden"
      >
        {STEPS.map(([step, screen], i) => (
          <li key={step} style={{ '--i': i * 2 } as React.CSSProperties} className="landing-rise w-[min(300px,76vw)] shrink-0 snap-start lg:w-auto">
            <Phone flat className="lg:max-w-[340px]"><Screen src={`${screens}/${screen}.webp`} alt={t(`touch.${step}.screen`)} /></Phone>
            <h3 className="mt-7 font-display text-[25px] font-bold leading-[1.1] tracking-[-0.03em] lg:mt-9 lg:text-[32px]">{t(`touch.${step}.title`)}</h3>
            <p className="mt-2.5 max-w-[22em] [text-wrap:pretty] text-[16px] leading-6 text-night-ink/80 lg:text-[18px] lg:leading-7">{t(`touch.${step}.text`)}</p>
          </li>
        ))}
      </ol>
      <p className={`${CONTAINER} mt-8 text-[15px] leading-[22px] text-night-muted lg:mt-14`}>{t('touch.sample')}</p>
    </section>
  )
}
