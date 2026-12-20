import { Link } from 'react-router-dom'
import Lines from '@/components/public/Lines'
import PublicPage from '@/components/public/PublicPage'
import Stores from '@/components/public/Stores'
import { CARD, H1, H2, LEAD } from '@/components/public/look'
import { webButtonClassName } from '@/components/ui/buttonClasses'
import { currentLanguage } from '@/i18n'
import { useSiteT } from '@/i18n/ns/site'
import { publicPath } from '@/lib/publicHome'
import { UNKNOWN_FACTS, aboutItems } from '@/lib/seo/aboutFaq'

const ROLES = ['player', 'coach', 'club', 'umpire', 'brand'] as const
const PAD = 'px-5 py-12 sm:px-8 lg:p-12 xl:p-20'
const H3 = 'font-display text-[28px] font-bold leading-[1.05] tracking-[-0.03em] [text-wrap:balance] lg:text-[40px]'

/** /about and /es/about. The answers are the approved ones (lib/seo/aboutFaq); none needs the directory. */
export default function AboutPage() {
  const t = useSiteT()
  const language = currentLanguage()
  const item = Object.fromEntries(aboutItems(UNKNOWN_FACTS, language).map((i) => [i.id, i]))
  return (
    <PublicPage
      name="about"
      hero={
        <>
          <div className="lg:flex lg:items-end lg:justify-between lg:gap-12">
            <h1 className={`${H1} shrink-0`}><Lines>{t('about.title')}</Lines></h1>
            <p className="mt-5 max-w-[34em] [text-wrap:pretty] text-[17px] leading-[26px] text-night-ink/85 lg:mt-0 lg:max-w-[25em] lg:pb-2 lg:text-[18px] lg:leading-[28px]">{item.what.answer}</p>
          </div>
          <picture>
            <source media="(max-width: 1023px)" srcSet="/landing/about-phone.webp" width={860} height={645} />
            <img src="/landing/about.webp" alt={t('about.photo')} width={2400} height={867} fetchPriority="high" className="mt-10 aspect-[4/3] w-full rounded-[28px] object-cover lg:mt-16 lg:aspect-[2400/867] lg:rounded-[40px]" />
          </picture>
        </>
      }
    >
      <section aria-labelledby="who-for" className={`${CARD} ${PAD}`}>
        <h2 id="who-for" className={H2}>{item['who-for'].question}</h2>
        <p className={LEAD}>{item['who-for'].answer}</p>
        <ul className="mt-10 lg:mt-16">
          {ROLES.map((role) => (
            <li key={role} className="grid gap-2 border-t border-line py-6 lg:grid-cols-[1fr_1fr] lg:items-baseline lg:gap-10 lg:py-9">
              <h3 className="font-display text-[34px] font-bold leading-none tracking-[-0.035em] lg:text-[56px]">{t(`about.roles.${role}.name`)}</h3>
              <p className="max-w-[32em] [text-wrap:pretty] text-[17px] leading-[26px] text-ink-2 lg:text-[20px] lg:leading-[30px]">{t(`about.roles.${role}.text`)}</p>
            </li>
          ))}
        </ul>
      </section>

      <div className="grid gap-3 lg:grid-cols-3 lg:gap-6">
        {(['free', 'sport', 'app'] as const).map((id) => (
          <section key={id} aria-labelledby={id} className={`${CARD} flex flex-col px-5 py-10 sm:px-8 lg:min-h-[320px] lg:p-10`}>
            <h2 id={id} className={H3}>{item[id].question}</h2>
            <p className="mt-4 [text-wrap:pretty] text-[17px] leading-[26px] text-ink-2 lg:text-[19px] lg:leading-[29px]">{item[id].answer}</p>
            {id === 'app' && <div className="mt-auto pt-8"><Stores source="about_app" /></div>}
          </section>
        ))}
      </div>

      <section aria-labelledby="who-runs" className={`${CARD} ${PAD}`}>
        <h2 id="who-runs" className="text-[17px] font-semibold leading-6 text-ink-3 lg:text-[20px]">{item['who-runs'].question}</h2>
        <p className="mt-5 max-w-[22em] font-display text-[30px] font-bold leading-[1.12] tracking-[-0.03em] [text-wrap:balance] lg:text-[52px] lg:leading-[1.06]">{item['who-runs'].answer}</p>
        <Link to={publicPath('/faq', language)} className={webButtonClassName({ variant: 'secondary', size: 'large', className: 'mt-9' })}>{t('about.more')}</Link>
      </section>
    </PublicPage>
  )
}
