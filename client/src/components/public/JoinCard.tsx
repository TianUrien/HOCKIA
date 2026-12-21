import { Link } from 'react-router-dom'
import { useLandingT } from '@/i18n/ns/landing'
import Stores from './Stores'
import { H2, PRIMARY_ON_DARK } from './look'

/** The last card of every public page: join, and both stores. */
export default function JoinCard({ source, onJoin }: { source: string; onJoin: () => void }) {
  const t = useLandingT()
  return (
    <section aria-labelledby="join-title" className="relative isolate flex min-h-[640px] flex-col justify-end overflow-hidden rounded-[32px] bg-night text-night-ink lg:min-h-[720px] lg:justify-center lg:rounded-[48px]">
      <picture>
        <source media="(max-width: 1023px)" srcSet="/landing/keeper-phone.webp" width={800} height={1000} />
        {/* The fade is round: a straight one leaves a grey band across the sun. */}
        <img src="/landing/keeper-desktop.webp" alt={t('join.photo')} width={1400} height={1441} loading="lazy" decoding="async" className="absolute inset-x-0 top-0 -z-10 h-[56%] w-full object-cover object-[50%_55%] [mask-image:linear-gradient(#000_60%,transparent)] lg:left-auto lg:h-full lg:w-[60%] lg:object-bottom lg:[mask-composite:intersect] lg:[mask-image:radial-gradient(ellipse_74%_105%_at_72%_52%,#000_58%,rgb(0_0_0/0.86)_66%,rgb(0_0_0/0.55)_75%,rgb(0_0_0/0.24)_85%,rgb(0_0_0/0.07)_93%,transparent),linear-gradient(90deg,transparent,rgb(0_0_0/0.14)_7%,rgb(0_0_0/0.5)_15%,rgb(0_0_0/0.85)_22%,#000_29%)]" />
      </picture>
      <div className="flex flex-col items-start px-5 pb-10 pt-[320px] sm:px-8 lg:max-w-[60%] lg:p-12 xl:p-20">
        <h2 id="join-title" className={H2}>{t('join.title')}</h2>
        <p className="mt-5 max-w-[30em] text-[17px] leading-[26px] text-night-ink/85 lg:mt-7 lg:max-w-[min(26em,40vw)] lg:text-[20px] lg:leading-[30px]">{t('join.lead')}</p>
        <Link to="/signup" onClick={onJoin} className={`${PRIMARY_ON_DARK} mt-8`}>{t('join.cta')}</Link>
        <div className="mt-6"><Stores source={source} /></div>
      </div>
    </section>
  )
}
