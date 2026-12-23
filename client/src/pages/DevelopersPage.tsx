import { useEffect, useState } from 'react'
import { Trans } from 'react-i18next'
import { Link } from 'react-router-dom'
import PublicPage from '@/components/public/PublicPage'
import { CARD, LEAD, OUTLINE, PRIMARY_ON_DARK } from '@/components/public/look'
import { useSiteT } from '@/i18n/ns/site'
import { useContactModal } from '@/lib/contact'

const API = 'https://xtertgftujnebubxgqit.supabase.co/functions/v1/public-opportunities'
const SPEC = 'https://inhockia.com/api/openapi.json'
/** The gateway answers 401 without it (checked 2026-12-20). */
const request = (query: string) => `curl "${API}${query}" \\\n  -H "Authorization: Bearer YOUR_KEY"`

/** Same fields, in the same order, as the live answer (2026-12-20). An invented opportunity. */
const ANSWER = JSON.stringify({
  data: [{
    id: 'abc-123-def-456',
    title: 'Goalkeeper for our first team',
    opportunity_type: 'player',
    position: 'goalkeeper',
    gender: 'Women',
    location: { city: 'Zürich', country: 'Switzerland' },
    start_date: '2027-08-01',
    application_deadline: '2027-03-20',
    benefits: ['housing', 'flights'],
    club: { name: 'Example HC', league: 'National League A' },
    apply_url: 'https://inhockia.com/opportunities/abc-123-def-456',
  }],
  meta: { total: 40, limit: 20, offset: 0, has_more: true },
}, null, 2)

const FILTERS = [
  ['position', 'goalkeeper, defender, midfielder, forward'],
  ['gender', 'Men, Women, Girls, Boys, Mixed'],
  ['country', null],
  ['opportunity_type', 'player, coach'],
  ['priority', 'high, medium, low'],
  ['limit', null],
  ['offset', null],
] as const

const GET = ['title', 'team', 'place', 'terms', 'dates', 'club', 'link'] as const
const LIMITS = ['minute', 'hour', 'keep'] as const
const GPT = ['key', 'action', 'auth', 'link'] as const

const PAD = 'px-5 py-10 sm:px-8 lg:p-12 xl:p-16'
const TITLE = 'font-display text-[32px] font-bold leading-[1.02] tracking-[-0.035em] [text-wrap:balance] lg:text-[52px]'
const BODY = 'mt-4 max-w-[34em] [text-wrap:pretty] text-[17px] leading-[26px] text-ink-2 lg:text-[19px] lg:leading-[29px]'
const code = <code className="rounded-md bg-surface-muted px-1.5 py-0.5 font-mono text-[0.88em] text-ink-1" />

function Code({ children, label, raised = false }: { children: string; label: string; raised?: boolean }) {
  const t = useSiteT()
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])
  return (
    // min-w-0: a grid item is as wide as its widest code line otherwise, and the page grows past a phone screen.
    <div className={`min-w-0 overflow-hidden rounded-[24px] text-night-ink ${raised ? 'border border-night-line bg-night-raised' : 'bg-night'}`}>
      <div className="flex items-center justify-between gap-4 pl-5 pr-2 pt-2">
        <p className="min-w-0 text-[15px] font-medium leading-5 text-night-muted">{label}</p>
        <button
          type="button"
          aria-live="polite"
          onClick={() => { void navigator.clipboard?.writeText(children).then(() => setCopied(true), () => undefined) }}
          className="h-11 shrink-0 rounded-full px-3 text-[15px] font-semibold underline-offset-4 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          {copied ? t('dev.copied') : t('dev.copy')}
        </button>
      </div>
      <pre tabIndex={0} role="region" aria-label={label} className="max-h-[420px] overflow-auto px-5 pb-5 pt-1 font-mono text-[13px] leading-[21px] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white lg:text-[14px] lg:leading-[23px]"><code translate="no">{children}</code></pre>
    </div>
  )
}

