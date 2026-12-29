/**
 * BrandCard Component
 *
 * Displays a brand in a card format for the directory grid. No activity
 * signal on cards (founder 2026-10-12).
 */

import { OrgLogo } from '@/components/ui/OrgLogo'
import { Link } from 'react-router-dom'
import { Store, ExternalLink, CheckCircle } from 'lucide-react'
import type { Brand } from '@/hooks/useBrands'
import { useEnumsT } from '@/i18n/ns/enums'

interface BrandCardProps {
  brand: Brand
}

const CATEGORIES = new Set(['equipment', 'apparel', 'accessories', 'nutrition', 'technology', 'coaching', 'recruiting', 'media', 'services', 'other'])

export function BrandCard({ brand }: BrandCardProps) {
  const tEnum = useEnumsT()
  return (
    <Link
      to={`/brands/${brand.slug}`}
      className="group block bg-white rounded-xl border border-gray-200 overflow-hidden hover:shadow-lg hover:border-indigo-200 transition-all duration-200"
    >
      {/* Logo Section. The logo is placed over the square, never measured by it: Safari grew the box to fit an h-full child. */}
      <div className="aspect-square bg-gradient-to-br from-gray-50 to-gray-100 flex items-center justify-center p-6 relative">
        {brand.logo_url ? (
          <OrgLogo src={brand.logo_url} alt={brand.name} role="brand" imageSize="avatar-lg" className="absolute inset-6 transition-transform duration-200 group-hover:scale-105" />
        ) : (
          <Store className="w-16 h-16 text-gray-500 group-hover:text-gray-400 transition-colors" />
        )}

        {/* Verified Badge */}
        {brand.is_verified && (
          <div className="absolute top-3 right-3">
            <CheckCircle className="w-5 h-5 text-indigo-500" />
          </div>
        )}
      </div>

      {/* Info Section */}
      <div className="p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h3 className="font-semibold text-gray-900 truncate group-hover:text-indigo-600 transition-colors">
              {brand.name}
            </h3>
            <p className="text-sm text-gray-500 capitalize">
              {CATEGORIES.has(brand.category) ? tEnum(`brandCategory.${brand.category}`) : brand.category}
            </p>
          </div>
          {brand.website_url && (
            <ExternalLink className="w-4 h-4 text-gray-400 flex-shrink-0 mt-1" />
          )}
        </div>

        {brand.bio && (
          <p className="mt-2 text-sm text-gray-600 line-clamp-2">
            {brand.bio}
          </p>
        )}

      </div>
    </Link>
  )
}

export default BrandCard
