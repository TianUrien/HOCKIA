import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, MoreHorizontal, Search } from 'lucide-react'
import { cn } from '@/lib/utils'
import { logger } from '@/lib/logger'
import { useToastStore } from '@/lib/toast'
import { searchCountries } from '@/lib/countrySearch'
import { useCountries } from '@/hooks/useCountries'
import { BottomSheet } from '@/components/ui/BottomSheet'
import { Button } from '@/components/ui/Button'
import { fieldInput } from '@/components/ui/fieldClasses'
import { BrandLogo, OfferHero, PerkPill } from '@/components/offers/OfferVisuals'
import { dismissOffer, hideBrandOffers } from '@/lib/memberOffers'
import { fetchCampaignKind, promotedLabel } from '@/lib/campsAndBrands'
import { trackDbEvent } from '@/lib/trackDbEvent'
import { useBrandsT } from '@/i18n/ns/brands'
import { suggestBrand, trackItemImpression, trackMarket, type MarketItem, type MarketSurface } from '@/lib/marketplace'
import { countryLabel } from '@/i18n/countryNames'

/** Shared pieces of the Marketplace (Figma 08 · Brands P6: MK1–MK4). */

/** 50 % visible for 1 s, once (the impression rule, founder 2026-10-25). */
function useSeenOnce<T extends HTMLElement>(onSeen: () => void) {
  const ref = useRef<T>(null)
  const cb = useRef(onSeen)
  cb.current = onSeen
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    let timer: ReturnType<typeof setTimeout> | null = null
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting && e.intersectionRatio >= 0.5) {
        if (!timer) timer = setTimeout(() => { cb.current(); io.disconnect() }, 1000)
      } else if (timer) { clearTimeout(timer); timer = null }
    }, { threshold: [0, 0.5, 1] })
    io.observe(el)
    return () => { io.disconnect(); if (timer) clearTimeout(timer) }
  }, [])
  return ref
}

function ItemImage({ item, className, logoClassName, eager }: { item: MarketItem; className: string; logoClassName: string; eager?: boolean }) {
  return (
    <span className={cn('relative block overflow-hidden', className)}>
      <OfferHero url={item.image_url} className="absolute inset-0 h-full w-full" />
      {!item.image_url ? (
        <span className="absolute inset-0 flex items-center justify-center">
          <BrandLogo name={item.brand_name} url={item.brand_logo_url} className={logoClassName} initialsClassName="text-[14px]" eager={eager} />
        </span>
      ) : null}
    </span>
  )
}

/**
 * What a campaign is, in one word, so a question campaign never reads as an
 * offer (founder 2026-11-22). An offer shows its perk, and nothing when it has
 * none: "Offer" was false for a camp, and the promoted line already says what
 * it is (design 2026-12-29).
 */
export function OfferPill({ className, perk, objective }: { className?: string; perk?: string | null; objective?: MarketItem['objective'] }) {
  const t = useBrandsT()
  const kind = objective === 'ask' ? t('marketParts.askPill') : objective === 'product' ? t('marketParts.productPill') : objective === 'ambassador' ? t('marketParts.ambassadorPill') : null
  const text = kind ?? (perk ?? '').trim()
  if (!text) return null
  return <span className={cn('rounded-full bg-brand-soft px-2.5 py-0.5 text-caption font-semibold text-brand-primary', className)} data-testid="market-item-pill">{text}</span>
}

/** What a campaign promotes. Null while it is read, or for a product; `kind` undefined = it could not be read. */
function useItemKind(item: MarketItem) {
  const { data } = useQuery({ queryKey: ['campaign-kind', item.id], queryFn: async () => ({ kind: await fetchCampaignKind(item.id) }), enabled: item.kind === 'offer', staleTime: 300_000, retry: false })
  return item.kind === 'offer' ? data ?? null : null
}

/** "Camp, promoted", in the phone's words; its line keeps its height while it is read. */
function PromotedLine({ item, read, className }: { item: MarketItem; read: ReturnType<typeof useItemKind>; className: string }) {
  if (item.kind !== 'offer') return null
  return <span className={cn('block text-ink-2', className)} data-testid="market-item-promoted">{read ? promotedLabel(read.kind) : '\u00a0'}</span>
}

