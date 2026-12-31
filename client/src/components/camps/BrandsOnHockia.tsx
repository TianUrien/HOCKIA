import { useState } from 'react'
import { Link } from 'react-router-dom'
import { BrandCard } from '@/components/brands'
import { BrandCardSkeleton } from '@/components/Skeleton'
import { ItemMenuSheet, MarketRow } from '@/components/marketplace/MarketParts'
import { useBrands } from '@/hooks/useBrands'
import { useMarketplace, useOpenMarketItem } from '@/hooks/useMarketplace'
import type { MarketItem } from '@/lib/marketplace'
import { useBrandsT } from '@/i18n/ns/brands'

const SHOWN = 6

/** The end of Camps & brands: the brands, then the products, that Community › Brands has, and the way there. */
export function BrandsOnHockia() {
  const t = useBrandsT()
  const { brands, isLoading } = useBrands({ limit: SHOWN })
  const { data: items } = useMarketplace(null)
  const openItem = useOpenMarketItem('marketplace')
  const [gone, setGone] = useState<string[]>([])
  const [menuFor, setMenuFor] = useState<MarketItem | null>(null)
  const products = (items ?? []).filter((i) => i.kind === 'product' && !gone.includes(i.id) && !gone.includes(i.brand_id)).slice(0, 3)
  if (!isLoading && brands.length === 0 && products.length === 0) return null
  return (
    <section className="px-4 py-5" aria-label={t('camps.brandsTitle')} data-testid="brands-on-hockia">
      <h2 className="text-title text-ink-1">{t('camps.brandsTitle')}</h2>
      <div className="mt-3 grid grid-cols-2 gap-4">
        {isLoading && brands.length === 0 ? [0, 1].map((i) => <BrandCardSkeleton key={i} />) : brands.map((b) => <BrandCard key={b.id} brand={b} />)}
      </div>
      {products.length > 0 ? (
        <div className="mt-4 space-y-3">
          {products.map((it) => <MarketRow key={it.id} item={it} surface="marketplace" onOpen={() => void openItem(it)} onMenu={() => setMenuFor(it)} />)}
        </div>
      ) : null}
      <Link to="/community/brands" className="mt-4 flex h-11 items-center justify-center rounded-full bg-brand-soft text-row font-semibold text-brand-text" data-testid="see-all-brands">{t('camps.seeAllBrands')}</Link>
      <ItemMenuSheet item={menuFor} surface="marketplace" onClose={() => setMenuFor(null)} onRemoved={(it, brand) => setGone((g) => [...g, brand ? it.brand_id : it.id])} />
    </section>
  )
}
