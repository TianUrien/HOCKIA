/**
 * CommunityPage
 *
 * Container page for the Community section with two tabs:
 * - Members: Unified directory of players, coaches, clubs, umpires,
 *   and brands. (Brands re-introduced as a role filter in the May 2026
 *   QA pass; /marketplace still exists for the products + featured-
 *   brand surface, but the directory filter view lives here.)
 * - Questions: Q&A for sharing knowledge
 *
 * The May 2026 layout pass moved the search bar and quick filters
 * ABOVE the Top Community Members carousel so they're a primary
 * action. Filter state is owned here (lifted out of PeopleListView)
 * so the carousel can react to narrowing and the search/drawer can
 * sit above it cleanly.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { SearchClearButton } from '@/components/ui/SearchClearButton'
import { useParams, useNavigate, useSearchParams, useLocation } from 'react-router-dom'
import { Search, SlidersHorizontal, Loader2, X, ChevronDown } from 'lucide-react'
import { Header } from '@/components'
import { useHideOnScroll } from '@/hooks/useHideOnScroll'
import { usePassedTop } from '@/hooks/usePassedTop'
import { quietFocus } from '@/lib/quietFocus'
import { CompactBar, FiltersButton } from '@/components/nav/CompactBar'
import { DrawerAvatarButton } from '@/components/nav/NavDrawer'
import { PullToRefresh } from '@/components/PullToRefresh'
import {
  CommunitySegments,
  PeopleListView,
  QuestionsListView,
} from '@/components/community'
import { CommunityFiltersDrawer } from '@/components/community/CommunityFiltersDrawer'
import {
  useCommunityFiltersState,
  pathWithSearch,
  roleToPath,
  type SortOption,
} from '@/components/community/communityFilters'
import type { CommunityTab } from '@/components/community'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useAuthStore } from '@/lib/auth'
import { useCountries } from '@/hooks/useCountries'
import { getActiveFilterChips } from '@/lib/communityActiveFilters'
import { isRecruitingViewer, recruitingScopedRole } from '@/lib/recruiterAccess'
import { readScopeHint, readScopeLine, writeScopeHint, writeScopeLine } from '@/lib/communityScopeHint'
import { useActiveRecruitingTargetRole, useHasActiveRecruitingScope, useRecruitingContext, useRecruitingViewKind } from '@/hooks/useRecruitingContext'
import { scopeBannerLine, scopeFilters } from '@/lib/recruitingScopeFilters'
import { RankedForControl } from '@/components/recruiting/RankedForControl'
import { ClubViewPlayersHeader } from '@/components/community/ClubViewPlayersHeader'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { BrandOffersSection } from '@/components/offers/OffersWhereYouLive'
import { Trans } from 'react-i18next'
import { useCommunityT } from '@/i18n/ns/community'
import { formatNumber } from '@/i18n/format'

const VALID_TABS: CommunityTab[] = ['all', 'players', 'coaches', 'clubs', 'umpires', 'brands', 'questions']

/** The search hint follows the tab (Brands said "players, coaches, clubs"; device lab 2026-10-27). */
// Catalog keys page.searchHint.<tab> (tabs listed here) and page.tabTitle.<tab>, translated at render.
const SEARCH_HINT_TABS: readonly CommunityTab[] = ['players', 'coaches', 'clubs', 'umpires', 'brands']

const ROLE_FILTER_BY_TAB: Record<Exclude<CommunityTab, 'questions' | 'all'>, 'player' | 'coach' | 'club' | 'umpire' | 'brand'> = {
  players: 'player',
  coaches: 'coach',
  clubs: 'club',
  umpires: 'umpire',
  brands: 'brand',
}