/** /developers and /es/developers: the public opportunities API. */
export default function DevelopersPage() {
  const t = useSiteT()
  const openContact = useContactModal((s) => s.open)
  const values: Record<string, string> = { country: t('dev.values_country'), limit: t('dev.values_limit'), offset: t('dev.values_offset') }
  return (
    <PublicPage
      name="developers"
      hero={
        <div className="grid items-center gap-10 lg:grid-cols-[1.15fr_1fr] lg:gap-16">
          <div className="min-w-0">
            <h1 className="font-display text-[clamp(40px,12vw,76px)] font-bold leading-[0.97] tracking-[-0.045em] [text-wrap:balance] lg:text-[clamp(60px,5.6vw,88px)]">{t('dev.title')}</h1>
            <p className="mt-5 max-w-[34em] [text-wrap:pretty] text-[17px] leading-[26px] text-night-ink/85 lg:mt-8 lg:text-[20px] lg:leading-[30px]">{t('dev.lead')}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <button type="button" onClick={openContact} className={PRIMARY_ON_DARK}>{t('dev.key')}</button>
              <a href="/api/openapi.json" target="_blank" rel="noopener" className={OUTLINE}>{t('dev.spec')}</a>
            </div>
          </div>
          <Code raised label={t('dev.response')}>{ANSWER}</Code>
        </div>
      }
    >
      <section aria-labelledby="get" className={`${CARD} ${PAD} grid gap-8 lg:grid-cols-2 lg:gap-16`}>
        <div>
          <h2 id="get" className={TITLE}>{t('dev.getTitle')}</h2>
          <p className={BODY}>{t('dev.getLead')}</p>
        </div>
        <ul className="lg:col-start-2 lg:row-span-2 lg:row-start-1">
          {GET.map((k) => <li key={k} className="border-t border-line py-4 text-[19px] font-medium leading-6 lg:py-5 lg:text-[22px]">{t(`dev.get.${k}`)}</li>)}
        </ul>
        <div className="lg:self-end">
          <h3 className="text-[17px] font-semibold leading-6 lg:text-[19px]">{t('dev.neverTitle')}</h3>
          <p className="mt-2 max-w-[30em] [text-wrap:pretty] text-[17px] leading-[26px] text-ink-2">{t('dev.never')}</p>
        </div>
      </section>

      <section aria-labelledby="start" className={`${CARD} ${PAD}`}>
        <h2 id="start" className={TITLE}>{t('dev.startTitle')}</h2>
        <p className={LEAD}>{t('dev.startLead')}</p>
        <p className={BODY}><Trans t={t} i18nKey="dev.responseLead" components={{ code }} /></p>
        <div className="mt-8 grid gap-3 lg:mt-12">
          <Code label={t('dev.all')}>{request('')}</Code>
          <Code label={t('dev.filtered')}>{request('?position=goalkeeper&country=Netherlands')}</Code>
          <Code label={t('dev.one')}>{request('/{id}')}</Code>
        </div>
      </section>

      <section aria-labelledby="filters" className={`${CARD} ${PAD} grid gap-8 lg:grid-cols-2 lg:gap-16`}>
        <h2 id="filters" className={TITLE}>{t('dev.filterTitle')}</h2>
        <table className="w-full text-left text-[15px] leading-[22px] lg:text-[17px] lg:leading-6">
          <thead className="sr-only"><tr><th scope="col">{t('dev.param')}</th><th scope="col">{t('dev.values')}</th></tr></thead>
          <tbody>
            {FILTERS.map(([name, list]) => (
              <tr key={name} className="border-t border-line align-top">
                <th scope="row" translate="no" className="py-4 w-[10.5em] pr-5 font-mono text-[0.92em] font-medium">{name}</th>
                <td translate={list ? 'no' : undefined} className="py-4 text-ink-2">{list ?? values[name]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section aria-labelledby="limits" className={`${CARD} ${PAD}`}>
        <h2 id="limits" className={TITLE}>{t('dev.limitsTitle')}</h2>
        <ul className="mt-8 grid gap-6 lg:mt-12 lg:grid-cols-3 lg:gap-10">
          {LIMITS.map((k) => (
            <li key={k} className="border-t border-line pt-5">
              <p className="font-display text-[44px] font-bold leading-none tracking-[-0.04em] lg:text-[64px]">{t(`dev.limits.${k}.n`)}</p>
              <p className="mt-3 max-w-[18em] text-[17px] leading-[26px] text-ink-2">{t(`dev.limits.${k}.text`)}</p>
            </li>
          ))}
        </ul>
        <p className="mt-8 max-w-[44em] text-[15px] leading-[23px] text-ink-2">
          <Trans t={t} i18nKey="dev.terms" components={{ terms: <Link to="/terms" className="font-medium text-ink-1 underline underline-offset-4" /> }} />
        </p>
      </section>

      <section aria-labelledby="gpt" className={`${CARD} ${PAD}`}>
        <h2 id="gpt" className={TITLE}>{t('dev.gptTitle')}</h2>
        <ol className="mt-6 lg:mt-10">
          {GPT.map((k, i) => (
            <li key={k} className="grid grid-cols-[36px_1fr] border-t border-line py-4 text-[17px] leading-[26px] lg:grid-cols-[56px_1fr] lg:text-[20px] lg:leading-[30px]">
              <span aria-hidden="true" className="font-display font-bold text-ink-3">{i + 1}</span>
              <span className="max-w-[40em]"><Trans t={t} i18nKey={`dev.gpt.${k}`} components={{ code }} /></span>
            </li>
          ))}
        </ol>
        <div className="mt-6"><Code label={t('dev.spec')}>{SPEC}</Code></div>
      </section>
    </PublicPage>
  )
}