/** Rail tile (MK1): 200 pt for offers, 160 pt for the need rails. */
export function MarketTile({ item, wide = false, surface, onOpen, onMenu }: { item: MarketItem; wide?: boolean; surface: MarketSurface; onOpen: () => void; onMenu: () => void }) {
  const t = useBrandsT()
  const ref = useSeenOnce<HTMLDivElement>(() => trackItemImpression(item, surface))
  const read = useItemKind(item)
  return (
    <div ref={ref} className={cn('relative shrink-0 snap-start overflow-hidden rounded-[20px] border border-line bg-white', wide ? 'w-[200px]' : 'w-[160px]')} onContextMenu={(e) => { e.preventDefault(); onMenu() }} data-testid="market-tile" data-kind={item.kind}>
      <button type="button" onClick={onOpen} className="block w-full text-left">
        <span className="relative block">
          <ItemImage item={item} className={wide ? 'h-[150px] w-full' : 'h-[120px] w-full'} logoClassName="h-12 w-12 rounded-[12px] shadow-[0_2px_10px_rgba(15,15,20,0.18)]" />
          {item.kind === 'offer' && (item.perk ?? '').trim() ? <PerkPill perk={item.perk} className="absolute left-2 top-2 rounded-full bg-white px-2 py-0.5 text-caption font-semibold text-brand-primary" /> : null}
        </span>
        <span className="block p-2.5">
          <PromotedLine item={item} read={read} className="text-caption" />
          <span className="block truncate text-caption text-ink-2">{item.brand_name}</span>
          <span className="mt-0.5 block text-row font-semibold leading-[19px] text-ink-1 line-clamp-2">{item.title}</span>
        </span>
      </button>
      <button type="button" onClick={onMenu} aria-label={t('marketParts.optionsFor', { title: item.title })} className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center">
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur-sm"><MoreHorizontal className="h-4 w-4" /></span>
      </button>
    </div>
  )
}

/** List row (MK2 / MK3): thumb, title, brand · detail, what it asks for or its perk. */
export function MarketRow({ item, surface, detail, onOpen, onMenu }: { item: MarketItem; surface: MarketSurface; detail?: string | null; onOpen: () => void; onMenu: () => void }) {
  const t = useBrandsT()
  const ref = useSeenOnce<HTMLDivElement>(() => trackItemImpression(item, surface))
  const read = useItemKind(item)
  // Under the text on a phone, where beside it large text cut the title. A camp or a scholarship is already named by its line, so what it asks for waits for the kind.
  const pill = (className: string) => (item.kind === 'offer' ? <OfferPill className={className} perk={item.perk} objective={!read || read.kind ? null : item.objective} /> : null)
  const about = detail ?? (item.body ? item.body.split(/[.\n]/)[0].trim() : null)
  return (
    <div ref={ref} className="flex items-center gap-3 rounded-[20px] bg-white p-3 shadow-[0_1px_2px_rgba(15,15,20,0.06)]" onContextMenu={(e) => { e.preventDefault(); onMenu() }} data-testid="market-row" data-kind={item.kind}>
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <ItemImage item={item} className="h-16 w-16 shrink-0 rounded-[14px]" logoClassName="h-10 w-10 rounded-[10px] shadow-[0_2px_10px_rgba(15,15,20,0.18)]" eager />
        <span className="min-w-0 flex-1">
          <span className="block text-body font-semibold leading-[22px] text-ink-1 line-clamp-2">{item.title}</span>
          <PromotedLine item={item} read={read} className="mt-0.5 text-row" />
          {/* Two lines of their own: side by side, the second wrapped with its left margin and read as a gap. */}
          {item.brand_name ? <span className="mt-0.5 block truncate text-row text-ink-2">{item.brand_name}</span> : null}
          {about ? <span className={cn('block truncate text-row', item.brand_name ? 'text-ink-3' : 'mt-0.5 text-ink-2')}>{about}</span> : null}
          {pill('mt-1 inline-block lg:hidden')}
        </span>
      </button>
      {pill('hidden shrink-0 lg:inline-block')}
      <button type="button" onClick={onMenu} aria-label={t('marketParts.optionsFor', { title: item.title })} className="-mr-1 flex h-11 w-9 shrink-0 items-center justify-center text-ink-3">
        <MoreHorizontal className="h-4 w-4" />
      </button>
    </div>
  )
}

/** "Not interested" / "Hide this brand", the same everywhere offers and products show. */
export function ItemMenuSheet({ item, surface, onClose, onRemoved }: { item: MarketItem | null; surface: MarketSurface; onClose: () => void; onRemoved: (item: MarketItem, wholeBrand: boolean) => void }) {
  const t = useBrandsT()
  const run = async (hideBrand: boolean) => {
    if (!item) return
    onClose()
    onRemoved(item, hideBrand)
    try {
      if (item.kind === 'offer') {
        trackDbEvent('brand_offer_dismiss', 'brand_offer', item.id, { offer_id: item.id, surface, ...(hideBrand ? { reason: 'hide_brand' } : {}) })
        await dismissOffer(item.id, hideBrand ? 'hide_brand' : null)
      } else {
        trackDbEvent('brand_product_dismiss', 'brand_product', item.id, { brand_id: item.brand_id, surface, ...(hideBrand ? { reason: 'hide_brand' } : {}) })
        if (hideBrand) await hideBrandOffers(item.brand_id)
      }
    } catch (err) {
      logger.error('[Marketplace] hide failed', err)
    }
  }
  return (
    <BottomSheet open={item !== null} onClose={onClose} ariaLabel={t('marketParts.menuAria')}>
      {item ? (
        <div className="px-5 pb-2" data-testid="market-item-menu">
          <p className="text-row text-ink-2">{item.brand_name}</p>
          <p className="text-body font-semibold text-ink-1">{item.title}</p>
          <ul className="mt-3 divide-y divide-line border-t border-line">
            <li><button type="button" onClick={() => void run(false)} className="block w-full py-3.5 text-left text-body text-ink-1">{t('marketParts.notUseful')}</button></li>
            <li><button type="button" onClick={() => void run(true)} className="block w-full py-3.5 text-left text-body text-ink-1">{t('marketParts.hideBrand')}</button></li>
          </ul>
        </div>
      ) : null}
    </BottomSheet>
  )
}

