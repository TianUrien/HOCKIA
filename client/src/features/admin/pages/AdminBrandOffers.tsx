/**
 * Campañas de marcas (founder approved 2026-12-28). A campaign is live the
 * moment a brand publishes it; here the team looks at each one afterwards.
 * "Está bien" takes it off Hoy. "Quitar" hides it from members and sends the
 * brand the reason word for word; the brand can edit it and publish again.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { OfferThumb } from '@/components/brands/offers/OfferParts'
import { getCampaigns, markCampaignFine, takeDownCampaign } from '../api/campaignsApi'
import { PortalSheet, SheetButton } from '../components/portal/PortalSheet'
import { Card, PageState } from '../components/portal/PortalParts'
import { setCampaignKind } from '@/lib/campsAndBrands'
import {
  KINDS, TAKEDOWN_REASONS, campaignsIn, checksFor, datesText, kindOf, kindText, reasonFor, stateText, waitedTooLong, webAddress, whereText, whoText,
  type Campaign, type CampaignTab, type CampaignsData,
} from '../lib/campaigns'
import { n } from '../lib/portal'
import { FIELD, PRIMARY_BUTTON, RED_BUTTON } from '../lib/portalStyles'

const TABS: { key: CampaignTab; label: string; empty: string; detail: string }[] = [
  { key: 'review', label: 'Por revisar', empty: 'No hay campañas por revisar', detail: 'Cuando una marca publique una, aparece aquí y en Hoy.' },
  { key: 'live', label: 'Publicadas', empty: 'No hay campañas publicadas', detail: 'Aquí están todas las que los miembros ven ahora, revisadas o no.' },
  { key: 'down', label: 'Quitadas', empty: 'No hay campañas quitadas', detail: 'Las que quites quedan aquí hasta que la marca las publique de nuevo.' },
]

type State = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; data: CampaignsData }

export function AdminBrandOffers() {
  const [state, setState] = useState<State>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [tab, setTab] = useState<CampaignTab>('review')
  const [selected, setSelected] = useState<string | null>(null)
  const [said, setSaid] = useState<string | null>(null)
  const detailRef = useRef<HTMLDivElement>(null)
  /** After a decision, or a tap on the list, the campaign shown starts at its top. */
  const goToDetail = useRef(false)

  useEffect(() => { document.title = 'Campañas de marcas | Hockia Admin' }, [])
  useEffect(() => {
    let live = true
    getCampaigns().then(
      (data) => { if (live) setState({ status: 'ready', data }) },
      () => { if (live) setState({ status: 'failed' }) },
    )
    return () => { live = false }
  }, [attempt])

  useEffect(() => {
    if (!goToDetail.current || state.status !== 'ready') return
    goToDetail.current = false
    detailRef.current?.focus({ preventScroll: true })
    detailRef.current?.scrollIntoView({ block: 'start' })
  }, [state])

  const reload = useCallback((message: string | null) => { goToDetail.current = true; setSaid(message); setAttempt((a) => a + 1) }, [])
  const list = state.status === 'ready' ? campaignsIn(state.data, tab) : []
  const open = list.find((c) => c.id === selected) ?? list[0] ?? null
  const words = TABS.find((t) => t.key === tab)!

  const choose = (id: string) => {
    setSelected(id)
    setSaid(null)
    // On a phone the campaign is under the list.
    if (!window.matchMedia?.('(min-width: 1280px)').matches) requestAnimationFrame(() => detailRef.current?.scrollIntoView({ block: 'start' }))
  }

  return (
    <div className="text-[#17171C]" data-testid="admin-brand-offers">
      <h1 className="text-[28px] font-bold tracking-[-0.02em] sm:text-[32px]">Campañas de marcas</h1>
      <p className="mb-5 mt-1.5 text-[16.5px] text-[#5B5B66]">Los miembros las ven apenas se publican. Revisa cada una y quita la que no cumpla las reglas.</p>

      {state.status !== 'ready' ? <PageState failed={state.status === 'failed'} retry={() => { setState({ status: 'loading' }); setAttempt((a) => a + 1) }} /> : (
        <>
          <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Qué campañas ver">
            {TABS.map((t) => (
              <button key={t.key} type="button" aria-pressed={tab === t.key} onClick={() => { setTab(t.key); setSelected(null); setSaid(null) }}
                className={cn('inline-flex h-11 items-center gap-1.5 rounded-full px-5 text-[15.5px] font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9] focus-visible:ring-offset-2', tab === t.key ? 'bg-[#F1EAFD] text-[#6C2BD9]' : 'border border-[#E6E6EB] bg-white text-[#3F3F49]')}>
                {t.label}{' '}<span className="tabular-nums">{n(campaignsIn(state.data, t.key).length)}</span>
              </button>
            ))}
          </div>
          <div className={cn('grid grid-cols-[minmax(0,1fr)] gap-5', list.length > 1 && 'xl:grid-cols-[minmax(300px,380px)_minmax(0,1fr)]')}>
              {open && list.length > 1 && (
                <ul className="grid grid-cols-[minmax(0,1fr)] content-start gap-2" aria-label={words.label}>
                  {list.map((c) => (
                    <li key={c.id}>
                      <button type="button" onClick={() => choose(c.id)} aria-current={c.id === open.id || undefined} data-testid="admin-offer-row"
                        className={cn('flex w-full items-center gap-3.5 rounded-[20px] bg-white p-3.5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9]', c.id === open.id ? 'shadow-[inset_0_0_0_2px_#6C2BD9]' : 'shadow-[inset_0_0_0_1px_#E6E6EB]')}>
                        <OfferThumb url={c.image_url} className="h-14 w-14 flex-none rounded-[14px]" />
                        <span className="min-w-0 flex-1">
                          <span className="line-clamp-2 break-words text-[16.5px] font-bold leading-snug">{c.title ?? 'Sin título'}</span>
                          <span className="block truncate text-[15px] text-[#5B5B66]">{c.brand}</span>
                          <span className={cn('block text-[15px]', isLate(c, tab, state.data.read_at) ? 'font-semibold text-[#B01818]' : 'text-[#5B5B66]')}>{stateText(c, tab, state.data.read_at)}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div ref={detailRef} tabIndex={-1} className="min-w-0 scroll-mt-20 focus:outline-none">
                <p className={cn('text-[15.5px] font-semibold text-[#3F3F49]', said && 'mb-3')} role="status">{said}</p>
                {open ? <Detail key={`${open.id} ${open.version}`} campaign={open} tab={tab} readAt={state.data.read_at} onDone={reload} onKind={() => { setSelected(open.id); setSaid('Tipo guardado. Sigue con la revisión.'); setAttempt((a) => a + 1) }} /> : (
                  <Card>
                    <div data-testid="admin-offers-empty">
                      <p className="text-[19px] font-bold tracking-[-0.01em]">{words.empty}</p>
                      <p className="mt-1 text-[15.5px] text-[#5B5B66]">{words.detail}</p>
                    </div>
                  </Card>
                )}
              </div>
            </div>
        </>
      )}
    </div>
  )
}

const isLate = (c: Campaign, tab: CampaignTab, now: string) => kindOf(c, tab) === 'review' && waitedTooLong(c.since, now)

/** What it promotes, and how to correct it: installed apps do not ask the brand, and a brand can choose wrong. */
function KindFact({ campaign: c, disabled, onChanged }: { campaign: Campaign; disabled: boolean; onChanged: () => void }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const save = async (kind: Campaign['kind']) => {
    if (kind === c.kind) { setOpen(false); return }
    setBusy(true)
    setFailed(false)
    try { await setCampaignKind(c.id, kind); onChanged() } catch { setFailed(true) }
    setBusy(false)
  }
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <span>{kindText(c)}</span>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} disabled={disabled || busy} className="-my-2.5 inline-flex min-h-[44px] items-center font-semibold text-[#6C2BD9] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9]" data-testid="admin-offer-kind">{open ? 'Cancelar' : 'Cambiar'}</button>
      </div>
      {open && (
        <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Tipo de campaña">
          {KINDS.map((k) => (
            <button key={k ?? 'brand'} type="button" aria-pressed={k === c.kind} onClick={() => void save(k)} disabled={busy}
              className={cn('inline-flex min-h-[44px] items-center rounded-full px-4 text-[15px] font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9] disabled:opacity-50', k === c.kind ? 'bg-[#F1EAFD] text-[#6C2BD9]' : 'border border-[#D9D9E0] bg-white')}>
              {kindText({ kind: k })}
            </button>
          ))}
        </div>
      )}
      {failed && <p className="mt-2 text-[15px] font-semibold text-[#B01818]" role="alert">No se pudo guardar. Vuelve a intentar.</p>}
    </div>
  )
}

function Detail({ campaign: c, tab: listed, readAt, onDone, onKind }: { campaign: Campaign; tab: CampaignTab; readAt: string; onDone: (message: string | null) => void; onKind: () => void }) {
  const tab = kindOf(c, listed)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [removing, setRemoving] = useState(false)
  const link = webAddress(c.link_url)
  const facts: [string, React.ReactNode][] = [
    ['Tipo', <KindFact key="kind" campaign={c} disabled={busy} onChanged={onKind} />],
    ['Dónde', whereText(c)],
    ['Quiénes', whoText(c.roles)],
    ['Se muestra', datesText(c.starts_at, c.ends_at)],
    ...(c.promo_code ? [['Código', c.promo_code] as [string, React.ReactNode]] : []),
    ...(c.link_url ? [['Enlace', link
      ? <a href={link.href} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex min-h-[28px] items-center break-all font-semibold text-[#6C2BD9] underline-offset-2 hover:underline">{link.text}<span className="sr-only"> (se abre en otra pestaña)</span></a>
      : <span className="break-all">{c.link_url}</span>] as [string, React.ReactNode]] : []),
  ]

  const fine = async () => {
    setBusy(true)
    setFailed(false)
    try {
      const answer = await markCampaignFine(c.id, c.version)
      onDone(answer === 'done' ? 'Revisada. Ya no aparece en Hoy.' : 'Esta campaña cambió mientras la mirabas. Mírala otra vez.')
    } catch {
      setFailed(true)
    }
    setBusy(false)
  }

  return (
    <section aria-label={c.title ?? 'Sin título'}>
      <h2 className="break-words text-[26px] font-bold leading-tight tracking-[-0.02em]">{c.title ?? 'Sin título'}</h2>
      <p className="mt-1 text-[16.5px] text-[#5B5B66]">{c.brand}{c.first ? ', primera campaña de esta marca' : ''}</p>
      <p className={cn('mt-2.5 inline-flex min-h-[30px] items-center rounded-full px-[13px] py-1 text-[14.5px] font-semibold', isLate(c, tab, readAt) ? 'bg-[#FDE4E4] text-[#B01818]' : tab === 'review' ? 'bg-[#FDF0C4] text-[#6B4E00]' : tab === 'live' && c.looked_at ? 'bg-[#DCFCE7] text-[#14693A]' : 'bg-[#ECECF1] text-[#4A4A55]')}>
        {stateText(c, tab, readAt)}
      </p>

      <div className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-start">
        <div className="overflow-hidden rounded-[24px] border border-[#E6E6EB] bg-white" data-testid="admin-offer-card">
          <OfferThumb url={c.image_url} className="aspect-[16/9] w-full" />
          <div className="p-5">
            <p className="text-[15.5px] text-[#5B5B66]">{c.brand}</p>
            {c.perk && <p className="mt-1.5 inline-block rounded-full bg-[#F1EAFD] px-3 py-1 text-[14.5px] font-semibold text-[#6C2BD9]">{c.perk}</p>}
            <p className="mt-1 break-words text-[18px] font-bold leading-snug">{c.title ?? 'Sin título'}</p>
            <p className="mt-1.5 whitespace-pre-line break-words text-[16px] leading-[1.45] text-[#3F3F49]">{c.body}</p>
          </div>
        </div>

        <div className="grid gap-4">
          <Card>
            <dl className="divide-y divide-[#ECECF1]">
              {facts.map(([label, value]) => (
                <div key={label} className="flex gap-4 py-3 text-[16px] first:pt-0 last:pb-0">
                  <dt className="w-[92px] flex-none text-[#5B5B66]">{label}</dt>
                  <dd className="min-w-0 flex-1 break-words">{value}</dd>
                </div>
              ))}
            </dl>
          </Card>

          {c.takedown_reason && (tab === 'down' || c.why === 'again') && (
            <Card>
              <h3 className="text-[17px] font-bold">{tab === 'down' ? 'Motivo que recibió la marca' : 'La quitaste antes por este motivo'}</h3>
              <p className="mt-1.5 whitespace-pre-line break-words text-[16px] text-[#3F3F49]">{c.takedown_reason}</p>
            </Card>
          )}

          {tab === 'review' && (
            <Card>
              <h3 className="text-[17px] font-bold">Al revisarla, mira</h3>
              <ul className="mt-1.5 grid gap-1.5 text-[16px] text-[#3F3F49]">{checksFor(c).map((check) => <li key={check}>{check}</li>)}</ul>
            </Card>
          )}

          {tab !== 'down' && (
            <div>
              {failed && <p className="mb-3 text-[15.5px] font-semibold text-[#B01818]" role="alert">No pudimos confirmar si se guardó. Vuelve a intentar.</p>}
              <div className="flex flex-wrap gap-3">
                {tab === 'review' && <button type="button" onClick={() => void fine()} disabled={busy} className={PRIMARY_BUTTON} data-testid="admin-offer-fine">{busy ? 'Guardando' : 'Está bien'}</button>}
                <button type="button" onClick={() => setRemoving(true)} disabled={busy} className={RED_BUTTON} data-testid="admin-offer-take-down">Quitar</button>
              </div>
            </div>
          )}
        </div>
      </div>

      <TakeDownSheet open={removing} campaign={c} onClose={(uncertain) => { setRemoving(false); if (uncertain) onDone(null) }} onDone={() => { setRemoving(false); onDone('Quitada. La marca ya recibió el motivo.') }} />
    </section>
  )
}

/** The brand reads the reason word for word, so it is written in the brand's language. */
function TakeDownSheet({ open, campaign: c, onClose, onDone }: { open: boolean; campaign: Campaign; onClose: (uncertain: boolean) => void; onDone: () => void }) {
  const [text, setText] = useState('')
  const [picked, setPicked] = useState<string | null>(null)
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const spanish = c.brand_language === 'es'

  const confirm = async () => {
    setState('busy')
    try {
      await takeDownCampaign(c.id, text.trim())
      onDone()
    } catch {
      setState('failed')
    }
  }

  return (
    <PortalSheet
      open={open}
      title={`Quitar “${c.title ?? 'Sin título'}”`}
      busy={state === 'busy'}
      onClose={() => onClose(state === 'failed')}
      footer={(
        <>
          {state === 'failed' && <p className="mb-3 text-[15.5px] font-semibold leading-snug text-[#B01818]" role="alert">No pudimos confirmar si se quitó. Cierra y mira si sigue en la lista.</p>}
          <SheetButton danger onClick={() => void confirm()} disabled={state === 'busy' || text.trim().length < 3}>{state === 'busy' ? 'Quitando' : 'Quitar y avisar a la marca'}</SheetButton>
        </>
      )}
    >
      <p className="text-[16px] leading-[1.45] text-[#3F3F49]">Los miembros dejan de verla ahora. La marca puede corregirla y publicarla de nuevo.</p>
      <div className="mt-5 text-[16px] font-bold" id="takedown-reasons">Motivos frecuentes</div>
      <div className="mt-2 flex flex-wrap gap-2" role="group" aria-labelledby="takedown-reasons">
        {TAKEDOWN_REASONS.map((r) => (
          <button key={r.label} type="button" aria-pressed={picked === r.label} onClick={() => { setPicked(r.label); setText(reasonFor(r.label, c.brand_language)) }}
            className={cn('inline-flex min-h-11 items-center rounded-full px-4 py-1.5 text-left text-[15.5px] font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9]', picked === r.label ? 'bg-[#F1EAFD] text-[#6C2BD9]' : 'border border-[#D9D9E0] bg-white text-[#3F3F49]')}>
            {r.label}
          </button>
        ))}
      </div>
      <label htmlFor="takedown-text" className="mt-5 block text-[16px] font-bold">Motivo que va a leer la marca</label>
      <p className="mt-0.5 text-[15px] text-[#5B5B66]">Lo recibe tal cual. Esta marca usa Hockia en {spanish ? 'español' : 'inglés'}.</p>
      <textarea id="takedown-text" value={text} onChange={(e) => setText(e.target.value)} maxLength={500} rows={4} lang={spanish ? 'es' : 'en'} className={`mt-2 ${FIELD}`} />
    </PortalSheet>
  )
}

export default AdminBrandOffers
