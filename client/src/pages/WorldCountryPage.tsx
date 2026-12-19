import { useEffect } from 'react'
import { Link, Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { WorldClubRow, WorldFlag, WorldGroup, WorldLoadError, WorldMessage, WorldRow, WorldScreen, WorldSkeleton } from '@/components/world/WorldUi'
import { useWorldBack } from '@/components/world/worldNav'
import { savedScroll, useScrollRestore } from '@/hooks/useScrollRestore'
import { currentLanguage } from '@/i18n'
import { countryLabel } from '@/i18n/countryNames'
import { useWorldT } from '@/i18n/ns/world'
import { useAuthStore } from '@/lib/auth'
import { logger } from '@/lib/logger'
import { qk } from '@/lib/queryKeys'
import { buttonClassName } from '@/components/ui/buttonClasses'
import { byName, fetchWorldCountry, legacyWorldTarget, splitClubs, worldLeaguePath, type WorldCountryDetail, type WorldLeague } from '@/lib/worldDirectory'

/**
 * A country (Figma 34, frames 4, 5 and 13): its leagues, under their region
 * when it has regions, then the clubs that are in none of them. With no
 * leagues the clubs are the whole screen.
 */
export default function WorldCountryPage() {
  const { countrySlug = '' } = useParams<{ countrySlug: string }>()
  const t = useWorldT()
  const location = useLocation()
  const [params] = useSearchParams()
  const region = params.get('region')
  const viewer = useAuthStore((s) => s.user?.id ?? null)
  const { label, back } = useWorldBack('/world', t('worldPage.title'))
  const legacy = legacyWorldTarget(countrySlug.toLowerCase(), undefined, location.search)

  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: qk.worldCountry(viewer, countrySlug.toLowerCase()),
    queryFn: () => fetchWorldCountry(countrySlug, viewer !== null),
    enabled: !legacy,
  })
  useScrollRestore(!isPending)
  useEffect(() => { if (error) logger.error('[WorldCountryPage] failed', error) }, [error])

  const name = data?.kind === 'country' ? countryLabel(data.country.name) : data?.kind === 'empty' ? countryLabel(data.name) : null
  useEffect(() => {
    // Before the country arrives, the address may already name it (/world/argentina); a code does not.
    if (!name && /^[a-z]{2}(-[a-z]{2,3})?$/i.test(countrySlug)) return
    const fromSlug = countrySlug.replace(/-/g, ' ').replace(/\b\p{L}/gu, (c) => c.toUpperCase())
    document.title = t('country.documentTitle', { country: name ?? fromSlug })
  }, [t, name, countrySlug])

  // A region's old address opens the country at that region. Coming back to it
  // keeps the place the member left instead.
  const ready = data?.kind === 'country'
  useEffect(() => {
    if (!ready || !region || savedScroll(location.key) > 0) return
    document.getElementById(`region-${region}`)?.scrollIntoView({ behavior: 'instant', block: 'start' })
  }, [ready, region, location.key])

  if (legacy) return <Navigate to={legacy} replace />
  if (data?.kind === 'redirect') return <Navigate to={`/world/${data.code}${location.search}`} replace state={location.state} />

  const screen = { backLabel: label, onBack: back }
  if (isPending) return <WorldScreen {...screen}><WorldSkeleton heading /></WorldScreen>
  if (isError) return <WorldScreen {...screen}><WorldLoadError onRetry={() => void refetch()} /></WorldScreen>
  if (data.kind !== 'country') {
    const empty = data.kind === 'empty'
    return (
      <WorldScreen {...screen}>
        <WorldMessage
          title={empty ? t('country.notInDirectoryTitle', { country: name }) : t('country.notFound')}
          body={empty ? t('country.notInDirectoryBody') : t('country.notFoundBody', { slug: countrySlug })}
        >
          <Link to="/world" className={buttonClassName({ variant: 'ink' })}>{t('country.goToWorld')}</Link>
        </WorldMessage>
      </WorldScreen>
    )
  }

  const { country } = data
  const counts = [country.clubs > 0 && t('worldPage.clubCount', { count: country.clubs }), country.leagues > 0 && t('worldPage.leagueCount', { count: country.leagues })].filter(Boolean) as string[]
  return (
    <WorldScreen
      {...screen}
      title={name ?? country.name}
      flag={<WorldFlag code={country.code} emoji={country.flag} />}
      subtitle={counts.length === 2 ? t('worldPage.pair', { first: counts[0], second: counts[1] }) : counts[0]}
    >
      <div><CountryLists data={data} name={name ?? country.name} /></div>
    </WorldScreen>
  )
}

function CountryLists({ data, name }: { data: WorldCountryDetail; name: string }) {
  const t = useWorldT()
  const { country, regions, leagues, unplaced } = data
  const { onHockia, others } = splitClubs(unplaced, currentLanguage())

  if (leagues.length === 0) {
    // No clubs on Hockia: one list, no labels.
    const labelled = onHockia.length > 0
    return (
      <>
        {labelled && <WorldGroup label={t('worldPage.onHockia')}>{onHockia.map((c) => <WorldClubRow key={c.id} club={c} fromLabel={name} />)}</WorldGroup>}
        {others.length > 0 && <WorldGroup label={labelled ? t('worldPage.moreClubs') : null}>{others.map((c) => <WorldClubRow key={c.id} club={c} fromLabel={name} />)}</WorldGroup>}
      </>
    )
  }

  const row = (league: WorldLeague) => {
    const teams = [league.women > 0 && t('worldPage.womenTeams', { count: league.women }), league.men > 0 && t('worldPage.menTeams', { count: league.men })].filter(Boolean) as string[]
    return (
      <WorldRow
        key={league.id}
        to={teams.length > 0 ? worldLeaguePath(country.code, league.id) : undefined}
        fromLabel={name}
        title={league.name}
        meta={teams.length === 2 ? t('worldPage.pair', { first: teams[0], second: teams[1] }) : teams[0] ?? t('worldPage.noClubsListed')}
      />
    )
  }
  const sections = [...regions].sort(byName(currentLanguage())).map((r) => ({ region: r, leagues: leagues.filter((l) => l.provinceId === r.id) })).filter((s) => s.leagues.length > 0)
  const regional = new Set(sections.flatMap((s) => s.leagues.map((l) => l.id)))
  const national = leagues.filter((l) => !regional.has(l.id))
  return (
    <>
      {national.length > 0 && <WorldGroup label={sections.length > 0 ? t('country.national') : null}>{national.map(row)}</WorldGroup>}
      {sections.map((s) => <WorldGroup key={s.region.id} id={`region-${s.region.slug}`} label={s.region.name}>{s.leagues.map(row)}</WorldGroup>)}
      {unplaced.length > 0 && (
        <WorldGroup label={t('worldPage.moreClubs')}>{[...onHockia, ...others].map((c) => <WorldClubRow key={c.id} club={c} fromLabel={name} />)}</WorldGroup>
      )}
    </>
  )
}