export default function CommunityPage() {
  const t = useCommunityT()
  const { tab } = useParams<{ tab?: string }>()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const [refreshKey, setRefreshKey] = useState(0)
  // Viewer role drives the lane order on the All tab (Slice B+):
  // a player wants to see "Featured clubs" first because that's
  // actionable for them; a club wants "Featured players" first
  // because that's their recruitment surface. The viewer's own role
  // goes LAST in their stack — they've already seen themselves.
  const { profile: viewerProfile, loading: authLoading } = useAuthStore()
  // Evidence sort + "Enough evidence+" are recruiter tools: clubs and coaches
  // who recruit for a team only (founder 2026-09-26).
  const canUseEvidence = isRecruitingViewer(viewerProfile)
  // The sought ROLE of the active scope ('player' | 'coach' | null),
  // server-derived from the linked opportunity's opportunity_type. This is
  // the primary axis for reshaping Community: a coach-scope should surface
  // COACHES, a player-scope should surface PLAYERS.
  // Players tab ranks by PLAYER roles only, Coaches tab by COACH roles only
  // (founder ruling 2026-09-27, round 6): each tab reads its own kind's
  // context without clearing the other's. Other tabs read the stored one.
  useRecruitingViewKind(tab === 'players' ? 'player' : tab === 'coaches' ? 'coach' : null)
  const activeRecruitingRole = useActiveRecruitingTargetRole()
  // Recruiter = club, or coach who recruits for a team (founder ruling
  // 2026-09-25). A coach looking for a role is a candidate: no scope
  // reshaping, no context-fit ranking, no Recruiter Match hint — the page
  // behaves exactly as it does for a player.
  const isRecruiterViewer = isRecruitingViewer(viewerProfile)
  // A scope "reshapes" Community only when: viewer is a recruiter, a scope
  // is active, AND it carries a role we can filter on. (target_role is only
  // 'player' or 'coach' today; category-only/custom scopes don't hard-filter
  // by role.)
  const hasActiveScope = useHasActiveRecruitingScope()
  const { active: activeScopeRow, pending: scopePending = false, loading: scopeLoading, error: scopeError } = useRecruitingContext()
  const knownScopedRole = recruitingScopedRole(viewerProfile, activeRecruitingRole, hasActiveScope)
  // Until the context is read, the page stands in the layout it had last time,
  // so nothing swaps when the answer comes (design review 2026-12-17).
  const hintTab = tab ?? 'all'
  const viewerId = viewerProfile?.id ?? null
  const scopeHint = useMemo(() => (scopePending ? readScopeHint(viewerId, hintTab) : null), [scopePending, viewerId, hintTab])
  const scopedRole = scopePending ? (scopeHint === 'player' || scopeHint === 'coach' ? scopeHint : null) : knownScopedRole
  useEffect(() => {
    if (!viewerId || !isRecruiterViewer || scopePending || scopeLoading || scopeError) return
    writeScopeHint(viewerId, hintTab, knownScopedRole ?? 'none')
  }, [viewerId, isRecruiterViewer, scopePending, scopeLoading, scopeError, hintTab, knownScopedRole])
  // "Show everyone" escape — the recruiter can widen past the auto role
  // filter without clearing the scope (Fit ranking + category still apply).
  // Reset whenever the scoped role changes so a new scope re-focuses.
  const [showEveryone, setShowEveryone] = useState(false)
  useEffect(() => { setShowEveryone(false) }, [scopedRole])
  // The scope is actively reshaping the page (role filter applied) when a
  // scopedRole exists and the user hasn't widened to everyone.
  // Landing straight on a role tab that differs from the scope's role (e.g.
  // Role posted → "Find coaches" while a player scope is active) escapes the
  // scope in the SAME render. Waiting for the escape effect below left one
  // render pinned to the scope's role, which fired a fetch for the wrong role.
  const tabEscapesScope = (() => {
    if (scopedRole === null || tab === undefined) return false
    const tabRole = (ROLE_FILTER_BY_TAB as Record<string, string | undefined>)[tab]
    return tabRole !== undefined && tabRole !== scopedRole
  })()
  const scopeReshaping = scopedRole !== null && !showEveryone && !tabEscapesScope

  // Scroll restoration between Members ↔ Questions toggle (and across
  // role chips). React Router's default scrolls to top on route change;
  // we save per-pathname and restore so the user keeps their place.
  const scrollMemoRef = useRef<Map<string, number>>(new Map())
  const currentPathnameRef = useRef(location.pathname)
  useEffect(() => {
    currentPathnameRef.current = location.pathname
  }, [location.pathname])
  useEffect(() => {
    const onScroll = () => {
      scrollMemoRef.current.set(currentPathnameRef.current, window.scrollY)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  useEffect(() => {
    const saved = scrollMemoRef.current.get(location.pathname)
    if (saved !== undefined) {
      // rAF so the content for the new pathname has rendered enough to
      // accept the scrollY. Fallback to a 200ms settle pass for async
      // content like PeopleListView's fetch. behavior: 'instant'
      // overrides the global `scroll-smooth` CSS so tab switches don't
      // visibly animate the restore.
      requestAnimationFrame(() => window.scrollTo({ top: saved, left: 0, behavior: 'instant' }))
      const t = window.setTimeout(() => window.scrollTo({ top: saved, left: 0, behavior: 'instant' }), 200)
      return () => window.clearTimeout(t)
    }
  }, [location.pathname])
  const [totalCount, setTotalCount] = useState<number | null>(null)
  const [filteredCount, setFilteredCount] = useState<number | null>(null)
  const [videoCount, setVideoCount] = useState<number | null>(null)
  const [euCount, setEuCount] = useState<number | null>(null)
  const [searchLoading] = useState(false)

  // Determine active tab from URL param — default to 'all' (open ecosystem view)
  const activeTab: CommunityTab =
    tab && VALID_TABS.includes(tab as CommunityTab)
      ? (tab as CommunityTab)
      : 'all'
  // Tabs a recruiting context ranks (it never applies to brands, umpires or clubs).
  const contextTab = activeTab === 'all' || activeTab === 'players' || activeTab === 'coaches'
  // A new tab starts with no count, so the old tab's number never shows under the new title.
  useEffect(() => {
    setTotalCount(null)
    setFilteredCount(null)
  }, [activeTab])
  // The grid cross-fades when the segment or a refresh swaps it, never when
  // the tab opens: on a tab switch the fade washed the cards out (design
  // review of PR 834). Compared with the key the page opened on, so a
  // re-render never adds the class to the grid already on screen.
  const openedOn = useRef(`${activeTab}-${refreshKey}`)
  const swapFade = `${activeTab}-${refreshKey}` !== openedOn.current ? 'animate-fade-in' : undefined

  // Unknown /community/<garbage> redirects to /community instead of
  // silently rendering the All grid under a stale URL. QA flagged
  // /community/foobar → still 'All' grid + wrong URL.
  useEffect(() => {
    if (tab && !VALID_TABS.includes(tab as CommunityTab)) {
      navigate('/community', { replace: true })
    }
  }, [tab, navigate])

  const tabTitle = t(`page.tabTitle.${activeTab}`)
  useDocumentTitle(tabTitle)

  const isMembers = activeTab !== 'questions'

  // Map the chip tab id → role filter for both the PeopleListView and
  // the carousel. 'all' → undefined: the grid loads every role; the
  // carousel returns top across non-brand roles.
  const chipRoleFilter: 'player' | 'coach' | 'club' | 'umpire' | 'brand' | undefined =
    isMembers && activeTab !== 'all' ? ROLE_FILTER_BY_TAB[activeTab as keyof typeof ROLE_FILTER_BY_TAB] : undefined
  // When a scope is actively reshaping the page, the sought role becomes a
  // HARD filter on both the carousel and All Members — overriding the chip
  // default — so a coach-scope shows coaches, a player-scope shows players.
  // "Show everyone" clears this back to the chip-driven filter.
  const memberRoleFilter: 'player' | 'coach' | 'club' | 'umpire' | 'brand' | undefined =
    scopeReshaping ? scopedRole! : chipRoleFilter

  // Club view (Figma D1.17 352:995): phone, a club or a coach who recruits,
  // players listed → "Players · Best fit", the Ranked for pill, fit chips and
  // cards that open the full profile. Club v2 is phone-only; desktop stays v1.
  const isPhone = useMediaQuery('(max-width: 1023px)')
  const clubView = isPhone && isRecruiterViewer && isMembers && memberRoleFilter === 'player'
  // First visit on this phone: not known yet which layout it will be. The
  // frame is the club view's (the usual answer), with a shape for its title.
  const layoutUnknown = isPhone && scopePending && scopeHint === null && activeTab === 'all'
  const clubLayout = clubView || layoutUnknown

  // Lifted filter state. searchQuery is seeded from the URL ?q= param
  // on first mount via the hook's initial value; the sync effects
  // below keep them aligned afterwards.
  const filtersState = useCommunityFiltersState(memberRoleFilter, searchParams.get('q') ?? '')
  const { searchQuery, setSearchQuery, filters, updateFilter, clearFilters, isNarrowed, sort, setSort, showFilters, setShowFilters, setApplyContextFit } = filtersState
  const { countries } = useCountries()
  const scopeLine = scopedRole && !scopePending ? scopeBannerLine(scopeFilters(activeScopeRow, countries), scopedRole) : null
  // A search looks past the scope's team and region (PeopleListView), so the banner stops naming them.
  const shownScopeLine = scopedRole && scopeLine && searchQuery.trim() ? scopeBannerLine(scopeFilters(null, countries), scopedRole) : scopeLine
  useEffect(() => { if (viewerId && scopeLine) writeScopeLine(viewerId, hintTab, scopeLine) }, [viewerId, hintTab, scopeLine])
  const pendingScopeLine = useMemo(() => (scopePending ? readScopeLine(viewerId, hintTab) : null), [scopePending, viewerId, hintTab])
  // A player scope that narrows the grid (team / region): the heading counts
  // the scoped result, not the role total (16 Oct 2026).
  const scopeNarrows = (() => {
    if (!scopeReshaping || scopedRole !== 'player') return false
    const f = scopeFilters(activeScopeRow, countries)
    return f.categories.length > 0 || f.countryIds.length > 0 || !!f.location
  })()
  // A name typed on All is looked for in every role: the scope only says who
  // to show first, and it comes back when the search is cleared.
  const widenedForSearch = useRef(false)
  const searchEmpty = searchQuery.trim() === ''
  useEffect(() => {
    if (searchEmpty) {
      if (widenedForSearch.current) setShowEveryone(false)
      widenedForSearch.current = false
    } else if (scopedRole && activeTab === 'all') {
      setShowEveryone((on) => { if (!on) widenedForSearch.current = true; return true })
    }
  }, [searchEmpty, scopedRole, activeTab])
  // "Search everyone", when a search finds nobody: drops what still narrows
  // the list besides the words.
  const roleFromScope = scopeReshaping && activeTab === 'all'
  const searchEveryone = filtersState.hasActiveFilters || roleFromScope ? () => {
    filtersState.clearFiltersKeepSearch()
    if (roleFromScope) { widenedForSearch.current = true; setShowEveryone(true) }
  } : undefined
  // Removable active-filter chips shown below the search bar; its length is also
  // the "Filters · N" badge count. Role is intentionally excluded (the chip row
  // already shows it). Rebuilt each render so onRemove closes over current state.
  const activeFilterChips = getActiveFilterChips(filters, countries, updateFilter, { canUseEvidence })

  // Auto-apply context-fit ranking whenever a scope is active (the opt-in
  // "Best matches first" toggle is gone — a scope now reshapes by default).
  // Player-scope → players ranked best-fit-first; for non-player scopes the
  // role filter is the primary effect (no coach-fit math yet — Phase 2).
  useEffect(() => {
    setApplyContextFit(Boolean(scopedRole))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopedRole])

  // Input → URL: write searchQuery to the URL ?q= param.
  //
  // No "skip first render" guard here — we read the live URL inside
  // the effect (window.location.search, not the captured searchParams
  // ref) and compare to the current searchQuery. If they're already
  // aligned (which they are on mount thanks to the hook initialising
  // from the URL), this is a no-op. That's StrictMode-safe: the
  // double-invoke just runs two no-ops on first mount.
  //
  // Reading from window.location.search rather than the captured
  // `searchParams` ref makes the comparison robust against stale
  // closures across StrictMode reruns.
  useEffect(() => {
    const trimmed = searchQuery.trim()
    const liveParams = new URLSearchParams(window.location.search)
    const current = liveParams.get('q') ?? ''
    if (trimmed === current) return
    if (trimmed) liveParams.set('q', trimmed)
    else liveParams.delete('q')
    setSearchParams(liveParams, { replace: true })
  }, [searchQuery, setSearchParams])

  // URL → input: handle URL changes (browser back/forward, external
  // navigation). Deps are JUST [searchParams] — including searchQuery
  // would create a ping-pong loop in reverse.
  useEffect(() => {
    const urlQ = searchParams.get('q') ?? ''
    if (urlQ !== searchQuery) {
      setSearchQuery(urlQ)
    }
  }, [searchParams]) // eslint-disable-line react-hooks/exhaustive-deps

  // Sync filters.role with the URL-driven member type. Both the visible role
  // chips AND the drawer's "Member type" section navigate the same
  // /community/<role> URL → memberRoleFilter → filters.role is the ONE source of
  // truth. On a real role change we do a SELECTIVE reset (below): updateFilter(
  // 'role') clears only the role-INCOMPATIBLE fields; shared facets (search,
  // location, nationality, EU, availability) carry across. The old "clear
  // everything" was blunt-but-safe; relaxed now that active filters are visible
  // + individually removable below the search bar.
  //
  // Uses a previous-value ref (not an "isFirstRun" ref) so detection is
  // StrictMode-safe: StrictMode double-invokes effects in dev, and an
  // "isFirstRun" flag would run the reset path on the second invocation with no
  // real change. Comparing prev → current memberRoleFilter with a separate
  // "has initialised" flag is idempotent under StrictMode and still catches real
  // transitions (including undefined → 'player').
  const hasInitializedRoleRef = useRef(false)
  const prevRoleFilterRef = useRef<typeof memberRoleFilter>(memberRoleFilter)
  useEffect(() => {
    if (!hasInitializedRoleRef.current) {
      hasInitializedRoleRef.current = true
      prevRoleFilterRef.current = memberRoleFilter
      updateFilter('role', memberRoleFilter ?? 'all')
      return
    }

    if (prevRoleFilterRef.current === memberRoleFilter) {
      // StrictMode's second invocation OR a re-render without a real
      // chip change. Nothing to do.
      return
    }

    prevRoleFilterRef.current = memberRoleFilter

    // Real role change — SELECTIVE reset. updateFilter('role') clears the role-
    // incompatible fields (position/coachSpecializations/categories/officiating/
    // brandCategory — feeding them to an incompatible role silently empties the
    // grid); shared facets (search/location/nationality/EU/availability)
    // deliberately persist, so a recruiter keeps "France + Open-to" while
    // flipping Players↔Coaches.
    updateFilter('role', memberRoleFilter ?? 'all')
  }, [memberRoleFilter, updateFilter])

  // Evidence sort only applies to player/coach (orgs have no evidence model).
  // Snap back to "newest" when the role changes to one that can't support it,
  // so the sort <select> value always matches a rendered option.
  // Non-recruiters never get it either: a sort/filter carried in session
  // state falls back to the default (waits for auth so a recruiter's state
  // isn't wiped before their profile loads).
  useEffect(() => {
    if (sort === 'evidence' && filters.role !== 'player' && filters.role !== 'coach') {
      setSort('newest')
    } else if (sort === 'evidence' && !authLoading && !canUseEvidence) {
      setSort('newest')
    }
  }, [sort, filters.role, setSort, authLoading, canUseEvidence])
  useEffect(() => {
    if (filters.evidenceEnoughOnly && !authLoading && !canUseEvidence) {
      updateFilter('evidenceEnoughOnly', false)
    }
  }, [filters.evidenceEnoughOnly, authLoading, canUseEvidence, updateFilter])

  // Escape the scope's hard role filter when the user explicitly taps a role
  // tab that differs from the sought role — and RE-focus when they tap back to
  // it. This MUST be its own effect, NOT folded into the role-sync effect
  // above: while scoped, `memberRoleFilter` is pinned to `scopedRole`, so
  // tapping a different chip changes `chipRoleFilter` but NOT
  // `memberRoleFilter` — the role-sync effect's "did the filter change?" guard
  // early-returns and would never flip showEveryone (the original QA bug). We
  // watch chipRoleFilter ↔ scopedRole directly. The 'all' tab (chipRoleFilter
  // undefined) is intentionally left alone so a freshly-scoped recruiter
  // landing on /community still gets the focused "Top … for your search" view
  // instead of auto-escaping to everyone.
  useEffect(() => {
    if (scopedRole === null) return
    if (chipRoleFilter && chipRoleFilter !== scopedRole && !showEveryone) {
      setShowEveryone(true)
    } else if (chipRoleFilter === scopedRole && showEveryone) {
      setShowEveryone(false)
    }
  }, [scopedRole, chipRoleFilter, showEveryone])

  // Phone: the large title collapses into a compact centred bar once it has
  // scrolled away (Figma Community P2 — inset + 44, blur, 1 px hairline).
  // On scroll up it brings the search field and the filters back with it.
  const titleRef = useRef<HTMLHeadingElement>(null)
  const searchRef = useRef<HTMLDivElement>(null)
  const compactRef = useRef<HTMLDivElement>(null)
  const [barFocused, setBarFocused] = useState(false)
  const passed = usePassedTop(isMembers ? searchRef : titleRef, compactRef, isPhone)
  const { hidden: compactHidden } = useHideOnScroll(isPhone)

  /** Typing in the bar: the results start right under it. */
  const resultsFromTop = () => {
    const field = searchRef.current?.getBoundingClientRect()
    if (field) window.scrollTo({ top: Math.max(0, window.scrollY + field.bottom - (compactRef.current?.offsetHeight ?? 0)), behavior: 'instant' })
  }
  const searchHint = SEARCH_HINT_TABS.includes(activeTab) ? t(`page.searchHint.${activeTab as 'players'}`) : t('page.searchHintAll')
  const filtersLabel = activeFilterChips.length > 0 ? t('page.filtersActive', { count: activeFilterChips.length }) : t('page.filters')

  const handleRefresh = useCallback(async () => {
    setRefreshKey(k => k + 1)
  }, [])

  return (
    <div className="min-h-screen overflow-x-hidden bg-white lg:bg-surface-muted">
      {/* No app header on mobile (UI redesign 2026-09-19) — the screen
          opens on its own title row, like Profile. Desktop keeps it. */}
      <Header mobileHidden />

      {/* The strip under the clock comes from the tab bar (StatusBarStrip), from the first point of scroll. */}
      {isPhone && (
        // Typing here keeps the bar, also when the list is now too short to scroll.
        <CompactBar ref={compactRef} shown={passed || barFocused} hidden={compactHidden && !barFocused} testId="community-compact-header">
          {isMembers ? (
            <>
              <div className="relative min-w-0 flex-1">
                <Search className="absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-ink-3" aria-hidden="true" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => { setSearchQuery(e.target.value); resultsFromTop() }}
                  onMouseDown={quietFocus}
                  onFocus={() => setBarFocused(true)}
                  onBlur={() => setBarFocused(false)}
                  placeholder={searchHint}
                  aria-label={searchHint}
                  className="h-11 w-full rounded-[12px] border-0 bg-surface-grouped pl-10 pr-11 text-[16px] text-ink-1 placeholder:text-ink-3 placeholder-shown:pr-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-hockia-primary/30"
                  autoComplete="off"
                  enterKeyHint="search"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  data-testid="community-compact-search"
                />
                <SearchClearButton value={searchQuery} onClear={() => setSearchQuery('')} />
              </div>
              <FiltersButton count={activeFilterChips.length} label={filtersLabel} expanded={showFilters} onClick={() => setShowFilters(!showFilters)} />
            </>
          ) : (
            <p className="flex-1 text-center text-[17px] font-semibold text-ink-1">{t('page.compactTitle')}</p>
          )}
        </CompactBar>
      )}

      <PullToRefresh onRefresh={handleRefresh}>
        {/* While typing in the bar the page stays tall enough to hold its place, however few the results. */}
        <main className={`max-w-7xl mx-auto px-4 md:px-6 pt-[calc(env(safe-area-inset-top)+0.75rem)] lg:max-w-[1248px] lg:pt-24 pb-12 ${barFocused ? 'min-h-[200vh]' : ''}`}>
          {/* Title row: "Community" + the filters button (members only).
              The badge shows how many filters are narrowing the grid. */}
          <div className={`mb-2 flex items-center justify-between lg:mb-3 ${barFocused ? 'invisible' : ''}`}>
            <div className="flex min-w-0 items-center gap-2">
              {isPhone && viewerProfile && <DrawerAvatarButton className="-ml-1.5" />}
              <h1 ref={titleRef} className="text-large-title text-ink-1 lg:text-[22px] lg:leading-7">{t('page.title')}</h1>
            </div>
            {isMembers && (isPhone ? (
              <FiltersButton count={activeFilterChips.length} label={filtersLabel} expanded={showFilters} onClick={() => setShowFilters(!showFilters)} />
            ) : (
              <button
                type="button"
                onClick={() => setShowFilters(!showFilters)}
                aria-expanded={showFilters}
                aria-label={filtersLabel}
                className="relative -mr-2 flex h-11 w-11 items-center justify-center rounded-full text-ink-1 transition-colors hover:bg-gray-200/60"
              >
                <SlidersHorizontal className="h-6 w-6" strokeWidth={1.8} />
                {activeFilterChips.length > 0 && <span aria-hidden="true" className="absolute right-2 top-2 h-2 w-2 rounded-full bg-hockia-primary ring-2 ring-white" />}
              </button>
            ))}
          </div>

          {/* The one context control (Figma U1): recruiters only, self-hides for everyone else.
              Only where the context ranks people: All, Players, Coaches (not Brands, Umpires, Clubs). */}
          {!clubLayout && isRecruiterViewer && contextTab && (
            <div className="mb-3" data-testid="community-ranked-for">
              <RankedForControl kind={tab === 'coaches' ? 'coach' : 'player'} />
            </div>
          )}


          {isMembers ? (
            <>

              {/* Search */}
              <div ref={searchRef} className={`relative mb-3 ${barFocused ? 'invisible' : ''}`}>
                <Search className="absolute left-4 top-1/2 z-10 h-[18px] w-[18px] -translate-y-1/2 text-gray-400" />
                <input
                  type="search"
                  data-keyboard-shortcut="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={searchHint}
                  className="min-h-[44px] w-full rounded-[12px] border-0 bg-surface-grouped py-2.5 pl-11 pr-11 placeholder-shown:pr-3 text-body text-ink-1 placeholder:text-ink-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-hockia-primary/30"
                  autoComplete="off"
                  enterKeyHint="search"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                />
                <SearchClearButton value={searchQuery} onClear={() => setSearchQuery('')} />
                {searchLoading && (
                  <div className="absolute right-10 top-1/2 -translate-y-1/2">
                    <Loader2 className="h-4 w-4 animate-spin text-hockia-primary" />
                  </div>
                )}
              </div>

              {/* Filters drawer (mobile) / panel (desktop) — opened from the
                  title-row button; "Open to opportunities" lives inside it. */}
              <CommunityFiltersDrawer
                state={filtersState}
                resultCount={isNarrowed || scopeNarrows ? filteredCount : totalCount}
                videoCount={videoCount}
                euCount={euCount}
                onSelectRole={(role) => navigate(pathWithSearch(roleToPath(role), searchQuery))}
              />

              {/* All · Players · Coaches · Clubs · Brands · Umpires */}
              <div className="mb-4">
                <CommunitySegments activeTab={activeTab} />
              </div>

              {/* Active filter chips — removable narrowing summary (role excluded;
                  the chip row above already shows it). Count mirrors "Filters · N". */}
              {activeFilterChips.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 mb-4">
                  {activeFilterChips.map((chip) => (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={chip.onRemove}
                      aria-label={t('page.removeFilter', { label: chip.label })}
                      className="relative inline-flex h-9 items-center gap-1 rounded-full bg-brand-soft pl-3 pr-2 text-[14px] font-medium text-brand-text transition-colors before:absolute before:-inset-1 before:content-[''] active:bg-brand-soft-pressed"
                    >
                      {chip.label}
                      <X className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="flex h-11 items-center px-2 text-secondary font-semibold text-brand-text"
                  >
                    {t('page.clearAll')}
                  </button>
                </div>
              )}

              {/* "All members · N" + sort. Count = filtered list size when
                  narrowing (search/drawer active), total otherwise. The
                  featured carousel that sat here was removed in the
                  2026-09-19 redesign ("more simple"). */}
              {clubLayout ? <ClubViewPlayersHeader sort={sort} onSort={setSort} titlePending={layoutUnknown} /> : (
              <section id="community-all-members" className="scroll-mt-20 mb-3 flex items-center justify-between gap-3">
                <h2 className="min-w-0 truncate text-[17px] font-bold text-gray-900">
                  {/* The heading follows the selected tab on every screen size (audit A9). */}
                  {isNarrowed ? t('page.matchingMembers') : activeTab === 'all' ? t('page.allMembers') : tabTitle}
                  {(() => {
                    const displayed = isNarrowed || scopeNarrows ? filteredCount : totalCount
                    if (displayed === null) return null
                    return <>{' '}<span className="ml-2 font-semibold tabular-nums text-gray-500">{formatNumber(displayed)}</span></>
                  })()}
                </h2>
                <label className="relative flex flex-shrink-0 items-center text-[13px] font-semibold text-hockia-primary">
                  <span className="sr-only">{t('page.sortBy')}</span>
                  <select
                    value={sort}
                    onChange={(e) => setSort(e.target.value as SortOption)}
                    title={sort === 'newest' ? t('page.sortTitle.newest') : sort === 'evidence' ? t('page.sortTitle.evidence') : t('page.sortTitle.completeness')}
                    className="-my-1 min-h-[44px] cursor-pointer appearance-none border-0 bg-transparent py-0 pl-1 pr-6 [field-sizing:content] text-[13px] font-semibold text-hockia-primary focus:outline-none focus-visible:ring-0"
                  >
                    <option value="newest">{t('page.sort.newest')}</option>
                    <option value="completeness">{t('page.sort.completeness')}</option>
                    {canUseEvidence && (filters.role === 'player' || filters.role === 'coach') && (
                      <option value="evidence">{t('page.sort.evidence')}</option>
                    )}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-1 h-4 w-4" aria-hidden="true" />
                </label>
              </section>
              )}

              {/* Scoped-state banner — when a scope reshapes the page, make
                  it explicit that results are role-filtered + ranked for
                  the active recruiting search, with a one-tap escape to
                  widen back to everyone (without clearing the scope). */}
              {scopePending && (scopedRole || layoutUnknown) && contextTab && !(clubView && activeTab === 'players') && (
                // The banner below with its words hidden, so it takes the same
                // lines while the search it names is read.
                <div aria-hidden="true" className="relative mb-3 flex items-center justify-between gap-3 rounded-xl border border-line px-4 py-2.5" data-testid="scope-banner-pending">
                  <p className="invisible min-w-0 text-xs">
                    <Trans
                      t={t}
                      i18nKey="page.scopeBanner"
                      values={{ scope: pendingScopeLine ?? scopeBannerLine({ ...scopeFilters(null, countries), team: 'Men' }, scopedRole ?? 'player') }}
                      components={{ b: <span className="font-semibold" /> }}
                    />
                  </p>
                  <span className="invisible flex-shrink-0 whitespace-nowrap pl-2 text-xs font-semibold">{t('page.showEveryone')}</span>
                  <span className="absolute left-4 top-1/2 h-3 w-40 -translate-y-1/2 animate-pulse rounded bg-surface-muted motion-reduce:animate-none" />
                </div>
              )}
              {!scopePending && scopedRole && contextTab && !(clubView && activeTab === 'players') && (
                <div className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-hockia-primary/20 bg-hockia-primary/[0.04] px-4 py-2.5">
                  <p className="min-w-0 text-xs text-gray-700">
                    {/* Keyed so the banner copy crossfades when toggling between
                        scoped and everyone, instead of snapping. */}
                    <span key={scopeReshaping ? 'scoped' : 'everyone'} className="inline-block animate-fade-in">
                      {scopeReshaping ? (
                        <Trans
                          t={t}
                          i18nKey="page.scopeBanner"
                          values={{ scope: shownScopeLine }}
                          components={{ b: <span className="font-semibold" /> }}
                        />
                      ) : (
                        <>{t('page.scopeEveryone')}</>
                      )}
                    </span>
                  </p>
                  <button
                    type="button"
                    onClick={() => (tabEscapesScope ? navigate(pathWithSearch(roleToPath(scopedRole), searchQuery)) : setShowEveryone((v) => !v))}
                    className="-my-3.5 flex min-h-[44px] flex-shrink-0 items-center whitespace-nowrap pl-2 text-xs font-semibold text-hockia-primary transition active:scale-95 hover:underline"
                  >
                    {scopeReshaping ? t('page.showEveryone') : scopedRole === 'coach' ? t('page.showCoachesOnly') : t('page.showPlayersOnly')}
                  </button>
                </div>
              )}

              {/* All Members grid */}
              <div key={`${activeTab}-${refreshKey}`} className={swapFade}>
                {memberRoleFilter === 'brand' ? (
                  <BrandOffersSection>
                    <PeopleListView
                      roleFilter={memberRoleFilter}
                      state={filtersState}
                      onTotalCountChange={setTotalCount}
                      onFilteredCountChange={setFilteredCount}
                      onVideoCountChange={setVideoCount}
                      onEuCountChange={setEuCount}
                      scopeReshaping={scopeReshaping}
                      scopePending={scopePending && contextTab}
                      clubView={clubView}
                      onSearchEveryone={searchEveryone}
                    />
                  </BrandOffersSection>
                ) : (
                <PeopleListView
                  roleFilter={memberRoleFilter}
                  state={filtersState}
                  onTotalCountChange={setTotalCount}
                  onFilteredCountChange={setFilteredCount}
                  onVideoCountChange={setVideoCount}
                  onEuCountChange={setEuCount}
                  scopeReshaping={scopeReshaping}
                  scopePending={scopePending && contextTab}
                  clubView={clubView}
                  onSearchEveryone={searchEveryone}
                />
                )}
              </div>
            </>
          ) : (
            <>
              <div className="mb-4">
                <CommunitySegments activeTab={activeTab} />
              </div>
              <div className={swapFade}>
                <QuestionsListView />
              </div>
            </>
          )}
        </main>
      </PullToRefresh>
    </div>
  )
}
