import Lines from '@/components/public/Lines'
import PublicPage from '@/components/public/PublicPage'
import { CARD, H1, H2, LEAD } from '@/components/public/look'
import { webButtonClassName } from '@/components/ui/buttonClasses'
import { useDirectoryFacts } from '@/hooks/useDirectoryFacts'
import { currentLanguage } from '@/i18n'
import { useSiteT } from '@/i18n/ns/site'
import { useContactModal } from '@/lib/contact'
import { faqItems } from '@/lib/seo/aboutFaq'

/** /faq and /es/faq: every answer open, so a page search and a quick read both find it. */
export default function FaqPage() {
  const t = useSiteT()
  const facts = useDirectoryFacts()
  const openContact = useContactModal((s) => s.open)
  return (
    <PublicPage name="faq" hero={<h1 className={H1}><Lines>{t('faq.title')}</Lines></h1>}>
      <div className={`${CARD} px-5 py-4 sm:px-8 lg:px-12 lg:py-8 xl:px-20`}>
        {faqItems(facts, currentLanguage()).map((item) => (
          <section key={item.id} data-testid={`faq-${item.id}`} className="grid gap-3 border-t border-line py-8 first:border-t-0 lg:grid-cols-2 lg:gap-16 lg:py-12">
            <h2 className="font-display text-[26px] font-bold leading-[1.08] tracking-[-0.03em] [text-wrap:balance] lg:text-[38px]">{item.question}</h2>
            <p className="max-w-[34em] [text-wrap:pretty] text-[17px] leading-[27px] text-ink-2 lg:pt-1 lg:text-[20px] lg:leading-[31px]">{item.answer}</p>
          </section>
        ))}
      </div>
      <section aria-labelledby="write" className={`${CARD} flex flex-col items-start px-5 py-12 sm:px-8 lg:p-12 xl:p-20`}>
        <h2 id="write" className={H2}>{t('faq.writeTitle')}</h2>
        <p className={LEAD}>{t('faq.writeLead')}</p>
        <button type="button" onClick={openContact} className={webButtonClassName({ variant: 'secondary', size: 'large', className: 'mt-8' })}>{t('faq.write')}</button>
      </section>
    </PublicPage>
  )
}
