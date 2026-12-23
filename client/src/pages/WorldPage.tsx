import { useEffect, useMemo, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { WorldClubRow, WorldFlag, WorldGroup, WorldLoadError, WorldMessage, WorldRow, WorldScreen, WorldSkeleton } from '@/components/world/WorldUi'
import { useWorldBack } from '@/components/world/worldNav'
import { SearchClearButton } from '@/components/ui/SearchClearButton'
import { useKeptState } from '@/hooks/useKeptState'
import { useKeyboardInset } from '@/hooks/useKeyboardInset'
import { useScrollRestore } from '@/hooks/useScrollRestore'
import { currentLanguage } from '@/i18n'
import { countryLabel } from '@/i18n/countryNames'
import { useWorldT } from '@/i18n/ns/world'
import { useAuthStore } from '@/lib/auth'
import { logger } from '@/lib/logger'
import { qk } from '@/lib/queryKeys'
import { byName, fetchWorldCountries, searchWorldClubs, type WorldCountry } from '@/lib/worldDirectory'

const plain = (value: string) => value.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

/**
 * World: every country with clubs or leagues (Figma 34 World · redesign, frames
 * 1 to 3 and 8 to 10). The member's own country first, then A to Z by the name
 * in the app's language; countries without clubs go last.
 */
export default function WorldPage() {
  const t = useWorldT()
  const language = currentLanguage()
  const location = useLocation()
  const user = useAuthStore((s) => s.user)
  const profile = useAuthStore((s) => s.profile)
  const { back } = useWorldBack(user ? '/home' : '/')
  // Kept per visit: Back from a result returns to the results, a new visit starts empty.
  const [query, setQuery] = useKeptState(`world-search:${location.key}`, '')
  const [typed, setTyped] = useState(query)
  const [focused, setFocused] = useState(false)
  const { inset } = useKeyboardInset(focused)

  const countries = useQuery({ queryKey: qk.worldCountries(), queryFn: fetchWorldCountries, staleTime: 5 * 60_000 })
  const term = query.trim()
  const searching = term.length > 0
  useScrollRestore(!countries.isPending)

  useEffect(() => { document.title = t('worldPage.documentTitle') }, [t])
  useEffect(() => { if (countries.error) logger.error('[WorldPage] countries failed', countries.error) }, [countries.error])

  // The club search asks the server: wait for a pause in the typing.
  useEffect(() => {
    const timer = setTimeout(() => setTyped(term), 300)
    return () => clearTimeout(timer)
  }, [term])
  const asksClubs = typed.length >= 2 && term.length >= 2
  const clubs = useQuery({ queryKey: qk.worldClubSearch(user?.id ?? null, typed), queryFn: () => searchWorldClubs(typed), enabled: asksClubs })
  useEffect(() => { if (clubs.error) logger.error('[WorldPage] club search failed', clubs.error) }, [clubs.error])

  const named = useMemo(
    () => (countries.data ?? []).map((c) => ({ ...c, english: c.name, name: countryLabel(c.name) })).sort(byName(language)),
    [countries.data, language],
  )
  const meta = (c: WorldCountry) => {
    const parts = [c.clubs > 0 && t('worldPage.clubCount', { count: c.clubs }), c.leagues > 0 && t('worldPage.leagueCount', { count: c.leagues })].filter(Boolean) as string[]
    return parts.length === 2 ? t('worldPage.pair', { first: parts[0], second: parts[1] }) : parts[0] ?? null
  }
  const title = t('worldPage.title')
  const row = (c: WorldCountry) => (
    <WorldRow key={c.id} to={`/world/${c.code.toLowerCase()}`} fromLabel={title} leading={<WorldFlag code={c.code} emoji={c.flag} />} title={c.name} meta={meta(c)} />
  )

  const change = (value: string) => {
    if (!searching && value.trim()) window.scrollTo({ top: 0, behavior: 'instant' })
    setQuery(value)
  }

  const results = () => {
    const q = plain(term)
    const found = named.filter((c) => plain(c.name).includes(q) || plain(c.english).includes(q))
    const clubHits = asksClubs ? clubs.data ?? [] : []
    const waiting = term.length >= 2 && (typed !== term || clubs.isFetching)
    if (found.length === 0 && clubHits.length === 0) {
      if (waiting) return <WorldSkeleton rows={3} />
      if (clubs.isError && asksClubs) return <WorldLoadError onRetry={() => void clubs.refetch()} />
      return <WorldMessage title={t('worldPage.noResults')} body={t('worldPage.noResultsHint')} />
    }
    return (
      <>
        {found.length > 0 && <WorldGroup label={t('worldPage.countries')}>{found.map(row)}</WorldGroup>}
        {clubHits.length > 0 && (
          <WorldGroup label={t('worldPage.clubs')}>
            {clubHits.map((club) => <WorldClubRow key={club.id} club={club} meta={countryLabel(club.countryName)} fromLabel={title} />)}
          </WorldGroup>
        )}
        {clubs.isError && asksClubs && !waiting && <WorldLoadError onRetry={() => void clubs.refetch()} />}
      </>
    )
  }

  const list = () => {
    const own = profile?.nationality_country_id ?? profile?.base_country_id
    const mine = own ? named.find((c) => c.id === own) : undefined
    const withClubs = named.filter((c) => c.clubs > 0)
    const leaguesOnly = named.filter((c) => c.clubs === 0)
    if (named.length === 0) return <WorldMessage title={t('worldPage.noCountries')} />
    return (
      <>
        {mine && <WorldGroup label={t('worldPage.yourCountry')}>{row(mine)}</WorldGroup>}
        {withClubs.length > 0 && <WorldGroup label={t('worldPage.allCountries')} columns>{withClubs.map(row)}</WorldGroup>}
        {leaguesOnly.length > 0 && <WorldGroup label={t('worldPage.leaguesOnly')} note={t('worldPage.leaguesOnlyNote')} columns>{leaguesOnly.map(row)}</WorldGroup>}
      </>
    )
  }

  return (
    <WorldScreen title={title} subtitle={t('worldPage.subtitle')} compact={searching} onBack={back}>
      {countries.isError ? <WorldLoadError onRetry={() => void countries.refetch()} /> : (
        <>
          <form role="search" className="relative" onSubmit={(e) => { e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur() }}>
            <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-2" strokeWidth={1.75} aria-hidden="true" />
            <input
              type="search"
              data-keyboard-shortcut="search"
              aria-label={t('worldPage.search')}
              placeholder={t('worldPage.search')}
              value={query}
              onChange={(e) => change(e.target.value)}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              className="h-12 w-full rounded-[16px] bg-white pl-[46px] pr-11 placeholder-shown:pr-3 text-[17px] text-ink-1 placeholder:text-ink-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-primary"
              autoComplete="off"
              enterKeyHint="search"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
            />
            <SearchClearButton value={query} onClear={() => change('')} />
          </form>
          {/* The keyboard lies over the page: the same height of room lets the last result scroll above it. */}
          <div className="pt-4" style={inset > 0 ? { paddingBottom: inset } : undefined}>
            {countries.isPending ? <WorldSkeleton /> : searching ? results() : list()}
          </div>
        </>
      )}
    </WorldScreen>
  )
}
