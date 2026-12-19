import { useEffect } from 'react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { WorldClubRow, WorldGroup, WorldLoadError, WorldMessage, WorldScreen, WorldSkeleton } from '@/components/world/WorldUi'
import { useWorldBack } from '@/components/world/worldNav'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { buttonClassName } from '@/components/ui/buttonClasses'
import { useKeptState } from '@/hooks/useKeptState'
import { useScrollRestore } from '@/hooks/useScrollRestore'
import { currentLanguage } from '@/i18n'
import { countryLabel } from '@/i18n/countryNames'
import { useWorldT } from '@/i18n/ns/world'
import { useAuthStore } from '@/lib/auth'
import { logger } from '@/lib/logger'
import { qk } from '@/lib/queryKeys'
import { countTeams, fetchWorldLeague, memberCategory, splitClubs, type WorldCategory } from '@/lib/worldDirectory'

/**
 * A league and its clubs (Figma 34, frames 6 and 11). Women and Men only when
 * the league has both; it opens on the member's own category.
 */
export default function WorldLeaguePage() {
  const { countrySlug = '', leagueId = '' } = useParams<{ countrySlug: string; leagueId: string }>()
  const t = useWorldT()
  const location = useLocation()
  const [params] = useSearchParams()
  const viewer = useAuthStore((s) => s.user?.id ?? null)
  const profile = useAuthStore((s) => s.profile)
  // What the member tapped here; it survives Back from a club.
  const [tapped, setTapped] = useKeptState<WorldCategory | null>(`world-league:${location.key}`, null)
  const id = /^\d{1,9}$/.test(leagueId) ? Number(leagueId) : null

  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: qk.worldLeague(viewer, leagueId),
    queryFn: () => (id === null ? Promise.resolve(null) : fetchWorldLeague(id, viewer !== null)),
  })
  const country = data?.country ? countryLabel(data.country.name) : null
  // Two leagues of a country can share a name (Premier League): say where each one is.
  const place = country && data?.region ? t('worldLeague.place', { region: data.region, country }) : country
  const { label, back } = useWorldBack(`/world/${(data?.country?.code ?? countrySlug).toLowerCase()}`, country)
  useScrollRestore(!isPending)
  useEffect(() => { if (error) logger.error('[WorldLeaguePage] failed', error) }, [error])
  useEffect(() => { if (data) document.title = t('worldLeague.documentTitle', { league: data.name, country: place ?? t('worldPage.title') }) }, [t, data, place])

  const screen = { backLabel: label, onBack: back }
  if (isPending) return <WorldScreen {...screen}><WorldSkeleton heading /></WorldScreen>
  if (isError) return <WorldScreen {...screen}><WorldLoadError onRetry={() => void refetch()} /></WorldScreen>
  if (!data) {
    return (
      <WorldScreen {...screen}>
        <WorldMessage title={t('worldLeague.notFound')} body={t('worldLeague.notFoundBody')}>
          <Link to="/world" className={buttonClassName({ variant: 'ink' })}>{t('country.goToWorld')}</Link>
        </WorldMessage>
      </WorldScreen>
    )
  }

  const teams = countTeams(data.clubs, data.id)
  const both = teams.women > 0 && teams.men > 0
  const asked = params.get('gender')
  const category: WorldCategory = both
    ? tapped ?? (asked === 'men' || asked === 'women' ? asked : memberCategory(profile) ?? 'women')
    : teams.men > 0 ? 'men' : 'women'
  const shown = data.clubs.filter((c) => (category === 'men' ? c.menLeagueId : c.womenLeagueId) === data.id)
  const { onHockia, others } = splitClubs(shown, currentLanguage())
  const labelled = onHockia.length > 0
  const only = both || shown.length === 0 ? null : t(category === 'men' ? 'worldPage.menTeams' : 'worldPage.womenTeams', { count: shown.length })

  return (
    <WorldScreen {...screen} title={data.name} subtitle={[place, only].filter((line): line is string => line !== null)}>
      {both && (
        <SegmentedControl<WorldCategory>
          ariaLabel={t('worldLeague.categoryLabel')}
          options={[{ value: 'women', label: t('worldPage.women') }, { value: 'men', label: t('worldPage.men') }]}
          value={category}
          ground="muted"
          onChange={setTapped}
          className="mb-4"
        />
      )}
      {shown.length === 0 && <WorldMessage title={t('worldPage.noClubsListed')} />}
      <div key={category}>
        {labelled && <WorldGroup label={t('worldPage.onHockia')}>{onHockia.map((c) => <WorldClubRow key={c.id} club={c} fromLabel={data.name} />)}</WorldGroup>}
        {others.length > 0 && <WorldGroup label={labelled ? t('worldPage.moreClubs') : null}>{others.map((c) => <WorldClubRow key={c.id} club={c} fromLabel={data.name} />)}</WorldGroup>}
      </div>
    </WorldScreen>
  )
}
