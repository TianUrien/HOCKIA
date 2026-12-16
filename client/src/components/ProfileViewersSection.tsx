import { useNavigate } from 'react-router-dom'
import { Eye, TrendingUp, TrendingDown, Users, EyeOff } from 'lucide-react'
import { Avatar, RoleBadge } from '@/components'
import { useProfileViewers } from '@/hooks/useProfileViewers'
import { getTimeAgo } from '@/lib/utils'
import { useProfileT } from '@/i18n/ns/profile'
import { buttonClassName } from '@/components/ui/buttonClasses'

/** The list inside ProfileViewersSheet, which is its surface: no card of its own.
 * `onLeave` runs before a viewer's profile opens, so the sheet that holds the list closes. */
export function ProfileViewersSection({ club = false, onLeave }: { club?: boolean; onLeave?: () => void }) {
  const t = useProfileT()
  const navigate = useNavigate()
  const { viewers, stats, isLoading, failed, refetch } = useProfileViewers()

  if (isLoading) {
    return (
      <div className="px-4 pb-4 pt-2 animate-pulse" role="status" aria-busy="true" aria-label={t(club ? 'profileViewersSection.titleClub' : 'profileViewersSection.title')}>
        <div className="h-5 w-40 bg-gray-200 rounded mb-4" />
        <div className="flex gap-4 mb-6">
          <div className="h-16 flex-1 bg-gray-100 rounded-xl" />
          <div className="h-16 flex-1 bg-gray-100 rounded-xl" />
        </div>
        <div className="space-y-3">
          {[1, 2, 3].map(i => (
            <div key={i} className="flex items-center gap-3">
              <div className="w-10 h-10 bg-gray-200 rounded-full" />
              <div className="flex-1">
                <div className="h-4 w-32 bg-gray-200 rounded mb-1" />
                <div className="h-3 w-24 bg-gray-100 rounded" />
              </div>
            </div>
          ))}
        </div>
      </div>
    )
  }

  const trendPct = stats && stats.previous_total_views > 0
    ? Math.round(((stats.total_views - stats.previous_total_views) / stats.previous_total_views) * 100)
    : null
  const trendUp = trendPct !== null && trendPct >= 0

  const handleViewerClick = (viewer: typeof viewers[0]) => {
    onLeave?.()
    if (viewer.role === 'club') {
      navigate(`/clubs/id/${viewer.viewer_id}`)
    } else if (viewer.role === 'brand') {
      // Prefer canonical slug; otherwise the id-redirect resolves it
      // server-side (no broken-link fallback required).
      navigate(viewer.brand_slug ? `/brands/${viewer.brand_slug}` : `/brands/id/${viewer.viewer_id}`)
    } else if (viewer.role === 'umpire') {
      navigate(`/umpires/id/${viewer.viewer_id}`)
    } else if (viewer.role === 'coach') {
      navigate(`/coaches/id/${viewer.viewer_id}`)
    } else {
      navigate(`/players/id/${viewer.viewer_id}`)
    }
  }

  return (
    <div className="px-4 pb-4 pt-2">
      {/* Header */}
      <div className="flex items-center gap-2">
        <Eye className="w-5 h-5 text-hockia-primary" />
        <h3 className="text-base font-semibold text-gray-900">{t(club ? 'profileViewersSection.titleClub' : 'profileViewersSection.title')}</h3>
      </div>
      <p className="mb-4 mt-0.5 text-secondary text-ink-2">{t('profileViewersSection.period')}</p>

      {/* Stats row */}
      {!failed && stats && (stats.total_views > 0 || stats.anonymous_viewers > 0) && (
        <div className="flex gap-3 mb-5">
          <div className="flex-1 bg-gray-50 rounded-xl p-3">
            <p className="text-xs text-gray-500 mb-0.5">{t('profileViewersSection.totalViews')}</p>
            <div className="flex items-baseline gap-1.5">
              <p className="text-xl font-bold text-gray-900">{stats.total_views}</p>
              {trendPct !== null && (
                <span className={`text-xs font-medium flex items-center gap-0.5 ${trendUp ? 'text-emerald-600' : 'text-ink-2'}`}>
                  {trendUp ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                  {trendUp ? '+' : ''}{trendPct}%
                </span>
              )}
            </div>
          </div>
          <div className="flex-1 bg-gray-50 rounded-xl p-3">
            <p className="text-xs text-gray-500 mb-0.5">{t('profileViewersSection.uniqueViewers')}</p>
            <p className="text-xl font-bold text-gray-900">{stats.unique_viewers}</p>
          </div>
        </div>
      )}

      {failed && (
        <div className="py-6 text-center" role="alert">
          <p className="text-sm text-gray-500">{t('profileViewersSection.errorTitle')}</p>
          <button type="button" onClick={() => void refetch()} className={`${buttonClassName({ variant: 'tonal', size: 'large', radius: 'rounded-full' })} mt-4`}>
            {t('profileViewersSection.retry')}
          </button>
        </div>
      )}

      {/* Never "nobody viewed you": a viewer may browse anonymously, or have
          started to after the notice was sent. With totals above, only the
          names are missing, not the views. */}
      {!failed && viewers.length === 0 && (
        <div className="text-center py-6">
          <Users className="w-10 h-10 text-gray-500 mx-auto mb-2" />
          <p className="text-sm font-medium text-gray-900">{t(stats && stats.total_views > 0 ? 'profileViewersSection.emptyTitleAnonymous' : 'profileViewersSection.emptyTitle')}</p>
          <p className="text-sm text-gray-500 mt-1">{t(club ? 'profileViewersSection.emptyBodyClub' : 'profileViewersSection.emptyBody')}</p>
        </div>
      )}

      {!failed && viewers.length > 0 && (
        <div className="pt-3 border-t border-gray-100">
          <div className="space-y-1">
            {viewers.map((viewer) => {
              const displayName = viewer.full_name ?? (viewer.role === 'brand' ? t('profileViewersSection.brandFallback') : '')
              const initials = viewer.full_name
                ? viewer.full_name.split(' ').map(n => n[0]).filter(Boolean).join('').slice(0, 2)
                : '?'
              return (
              <button
                key={viewer.viewer_id}
                type="button"
                onClick={() => handleViewerClick(viewer)}
                className="flex items-center gap-3 -mx-2 w-[calc(100%+1rem)] px-2 py-2.5 rounded-xl hover:bg-gray-50 active:bg-gray-100 transition-colors text-left"
              >
                <Avatar
                  src={viewer.avatar_url}
                  alt={displayName}
                  initials={initials}
                  size="sm"
                  role={viewer.role}
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-gray-900 text-sm truncate">{displayName}</span>
                    <RoleBadge role={viewer.role as 'player' | 'coach' | 'club' | 'brand' | 'umpire'} />
                  </div>
                  <p className="text-xs text-gray-500 truncate">
                    {[
                      viewer.base_location,
                      viewer.view_count > 1 ? t('profileViewersSection.viewCount', { count: viewer.view_count }) : null,
                    ].filter(Boolean).join(', ')}
                  </p>
                </div>
                <span className="text-xs text-gray-400 whitespace-nowrap flex-shrink-0">
                  {getTimeAgo(viewer.viewed_at, true)}
                </span>
              </button>
              )
            })}
          </div>

          {stats && stats.anonymous_viewers > 0 && (
            <div className="flex items-center gap-1.5 mt-3 pt-3 border-t border-gray-100">
              <EyeOff className="w-3.5 h-3.5 text-gray-400" />
              <p className="text-xs text-gray-400">
                {t('profileViewersSection.anonymous', { count: stats.anonymous_viewers })}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