/** "Near you England ▾" / "Moving to Germany ▾": switch the country. */
export function CountryChip({ label, countryId, tone = 'outline', onChange }: { label: string; countryId: number | null; tone?: 'outline' | 'soft'; onChange: (id: number) => void }) {
  const t = useBrandsT()
  const { countries, getCountryById } = useCountries()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const current = countryId != null ? getCountryById(countryId) : undefined
  const results = useMemo(() => searchCountries(countries, q).slice(0, 80), [countries, q])
  return (
    <div className="flex items-center gap-2">
      <span className="text-row text-ink-2">{label}</span>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn('inline-flex h-11 items-center gap-1 rounded-full px-4 text-row font-semibold', tone === 'soft' ? 'bg-brand-soft text-brand-primary' : 'border border-line bg-white text-ink-1')}
        data-testid="market-country-chip"
      >
        {current ? countryLabel(current.common_name || current.name) : t('marketParts.chooseCountry')}
        <ChevronDown className="h-4 w-4" aria-hidden="true" />
      </button>
      <BottomSheet open={open} onClose={() => { setOpen(false); setQ('') }} ariaLabel={t('marketParts.countrySheetAria')}>
        <div className="px-5 pb-3 pt-1">
          <h2 className="text-title text-ink-1">{t('marketParts.countrySheetTitle')}</h2>
          <div className="relative mt-3">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" aria-hidden="true" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('marketParts.searchCountries')} aria-label={t('marketParts.searchCountriesAria')} className={cn(fieldInput, 'pl-10')} />
          </div>
        </div>
        <ul className="max-h-[calc(var(--sheet-vh,1dvh)*50)] overflow-y-auto px-2 pb-3">
          {results.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => { onChange(c.id); setOpen(false); setQ('') }} className="flex h-12 w-full items-center rounded-[12px] px-3 text-left text-body text-ink-1 active:bg-surface-muted">
                {countryLabel(c.common_name || c.name)}
              </button>
            </li>
          ))}
        </ul>
      </BottomSheet>
    </div>
  )
}

/** "Suggest a brand" (MK3): a short form that reaches the admins only. */
export function SuggestBrandSheet({ open, countryId, onClose }: { open: boolean; countryId: number | null; onClose: () => void }) {
  const t = useBrandsT()
  const addToast = useToastStore((s) => s.addToast)
  const [name, setName] = useState('')
  const [link, setLink] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [missing, setMissing] = useState(false)
  useEffect(() => { if (open) { setName(''); setLink(''); setNote(''); setMissing(false) } }, [open])
  const send = async () => {
    if (!name.trim()) { setMissing(true); return }
    setBusy(true)
    try {
      await suggestBrand(name, link, countryId, note)
      trackMarket('brand_suggest', { country: countryId })
      addToast(t('marketParts.suggestThanks'), 'success')
      onClose()
    } catch (err) {
      logger.error('[Marketplace] suggest failed', err)
      addToast(t('marketParts.suggestFailed'), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <BottomSheet open={open} onClose={onClose} ariaLabel={t('marketParts.suggestAria')}>
      <div className="space-y-3 px-5 pb-3" data-testid="suggest-brand-sheet">
        <h2 className="text-title text-ink-1">{t('marketParts.suggestTitle')}</h2>
        <p className="text-row text-ink-2">{t('marketParts.suggestBody')}</p>
        <input value={name} onChange={(e) => { setName(e.target.value.slice(0, 80)); setMissing(false) }} placeholder={t('marketParts.namePlaceholder')} aria-label={t('marketParts.nameAria')} aria-invalid={missing || undefined} aria-describedby={missing ? 'suggest-brand-name-hint' : undefined} className={fieldInput} data-testid="suggest-brand-name" />
        {missing ? <p id="suggest-brand-name-hint" role="alert" className="-mt-1 text-row text-ink-2">{t('marketParts.nameMissing')}</p> : null}
        <input value={link} onChange={(e) => setLink(e.target.value.slice(0, 300))} placeholder={t('marketParts.linkPlaceholder')} aria-label={t('marketParts.linkAria')} inputMode="url" autoCapitalize="none" className={fieldInput} />
        <input value={note} onChange={(e) => setNote(e.target.value.slice(0, 300))} placeholder={t('marketParts.notePlaceholder')} aria-label={t('marketParts.noteAria')} className={fieldInput} />
        <Button block className="rounded-full" loading={busy} onClick={() => void send()} data-testid="suggest-brand-send">{t('marketParts.send')}</Button>
      </div>
    </BottomSheet>
  )
}
