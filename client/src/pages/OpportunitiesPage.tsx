import { Suspense, useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { navState } from '@/lib/navSource'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Check, ChevronDown, ChevronRight, Shield, Plus, SlidersHorizontal, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuthStore } from '../lib/auth'
import type { Vacancy } from '../lib/supabase'
import { DrawerAvatarButton } from '@/components/nav/NavDrawer'
import Header from '../components/Header'
import Button from '../components/Button'
import { OpportunityCardSkeleton } from '../components/Skeleton'
import { OpportunitiesListJsonLd } from '../components/OpportunityJsonLd'
import { isStaleOpenRole } from '@/lib/seo/opportunityHead'
import { queryClient } from '@/lib/queryClient'
import { qk } from '@/lib/queryKeys'
import { monitor } from '@/lib/monitor'
import { logger } from '@/lib/logger'
import { useOpportunityNotifications } from '@/hooks/useOpportunityNotifications'
import { useCountries, isEuCountryCode, type Country } from '@/hooks/useCountries'
import { isEuEligible } from '@/lib/euEligibility'
import { LargeTitleBar } from '@/components/ui/LargeTitleBar'
import { usePassedTop } from '@/hooks/usePassedTop'
import { VisitorBar } from '@/components/public/VisitorBar'
import { CompactBar, FiltersButton } from '@/components/nav/CompactBar'
import { useHideOnScroll } from '@/hooks/useHideOnScroll'
import { IconButton } from '@/components/ui/IconButton'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { RoleCard } from '@/components/opportunities/RoleCard'
import { FeaturedRoleCard } from '@/components/opportunities/FeaturedRoleCard'
import { RailCard, RoleRail, RoleRailDesktop } from '@/components/opportunities/RoleRail'
import { roleIdentity, type RoleIdentity } from '@/lib/opportunityIdentity'
import { buildRails, pickFeatured, type RailKey } from '@/lib/opportunityRails'
import { useClubCrestPalettes, useWorldClubCrestPalettes } from '@/hooks/useClubCrestColors'
import { CATEGORY_DOT_CLASSES } from '@/lib/opportunityCopy'
import { installSpringEasing } from '@/lib/spring'
import { hapticSelection } from '@/lib/haptics'
import type { CrestPalette } from '@/lib/crestPalette'
import { OpportunityFiltersSheet } from '@/components/opportunities/OpportunityFiltersSheet'
import { EMPTY_ROLE_FILTERS, QUICK_CHIPS, applyRoleFilters, countActiveRoleFilters, isQuickChipOn, roleFiltersFromState, toggleQuickChip, type RoleFilters } from '@/lib/opportunityFilters'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { countryRolesDescription, countryRolesPath, countryRolesTitle, resolveRoleCountry } from '@/lib/seo/opportunitiesCountry'
import { useScrollRestore } from '@/hooks/useScrollRestore'
import { Chip } from '@/components/ui/Chip'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useClubRoles, type ClubRole } from '@/hooks/useClubRoles'
import { useCoachingRolesHistory } from '@/hooks/useCoachingRolesHistory'
import { useProfileWriter } from '@/hooks/useProfileWriter'
import { CoachRolesEmptyState } from '@/components/opportunities/CoachRolesEmptyState'
import { RecruiterRoles } from '@/components/club/ClubOpportunitiesScreen'
import { HockiaAiButton } from '@/components/hockiaAi/HockiaAiButton'
import { useHockiaAiSheet } from '@/components/hockiaAi/hockiaAiSheetStore'
import { coachingRolesOpenLine, isCandidateCoach, isRecruitingCoach } from '@/lib/coachRoles'
import { isActiveApplication } from '@/hooks/useMyApplicationsAll'
import { tOpportunities, useOpportunitiesT } from '@/i18n/ns/opportunities'
import { countryLabel, nationalityLabel } from '@/i18n/countryNames'
import { isEnglish } from '@/i18n/format'
import { countryInSentence } from '@/lib/brandOffers'
import { idList, parseListSet, type ListSet } from '@/lib/opportunityListSet'
import { useGoalActions } from '@/hooks/useMemberGoal'
import { useOpportunitiesForYou } from '@/hooks/useOpportunitiesForYou'
import { lazyWithRetry } from '@/lib/lazyWithRetry'
import { BottomSheet } from '@/components/ui/BottomSheet'
import Skeleton from '@/components/Skeleton'
import { MyApplicationsList } from '@/components/opportunities/MyApplicationsList'
import { RAILS_THRESHOLD, buildQuickFilters, loosenedSets, ownTeam, splitSections, toggleQuickFilter, type QuickFilter } from '@/lib/opportunityList'
import { PACKAGE_FILTER_LABELS } from '@/lib/opportunityCopy'
import { startCreate } from '@/components/create/createStartStore'

// Coach v2 · My roles (recruiting coaches, phones): the Club v2 panel in its
// own chunk, so players and candidate coaches never download it.
const CoachMyRoles = lazyWithRetry(() => import('@/components/opportunities/CoachMyRoles'))

// ─── Types ───────────────────────────────────────────────────────────────────

interface FiltersState {
  country: string        // country name or '' for all
  role: 'all' | 'player' | 'coach'
  /** Player-role teams only (no Girls/Boys — player roles are adult-only,
   * founder ruling 2026-09-25). URL param remains `gender` for backward
   * compatibility; an old ?gender=Girls|Boys link falls back to 'all'. */
  gender: 'all' | 'Men' | 'Women' | 'Mixed'
  position: string       // single position or '' for all
  euPassport: boolean    // only show opportunities requiring EU passport
  /** "mine" restricts the list to opportunities the current user has
   *  applied to. Deep-linked from the coach dashboard
   *  ("View applications") and the player dashboard. */
  applied: 'all' | 'mine'
}

const GENDER_FILTER_VALUES = ['Men', 'Women', 'Mixed'] as const
type GenderFilterValue = typeof GENDER_FILTER_VALUES[number]
const isGenderFilterValue = (v: string | null): v is GenderFilterValue =>
  v !== null && (GENDER_FILTER_VALUES as readonly string[]).includes(v)

const SORT_VALUES = ['newest', 'oldest', 'deadline'] as const
type SortValue = typeof SORT_VALUES[number]
const isSortValue = (v: string | null): v is SortValue =>
  v !== null && (SORT_VALUES as readonly string[]).includes(v)
// ─── Main Page ───────────────────────────────────────────────────────────────

/** Filters as the URL sets them when the page mounts. */
function filtersFromParams(searchParams: URLSearchParams): FiltersState {
  const roleParam = searchParams.get('role')
  // The dropdown is labelled "Category"; the canonical param stays
  // `gender` for backward compatibility, but `?category=` is accepted
  // as an alias so the label and the shareable URL agree.
  const genderParam = searchParams.get('gender') ?? searchParams.get('category')
  const appliedParam = searchParams.get('applied')
  return {
    country: searchParams.get('country') || '',
    role: (roleParam === 'player' || roleParam === 'coach') ? roleParam : 'all',
    gender: isGenderFilterValue(genderParam) ? genderParam : 'all',
    position: searchParams.get('position') || '',
    euPassport: searchParams.get('eu_passport') === 'true',
    applied: appliedParam === 'mine' ? 'mine' : 'all',
  }
}

const vacancyFilterKey = (f: FiltersState) => `${f.role}-${f.gender}-${f.position}-${f.euPassport}`

type ClubSummary = { id: string; full_name: string; avatar_url: string | null; role: string | null; current_club: string | null; coach_current_role?: string | null; womens_league_division: string | null; mens_league_division: string | null }
type WorldClubSummary = { id: string; clubName: string; avatarUrl: string | null; countryName: string | null; flagEmoji: string | null; leagueName: string | null }
type OpenFeed = { vacanciesData: Vacancy[]; clubsMap: Record<string, ClubSummary>; wcMap: Record<string, WorldClubSummary> }
type AppliedRow = { opportunity_id: string; status: string | null; applied_at: string | null; opportunities: { status: string | null } | null }

export default function OpportunitiesPage() {
  const t = useOpportunitiesT()
  // On /opportunities/in/<country> the head is the country's, the one the
  // server sent (api/opportunities-country.ts): Google indexes what the app
  // ends with. This page is lazy, so it is the last to write the head.
  const { pathname } = useLocation()
  const pageCountry = resolveRoleCountry(/^\/opportunities\/in\/([^/]+)\/?$/.exec(pathname)?.[1])
  const countryCode = pageCountry?.code ?? null
  useDocumentTitle(pageCountry ? countryRolesTitle(pageCountry) : t('list.documentTitle'), { raw: Boolean(pageCountry) })
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const { user, profile } = useAuthStore()
  const isCurrentUserTestAccount = profile?.is_test_account ?? false
  const isStaging = import.meta.env.VITE_SUPABASE_URL?.includes('ivjkdaylalhsteyyclvl')
  const { countries } = useCountries()

  // Vacancies today are player/coach only (RLS enforces role + opportunity_type
  // on application insert). Umpires browse the list like everyone else — they
  // just don't see Apply buttons (gated below via canShowApplyButton) and
  // they still can't post. When umpire appointments ship we'll add an umpire
  // filter + umpire-specific vacancy types.
  const isUmpire = profile?.role === 'umpire'

  // Who may post an opportunity: clubs always, coaches only in recruiter
  // mode. Mirrors the gate on the dashboard "Post an Opportunity" CTA.
  const canPostOpportunity = profile?.role === 'club'
    || (profile?.role === 'coach' && profile?.coach_recruits_for_team === true)

  // Back on the tab: paint what the app already loaded in this session at
  // once (no skeleton), then refresh it quietly (founder, 2026-12-13).
  const [cached] = useState(() => ({
    feed: queryClient.getQueryData<OpenFeed>(qk.openVacancies(isCurrentUserTestAccount ? 'test' : 'std', vacancyFilterKey(filtersFromParams(searchParams)))),
    apps: user ? queryClient.getQueryData<AppliedRow[]>(qk.userApplications(user.id)) : undefined,
  }))
  const [vacancies, setVacancies] = useState<Vacancy[]>(() => cached.feed?.vacanciesData ?? [])
  const [clubs, setClubs] = useState<Record<string, ClubSummary>>(() => cached.feed?.clubsMap ?? {})
  const [worldClubsMap, setWorldClubsMap] = useState<Record<string, WorldClubSummary>>(() => cached.feed?.wcMap ?? {})
  const [userApplications, setUserApplications] = useState<string[]>(() => cached.apps?.map((a) => a.opportunity_id) ?? [])
  // The viewer's own status per applied role — the preview shows the real
  // status (No reply, Shortlisted…) instead of a generic "submitted".
  const [applicationStatuses, setApplicationStatuses] = useState<Record<string, string>>(() => Object.fromEntries((cached.apps ?? []).filter((a) => a.status).map((a) => [a.opportunity_id, a.status as string])))
  const [appliedAt, setAppliedAt] = useState<Record<string, string>>(() => Object.fromEntries((cached.apps ?? []).filter((a) => a.applied_at).map((a) => [a.opportunity_id, a.applied_at as string])))
  const [activeApplicationCount, setActiveApplicationCount] = useState(() => (cached.apps ?? []).filter((a) => isActiveApplication(a.status, a.opportunities?.status === 'open')).length)
  // Clubs and coaches post, edit and post again in the three-step flow
  // (PostRoleScreen) on every width; the old create modal is gone from here.
  const postNew = () => startCreate('opportunity', navigate)
  const editRole = useCallback((role: { id: string }) => navigate(`/dashboard/opportunities/${role.id}/edit`), [navigate])
  const postAgain = useCallback((role: { id: string }) => navigate('/dashboard/opportunities/new', { state: { postAgainId: role.id } }), [navigate])

  // Coach v2 (Figma D6.2 377:614 · D6.4 377:1814), phone only. A candidate
  // coach's Roles list holds coaching roles only; a coach who recruits keeps
  // today's list and gets "My roles" next to it. Players are untouched.
  const isPhone = useMediaQuery('(max-width: 1023px)')
  const candidateCoach = isCandidateCoach(profile)
  const [coachView, setCoachView] = useState<'roles' | 'mine'>(() => (searchParams.get('view') === 'mine' ? 'mine' : 'roles'))
  // "See all" on a coach's own profile only shows when they have opportunities,
  // so it opens them even with recruiting switched off since. The URL alone
  // still does not (a candidate coach has no My opportunities).
  const routeLocation = useLocation()
  const [fromOwnRoles] = useState(() => (routeLocation.state as { ownRoles?: boolean } | null)?.ownRoles === true)
  const recruitingCoach = isRecruitingCoach(profile) || (fromOwnRoles && coachView === 'mine' && profile?.role === 'coach')
  // Desktop D3 (Figma 195:889, ruling 16 Oct 2026): a club's /opportunities is
  // its own roles; a recruiting coach gets them under "My roles" on every width.
  const clubDesktop = !isPhone && profile?.role === 'club'
  const showMyRoles = recruitingCoach && coachView === 'mine'
  const myRoles = useClubRoles(recruitingCoach || clubDesktop ? profile?.id : null)
  const myOpenRoleCount = myRoles.open.filter((r) => r.status === 'open').length
  // "Edit role" on a coach's applicants screen lands here with the role to
  // edit: open the coach's own role form once their roles have loaded.
  const routeState = routeLocation.state as { editRoleId?: string; postAgainRoleId?: string } | null
  const routeEditRoleId = routeState?.editRoleId ?? null
  // Club speed CS3 on desktop: "Post again" on the applicants page lands here too.
  const routePostAgainId = routeState?.postAgainRoleId ?? null
  const [pendingEditRoleId, setPendingEditRoleId] = useState<string | null>(routeEditRoleId)
  const [pendingPostAgainId, setPendingPostAgainId] = useState<string | null>(routePostAgainId)
  // Taken once: drop it from the history entry so coming back doesn't reopen the form.
  useEffect(() => {
    if (routeEditRoleId || routePostAgainId) navigate(`${routeLocation.pathname}${routeLocation.search}`, { replace: true, state: null })
  }, [routeEditRoleId, routePostAgainId, navigate, routeLocation.pathname, routeLocation.search])
  useEffect(() => {
    if ((!pendingEditRoleId && !pendingPostAgainId) || !showMyRoles || myRoles.loading) return
    const all = [...myRoles.open, ...myRoles.closed]
    const edit = pendingEditRoleId ? all.find((r) => r.id === pendingEditRoleId) : null
    const again = pendingPostAgainId ? all.find((r) => r.id === pendingPostAgainId) : null
    if (edit) editRole(edit)
    else if (again) postAgain(again)
    setPendingEditRoleId(null)
    setPendingPostAgainId(null)
  }, [pendingEditRoleId, pendingPostAgainId, showMyRoles, myRoles.loading, myRoles.open, myRoles.closed, editRole, postAgain])
  const settings = useProfileWriter()

  // Opportunities v2 (phone and desktop): filters sheet + quick chips + role
  // cards, applied client-side on top of the open list. A card opens the
  // role page (/opportunities/:id) on every width (desktop ruling 16 Oct 2026).
  // A player's own team is preselected once on phones; they can turn it off.
  // Set in the first render when the profile is already known, so a list
  // painted from the cache is already the filtered one (design review of
  // PR 834: the first frame showed every team, then swapped to Women's).
  const myTeam = ownTeam(profile)
  // A counted set (?set=abroad|home|matches) opens the phone list on exactly
  // the opportunities behind a count the member tapped: the goal card's rows
  // and "N opportunities match you". It lives in the URL, so Back from an
  // opportunity returns to it. The member's team is not preselected on top:
  // the count already holds only what they can apply to.
  const [listSet, setListSet] = useState<ListSet | null>(() => (isPhone ? parseListSet(searchParams.get('set')) : null))
  // Back from an opportunity: the filters this list had are kept on its own
  // history entry (the address sync below writes them), next to the set chip
  // and the sort in the address. A fresh visit carries none and starts clean.
  const [restoredFilters] = useState(() => roleFiltersFromState(routeLocation.state))
  const teamPreselected = useRef(Boolean(isPhone && myTeam) || listSet !== null || restoredFilters !== null)
  const [roleFilters, setRoleFilters] = useState<RoleFilters>(() => restoredFilters ?? (isPhone && myTeam && !listSet ? { ...EMPTY_ROLE_FILTERS, gender: myTeam } : EMPTY_ROLE_FILTERS))
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [sortOpen, setSortOpen] = useState(false)
  // Phone: Applied is a tab in place (founder 2026-12-11), not a separate page.
  // ?tab=applied and the old ?applied=mine link both land on it.
  const [phoneTab, setPhoneTab] = useState<'open' | 'applied'>(() => (searchParams.get('tab') === 'applied' || searchParams.get('applied') === 'mine' ? 'applied' : 'open'))
  // Profile known only after mount: preselect then.
  useEffect(() => {
    if (teamPreselected.current || !isPhone || !myTeam) return
    teamPreselected.current = true
    setRoleFilters((f) => (f.gender ? f : { ...f, gender: myTeam }))
  }, [isPhone, myTeam])
  const [feedLoading, setIsLoading] = useState(() => !cached.feed)
  const goalActions = useGoalActions(listSet === 'abroad' || listSet === 'home')
  const setMatches = useOpportunitiesForYou(listSet === 'matches' && (profile?.role === 'player' || profile?.role === 'coach'), profile?.role === 'coach' ? 'coach' : 'player')
  // undefined: still reading. null: the set cannot be shown (an older server
  // function, a failed read, nothing matched), so the general list opens.
  const setIds = useMemo<ReadonlySet<string> | null | undefined>(() => {
    if (!listSet) return null
    if (listSet === 'matches') {
      if (!profile) return undefined
      if (profile.role !== 'player' && profile.role !== 'coach') return null
      if (setMatches.loading) return undefined
      return setMatches.mode === 'matched' && setMatches.items.length > 0 ? new Set(setMatches.items.map((o) => o.id)) : null
    }
    if (!user) return null
    if (goalActions.isPending) return undefined
    const ids = idList(listSet === 'abroad' ? goalActions.data?.abroad_ids : goalActions.data?.home_ids)
    return ids && ids.length > 0 ? new Set(ids) : null
  }, [listSet, profile, user, setMatches.loading, setMatches.mode, setMatches.items, goalActions.isPending, goalActions.data])
  const clearListSet = useCallback(() => {
    setListSet(null)
    if (myTeam) setRoleFilters((f) => (f.gender ? f : { ...f, gender: myTeam }))
  }, [myTeam])
  useEffect(() => { if (listSet && setIds === null) clearListSet() }, [listSet, setIds, clearListSet])
  // The list may already be on screen when a count is tapped (or the tab is
  // tapped again): follow the address, which is where the set lives.
  const setParam = isPhone ? parseListSet(searchParams.get('set')) : null
  const listSetRef = useRef(listSet)
  useEffect(() => { listSetRef.current = listSet }, [listSet])
  useEffect(() => {
    if (setParam === listSetRef.current) return
    if (setParam) { setListSet(setParam); setRoleFilters(EMPTY_ROLE_FILTERS) } else clearListSet()
  }, [setParam, clearListSet])
  const isLoading = feedLoading || (listSet !== null && setIds === undefined)
  // Hockia AI (beta): the header mascot opens the sheet; a one-time tip says so.
  const showAi = useHockiaAiSheet((st) => st.show)
  const [aiTip, setAiTip] = useState(() => { try { return !localStorage.getItem('hockia-ai-tip-seen') } catch { return false } })
  const dismissAiTip = useCallback(() => setAiTip(false), [])
  // Shown once: marked seen as soon as it appears, and it leaves on its own after 6 s.
  const aiTipVisible = aiTip && !!user && !showMyRoles
  useEffect(() => {
    if (!aiTipVisible) return
    try { localStorage.setItem('hockia-ai-tip-seen', '1') } catch { /* private mode */ }
    const t = window.setTimeout(dismissAiTip, 6000)
    return () => window.clearTimeout(t)
  }, [aiTipVisible, dismissAiTip])
  const openAi = () => {
    setAiTip(false)
    showAi('opportunities')
  }
  const [fetchError, setFetchError] = useState<string | null>(null)
  const [isSyncingNewVacancies, setIsSyncingNewVacancies] = useState(false)

  // Restore scroll on POP-back from /opportunities/:id so the X-close
  // (now navigate(-1)) lands the user exactly where they were. Gated on
  // !isLoading so the hook waits for the list to render tall enough
  // before scrolling.
  useScrollRestore(!isLoading)

  // Filters — initialized from URL params
  const [filters, setFilters] = useState<FiltersState>(() => filtersFromParams(searchParams))

  // Sort — newest first by default. Persisted to ?sort= when non-default.
  const [sort, setSort] = useState<SortValue>(() => {
    const s = searchParams.get('sort')
    return isSortValue(s) ? s : 'newest'
  })

  // Sync filter + sort state to URL (replaceState)
  // The old "My applications" filter is the Applied tab on phones: drop the filter, keep the tab.
  useEffect(() => {
    if (isPhone && filters.applied === 'mine') setFilters((prev) => ({ ...prev, applied: 'all' }))
  }, [isPhone, filters.applied])
  useEffect(() => {
    const params = new URLSearchParams()
    if (filters.country) params.set('country', filters.country)
    if (filters.role !== 'all') params.set('role', filters.role)
    if (filters.gender !== 'all') params.set('gender', filters.gender)
    if (filters.position) params.set('position', filters.position)
    if (filters.euPassport) params.set('eu_passport', 'true')
    if (filters.applied !== 'all') params.set('applied', filters.applied)
    if (sort !== 'newest') params.set('sort', sort)
    if (recruitingCoach && coachView === 'mine') params.set('view', 'mine')
    if (isPhone && phoneTab === 'applied' && filters.applied === 'all') params.set('tab', 'applied')
    if (listSet) params.set('set', listSet)
    setSearchParams(params, { replace: true, state: { listFilters: roleFilters } })
  }, [filters, sort, recruitingCoach, coachView, isPhone, phoneTab, listSet, roleFilters, setSearchParams])

  const { count: opportunityCount, markSeen, refresh: refreshOpportunityNotifications } = useOpportunityNotifications()

  // Build country name → flag emoji map from countries data
  const countryFlagMap = useMemo(() => {
    const map: Record<string, string> = {}
    countries.forEach((c: Country) => {
      if (c.flag_emoji) {
        map[c.name.toLowerCase()] = c.flag_emoji
        if (c.common_name) map[c.common_name.toLowerCase()] = c.flag_emoji
      }
    })
    return map
  }, [countries])

  const getFlagEmoji = useCallback((countryName: string | null | undefined): string | null => {
    if (!countryName) return null
    return countryFlagMap[countryName.toLowerCase()] || null
  }, [countryFlagMap])

  // ─── Data Fetching ─────────────────────────────────────────────────────────

  const fetchVacancies = useCallback(async (options?: { skipCache?: boolean; silent?: boolean }) => {
    const queryKey = qk.openVacancies(isCurrentUserTestAccount ? 'test' : 'std', vacancyFilterKey(filters))
    // A copy already in memory stays on screen while it refreshes.
    const showSkeleton = !options?.silent && !queryClient.getQueryData(queryKey)
    if (showSkeleton) setIsLoading(true)
    setFetchError(null)

    await monitor.measure('fetch_vacancies', async () => {
      try {
        // staleTime 0 on skipCache forces a fresh fetch while still
        // joining an in-flight one; otherwise 5s absorbs mount bursts.
        const { vacanciesData, clubsMap, wcMap } = await queryClient.fetchQuery({
          queryKey,
          staleTime: options?.skipCache ? 0 : 5_000,
          retry: false,
          queryFn: async () => {
            let query = supabase
              .from('opportunities')
              .select(`
                *,
                club:profiles!opportunities_club_id_fkey(
                  id, full_name, avatar_url, is_test_account, role, current_club, coach_current_role,
                  womens_league_division, mens_league_division
                ),
                world_club:world_clubs!opportunities_world_club_id_fkey(
                  id, club_name, avatar_url,
                  claimed_profile:profiles!world_clubs_claimed_profile_id_fkey(avatar_url),
                  country:countries(name, flag_emoji),
                  men_league:world_leagues!world_clubs_men_league_id_fkey(name, tier),
                  women_league:world_leagues!world_clubs_women_league_id_fkey(name, tier)
                )
              `)
              .eq('status', 'open')

            // Server-side filters
            if (filters.role !== 'all') query = query.eq('opportunity_type', filters.role)
            if (filters.gender !== 'all') query = query.eq('gender', filters.gender)
            if (filters.position) query = query.eq('position', filters.position as NonNullable<Vacancy['position']>)
            if (filters.euPassport) query = query.eq('eu_passport_required', true)

            // Order strictly by creation date (founder ruling 2026-08-13).
            // NOT published_at: re-opening a closed listing re-stamps
            // published_at via the set_opportunity_published_at trigger, so
            // publish-ordering sent every RENEWED listing to the top of
            // "Newest", above genuinely new ones (a May listing renewed in
            // August outranked an August creation). created_at matches the
            // admin panel and the shipped native builds.
            const { data: vacanciesData, error: vacanciesError } = await query
              .order('created_at', { ascending: false })

            if (vacanciesError) throw vacanciesError

            type WorldClubJoin = {
              id: string; club_name: string; avatar_url: string | null
              claimed_profile: { avatar_url: string | null } | null
              country: { name: string; flag_emoji: string | null } | null
              men_league: { name: string; tier: number | null } | null
              women_league: { name: string; tier: number | null } | null
            } | null
            type VacancyWithClub = Vacancy & {
              club?: { id: string; full_name: string | null; avatar_url: string | null; is_test_account?: boolean; role?: string | null; current_club?: string | null; coach_current_role?: string | null; womens_league_division?: string | null; mens_league_division?: string | null }
              world_club?: WorldClubJoin
            }

            let filteredVacancies = vacanciesData as VacancyWithClub[]
            if (!isStaging && !isCurrentUserTestAccount) {
              filteredVacancies = filteredVacancies.filter(v => !v.club?.is_test_account)
            }

            const clubsMap: Record<string, { id: string; full_name: string; avatar_url: string | null; role: string | null; current_club: string | null; coach_current_role?: string | null; womens_league_division: string | null; mens_league_division: string | null }> = {}
            const wcMap: Record<string, { id: string; clubName: string; avatarUrl: string | null; countryName: string | null; flagEmoji: string | null; leagueName: string | null }> = {}

            filteredVacancies.forEach((vacancy) => {
              if (vacancy.club?.id) {
                clubsMap[vacancy.club.id] = {
                  id: vacancy.club.id,
                  full_name: vacancy.club.full_name || tOpportunities('list.unknownClub'),
                  avatar_url: vacancy.club.avatar_url,
                  role: vacancy.club.role ?? null,
                  current_club: vacancy.club.current_club ?? null,
                  coach_current_role: vacancy.club.coach_current_role ?? null,
                  womens_league_division: vacancy.club.womens_league_division ?? null,
                  mens_league_division: vacancy.club.mens_league_division ?? null,
                }
              }
              if (vacancy.world_club && vacancy.world_club_id) {
                wcMap[vacancy.world_club_id] = {
                  id: vacancy.world_club.id,
                  clubName: vacancy.world_club.club_name,
                  avatarUrl: vacancy.world_club.avatar_url || vacancy.world_club.claimed_profile?.avatar_url || null,
                  countryName: vacancy.world_club.country?.name ?? null,
                  flagEmoji: vacancy.world_club.country?.flag_emoji ?? null,
                  leagueName: vacancy.world_club.men_league?.name ?? vacancy.world_club.women_league?.name ?? null,
                }
              }
            })

            return { vacanciesData: filteredVacancies, clubsMap, wcMap }
          },
        })

        setVacancies((vacanciesData as Vacancy[]) || [])
        setClubs(clubsMap)
        setWorldClubsMap(wcMap)
      } catch (error) {
        logger.error('Error fetching vacancies:', error)
        setFetchError(tOpportunities('list.loadFailed'))
      } finally {
        if (!options?.silent) setIsLoading(false)
      }
    })
  }, [isCurrentUserTestAccount, isStaging, filters])

  const fetchUserApplications = useCallback(async (options?: { skipCache?: boolean }) => {
    if (!user || (profile?.role !== 'player' && profile?.role !== 'coach')) return

    await monitor.measure('fetch_user_applications', async () => {
      const shouldSkipCache = options?.skipCache === true
      try {
        const appliedRows = await queryClient.fetchQuery({
          queryKey: qk.userApplications(user.id),
          staleTime: shouldSkipCache ? 0 : 30_000,
          retry: false,
          queryFn: async () => {
            const { data, error } = await supabase
              .from('opportunity_applications')
              .select('opportunity_id, status, applied_at, opportunities(status)')
              .eq('applicant_id', user.id)
            if (error) throw error
            return (data as unknown as { opportunity_id: string; status: string | null; applied_at: string | null; opportunities: { status: string | null } | null }[]) ?? []
          },
        })
        setUserApplications(appliedRows.map((app) => app.opportunity_id))
        // The Applied tab opens My applications on Active: count what it shows there, not the archive too.
        setActiveApplicationCount(appliedRows.filter((a) => isActiveApplication(a.status, a.opportunities?.status === 'open')).length)
        setApplicationStatuses(Object.fromEntries(appliedRows.filter((a) => a.status).map((a) => [a.opportunity_id, a.status as string])))
        setAppliedAt(Object.fromEntries(appliedRows.filter((a) => a.applied_at).map((a) => [a.opportunity_id, a.applied_at as string])))
      } catch (error) {
        logger.error('Error fetching user applications:', error)
      }
    }, { userId: user.id })
  }, [user, profile])

  useEffect(() => {
    fetchVacancies()
    fetchUserApplications()
    void markSeen()
  }, [fetchVacancies, fetchUserApplications, markSeen])

  // SEO meta tags
  useEffect(() => {
    // The tab title follows the interface language; the tags crawlers and
    // link previews read (description, og:*, twitter:*) stay in English.
    const country = resolveRoleCountry(countryCode)
    const title = country ? countryRolesTitle(country) : 'Field Hockey Jobs & Opportunities – Players & Coaches Worldwide | Hockia'
    document.title = country ? title : tOpportunities('list.tabTitle')
    const metaDescription = country
      ? countryRolesDescription(country)
      : 'Open field hockey jobs for players and coaches: clubs across Europe, the Americas, Africa, Asia and Oceania recruiting on Hockia. Apply directly, free.'
    const metaDescTag = document.querySelector('meta[name="description"]')
    if (metaDescTag) metaDescTag.setAttribute('content', metaDescription)
    const ogTitle = document.querySelector('meta[property="og:title"]')
    if (ogTitle) ogTitle.setAttribute('content', title)
    const ogDesc = document.querySelector('meta[property="og:description"]')
    if (ogDesc) ogDesc.setAttribute('content', metaDescription)
    const ogUrl = document.querySelector('meta[property="og:url"]')
    if (ogUrl) ogUrl.setAttribute('content', `https://inhockia.com${country ? countryRolesPath(country) : '/opportunities'}`)
    return () => {
      document.title = 'Hockia | Field Hockey Community'
      const defaultDesc = 'Hockia is the field hockey network: player and coach profiles, clubs recruiting worldwide and open field hockey jobs. Join free.'
      if (metaDescTag) metaDescTag.setAttribute('content', defaultDesc)
      if (ogTitle) ogTitle.setAttribute('content', 'Hockia | Field Hockey Community')
      if (ogDesc) ogDesc.setAttribute('content', defaultDesc)
      if (ogUrl) ogUrl.setAttribute('content', 'https://inhockia.com')
    }
  }, [countryCode])

  const handleSyncNewVacancies = useCallback(async () => {
    if (isSyncingNewVacancies) return
    setIsSyncingNewVacancies(true)
    try {
      await fetchVacancies({ skipCache: true, silent: true })
      await fetchUserApplications({ skipCache: true })
      await refreshOpportunityNotifications({ bypassCache: true })
      await markSeen()
    } catch (error) {
      logger.error('Failed to sync new vacancies:', error)
    } finally {
      setIsSyncingNewVacancies(false)
    }
  }, [fetchVacancies, fetchUserApplications, isSyncingNewVacancies, markSeen, refreshOpportunityNotifications])

  // ─── Filtering & Sorting ───────────────────────────────────────────────────

  // Flat newest-first feed. Country is per-card metadata + a filter, not a
  // page-level grouping — so users always see the latest opportunities first.
  const filteredOpportunities = useMemo(() => {
    let filtered = [...vacancies]

    // Country filter (client-side since it's from location_country free text)
    if (filters.country) {
      filtered = filtered.filter(v =>
        v.location_country?.toLowerCase() === filters.country.toLowerCase()
      )
    }

    // "Applied: mine" — restrict to opportunities the current user has
    // applied to. Deep-linked from dashboards via ?applied=mine.
    if (filters.applied === 'mine') {
      const appliedSet = new Set(userApplications)
      filtered = filtered.filter(v => appliedSet.has(v.id))
    }

    const time = (d: string | null | undefined) => (d ? new Date(d).getTime() : 0)
    // "Newest" = strictly by created_at, descending (founder ruling
    // 2026-08-13, reverting the 2026-08-12 publish-date ordering). The
    // set_opportunity_published_at trigger re-stamps published_at whenever a
    // closed listing is re-opened, so publish-ordering floated every RENEWAL
    // to the top above genuinely new listings. Creation date is the stable
    // key — and the one the admin panel and native builds already use.
    // Trade-off, accepted: a renewed old listing keeps its chronological
    // place mid-list even when the Home feed announces its re-publish.
    const created = (v: { created_at: string }) => time(v.created_at)
    filtered.sort((a, b) => {
      if (sort === 'oldest') return created(a) - created(b)
      if (sort === 'deadline') {
        // Soonest deadline first; opportunities with no deadline go last.
        const da = a.application_deadline ? time(a.application_deadline) : Infinity
        const db = b.application_deadline ? time(b.application_deadline) : Infinity
        if (da !== db) return da - db
        return created(b) - created(a)
      }
      // newest (default)
      return created(b) - created(a)
    })

    return filtered
  }, [vacancies, filters.country, filters.applied, userApplications, sort])

  const totalFilteredCount = filteredOpportunities.length
  // Structured data follows the 90-day advertising rule, like the server
  // pages and the sitemap: an open role with no deadline stays in the list
  // people see, but is not advertised to search engines after 90 days.
  const advertisedOpportunities = useMemo(
    () => filteredOpportunities.filter((v) => !isStaleOpenRole({ application_deadline: v.application_deadline, published_at: v.published_at, created_at: v.created_at ?? '' })),
    [filteredOpportunities],
  )

  // "Only roles my passports qualify for" — EU-only roles hide for a non-EU
  // player. Unknown nationality keeps everything (never hide for an
  // incomplete profile).
  const euCountryIds = useMemo(() => new Set(countries.filter((c) => isEuCountryCode(c.code)).map((c) => c.id)), [countries])
  const viewerIsEuEligible = isEuEligible(profile?.nationality_country_id, profile?.nationality2_country_id, euCountryIds)
  // The phone list's base: coaching roles only for a candidate coach.
  const roleBase = useMemo(
    () => (candidateCoach ? filteredOpportunities.filter((v) => v.opportunity_type === 'coach') : filteredOpportunities),
    [candidateCoach, filteredOpportunities],
  )
  // A counted set narrows the base itself, so the tab count, the quick chips
  // and the cards all speak about the same opportunities.
  const phoneBase = useMemo(() => (listSet && setIds ? roleBase.filter((v) => setIds.has(v.id)) : roleBase), [listSet, setIds, roleBase])
  const mobileList = useMemo(() => applyRoleFilters(phoneBase, roleFilters, viewerIsEuEligible), [phoneBase, roleFilters, viewerIsEuEligible])
  // Hockia AI's context chip says what this screen says: "Opportunities · N open".
  const setAiOpenCount = useHockiaAiSheet((st) => st.setOpenOpportunities)
  useEffect(() => { setAiOpenCount(isLoading || fetchError ? null : mobileList.length) }, [setAiOpenCount, isLoading, fetchError, mobileList.length])
  // No coaching role open at all (before any phone filter): the D6.2 empty state.
  const coachEmpty = candidateCoach && !isLoading && !fetchError && filters.applied !== 'mine' && roleBase.length === 0

  const leagueFor = useCallback((v: Vacancy) => {
    const wc = v.world_club_id ? worldClubsMap[v.world_club_id] : null
    const club = clubs[v.club_id]
    if (wc?.leagueName) return wc.leagueName
    const womens = v.gender === 'Women' || v.gender === 'Girls'
    return (womens ? club?.womens_league_division ?? club?.mens_league_division : club?.mens_league_division ?? club?.womens_league_division) ?? null
  }, [worldClubsMap, clubs])

  // ── Opportunities v2 (phone + desktop): covers in the club's crest colours,
  // the featured role and the themed rails over the filtered list ──
  useEffect(() => { installSpringEasing() }, [])
  const phoneClubs = useMemo(() => Object.values(clubs).filter((c) => c.role !== 'coach').map((c) => ({ id: c.id, avatar_url: c.avatar_url })), [clubs])
  const phoneWorldClubs = useMemo(() => Object.values(worldClubsMap).map((w) => ({ id: w.id, avatar_url: w.avatarUrl })), [worldClubsMap])
  const profilePalettes = useClubCrestPalettes(phoneClubs)
  const worldPalettes = useWorldClubCrestPalettes(phoneWorldClubs)
  const relevance = useMemo(() => ({ profile, countries }), [profile, countries])
  const structured = !showMyRoles && !coachEmpty && filters.applied !== 'mine'
  // Phone (founder 2026-12-11): one list with no repeats, "For you" then "More
  // opportunities". The featured card and the rails come back only with many
  // open (RAILS_THRESHOLD); desktop keeps them as shipped.
  const phoneSections = isPhone && phoneBase.length < RAILS_THRESHOLD
  const withRails = structured && !phoneSections
  // A featured card over a list of one or two roles only repeats them: it needs three.
  const featured = useMemo(() => (withRails && mobileList.length >= 3 ? pickFeatured(mobileList, relevance) : null), [withRails, mobileList, relevance])
  const rails = useMemo(() => (withRails ? buildRails(mobileList, relevance, featured?.id ?? null) : []), [withRails, mobileList, relevance, featured])
  const appliedSet = useMemo(() => new Set(userApplications), [userApplications])
  const sections = useMemo(() => (phoneSections && structured ? splitSections(mobileList, relevance, appliedSet) : { forYou: [], more: mobileList }), [phoneSections, structured, mobileList, relevance, appliedSet])
  const quickFilters = useMemo(() => buildQuickFilters(phoneBase, roleFilters, { ownTeam: myTeam, viewerIsEuEligible }), [phoneBase, roleFilters, myTeam, viewerIsEuEligible])
  const loosened = useMemo(() => (mobileList.length === 0 && phoneBase.length > 0 ? loosenedSets(phoneBase, roleFilters, viewerIsEuEligible) : []), [mobileList.length, phoneBase, roleFilters, viewerIsEuEligible])
  const teamShown = roleFilters.gender === 'Women' || roleFilters.gender === 'Men' || roleFilters.gender === 'Mixed' ? roleFilters.gender : null
  const quickFilterLabel = (c: QuickFilter): string => {
    const base = c.kind === 'team' ? t(`filters.chips.${c.value === 'Women' ? 'women' : c.value === 'Men' ? 'men' : 'mixed'}`)
      : c.kind === 'country' ? countryLabel(c.value) || c.value
      : c.kind === 'package' ? PACKAGE_FILTER_LABELS[c.value]
      : t('filters.chips.noEuPassport')
    return c.count !== null ? t('list.chipCount', { label: base, count: c.count }) : base
  }
  const positionWord = (f: RoleFilters) => (f.position ? t(`filters.position.${f.position}` as 'filters.position.any') : '')
  const countryWord = (f: RoleFilters) => (f.country ? countryLabel(f.country) || f.country : '')
  const loosenedLabel = (key: 'no-country' | 'no-position' | 'team-only', f: RoleFilters): string => {
    if (key === 'team-only') return t(`list.loosened.team-only.${f.gender === 'Women' || f.gender === 'Men' || f.gender === 'Mixed' ? f.gender : 'any'}`)
    if (key === 'no-country') return f.position ? t('list.loosened.positionAnyCountry', { position: positionWord(f) }) : t('list.loosened.no-country')
    return f.country ? t('list.loosened.anyPositionIn', { country: countryWord(f) }) : t('list.loosened.no-position')
  }
  // The empty state names what is missing ("No goalkeeper opportunities in Italy right now").
  const noMatchTitle = roleFilters.position && roleFilters.country ? t('list.noMatchPositionCountry', { position: positionWord(roleFilters).toLowerCase(), country: countryWord(roleFilters) })
    : roleFilters.position ? t('list.noMatchPosition', { position: positionWord(roleFilters).toLowerCase() })
    : roleFilters.country ? t('list.noMatchCountry', { country: countryWord(roleFilters) })
    : t('list.noMatchTitle')
  const showAppliedTab = isPhone && phoneTab === 'applied' && !!user && (profile?.role === 'player' || profile?.role === 'coach') && !showMyRoles
  const allRolesRef = useRef<HTMLDivElement>(null)
  /** Everything a phone card needs about one role: who is behind it and the cover palette. */
  const describeRole = useCallback((vacancy: Vacancy): { identity: RoleIdentity; palette: CrestPalette | null; flag: string | null; league: string | null } => {
    const club = clubs[vacancy.club_id]
    const wc = vacancy.world_club_id ? worldClubsMap[vacancy.world_club_id] ?? null : null
    const identity = roleIdentity({ publisherRole: club?.role, publisherName: club?.full_name, publisherAvatar: club?.avatar_url, organizationName: vacancy.organization_name, publisherCurrentClub: club?.current_club, publisherCoachRole: club?.coach_current_role, worldClub: wc ? { name: wc.clubName, avatarUrl: wc.avatarUrl } : null })
    const palette = (wc && worldPalettes.get(wc.id)) || (club && club.role !== 'coach' ? profilePalettes.get(club.id) : null) || null
    return { identity, palette, flag: getFlagEmoji(vacancy.location_country), league: leagueFor(vacancy) }
  }, [clubs, worldClubsMap, worldPalettes, profilePalettes, getFlagEmoji, leagueFor])
  const seeAll = (key: RailKey) => {
    if (key === 'for-you') setRoleFilters({ ...EMPTY_ROLE_FILTERS, eligibleOnly: true, position: profile?.role === 'player' ? profile.position ?? '' : '' })
    else if (key === 'paid-housing') setRoleFilters({ ...EMPTY_ROLE_FILTERS, package: ['paid', 'housing'] })
    else setSort('deadline')
    requestAnimationFrame(() => allRolesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }
  const coachHistory = useCoachingRolesHistory({ enabled: coachEmpty && isPhone, includeTestAccounts: Boolean(isStaging) || isCurrentUserTestAccount })
  const activeRoleFilterCount = countActiveRoleFilters(roleFilters)
  // The member's own team alone is the starting point, not a filter they set: plain "Filters".
  const shownFilterCount = activeRoleFilterCount === 1 && !!myTeam && roleFilters.gender === myTeam ? 0 : activeRoleFilterCount
  const nationalityWord = nationalityLabel(countries.find((c) => c.id === profile?.nationality_country_id)?.nationality_name ?? profile?.nationality ?? null)
  const eligibleCount = useMemo(() => vacancies.filter((v) => !v.eu_passport_required || viewerIsEuEligible).length, [vacancies, viewerIsEuEligible])
  const passportHint = profile?.role === 'player' && nationalityWord ? t('filters.passportHint', { nationality: nationalityWord, eligible: eligibleCount, total: vacancies.length }) : null

  // Phone: on scroll up the filters come back in a compact bar (UX lead 2026-12-19).
  const showFiltersChip = !showMyRoles && !coachEmpty && !showAppliedTab
  const setLabel = useMemo(() => {
    if (!listSet) return null
    if (listSet === 'abroad') return t('list.set.abroad')
    if (listSet === 'matches') return t('list.set.matches')
    const c = profile?.base_country_id != null ? countries.find((x) => x.id === profile.base_country_id) : undefined
    const name = c ? countryLabel(c.common_name || c.name) : ''
    return name ? t('list.set.home', { country: isEnglish() ? countryInSentence(name) : name }) : null
  }, [listSet, profile?.base_country_id, countries, t])
  const controlsRef = useRef<HTMLDivElement>(null)
  const compactRef = useRef<HTMLDivElement>(null)
  const passedControls = usePassedTop(controlsRef, compactRef, isPhone)
  const { hidden: barHidden } = useHideOnScroll(isPhone)
  const hasActiveFilters = filters.country !== '' || filters.role !== 'all' || filters.gender !== 'all' || filters.position !== '' || filters.euPassport || filters.applied !== 'all'

  const clearFilters = () => {
    setFilters({ country: '', role: 'all', gender: 'all', position: '', euPassport: false, applied: 'all' })
  }

  // ─── Render ────────────────────────────────────────────────────────────────

  return (
    <>
      {!isLoading && advertisedOpportunities.length > 0 && (
        <OpportunitiesListJsonLd
          opportunities={advertisedOpportunities}
          totalCount={advertisedOpportunities.length}
        />
      )}

      <div className="min-h-screen bg-white lg:bg-gray-50">
        <Header mobileHidden />
        <VisitorBar />

        <main className="max-w-[640px] md:max-w-5xl mx-auto px-0 pt-[calc(env(safe-area-inset-top)+0.5rem)] pb-24 lg:max-w-[1232px] lg:px-4 lg:pt-24 lg:pb-20">
          {clubDesktop ? (
            <RecruiterRoles
              data={myRoles}
              layout="desktop"
              subtitle={profile?.full_name ? t('list.clubSubtitleNamed', { name: profile.full_name }) : t('list.clubSubtitle')}
              // Rebrand page 27: desktop clubs post and edit in the same three-step flow as phones.
              onPostRole={postNew}
              onEditRole={(role: ClubRole) => navigate(`/dashboard/opportunities/${role.id}/edit`)}
              onPostAgainRole={(role: ClubRole) => navigate('/dashboard/opportunities/new', { state: { postAgainId: role.id } })}
            />
          ) : (
          <>
          {/* Phone header (Figma Opportunities v2): large title, one filters
              button, a search pill, and Open roles | Applied. */}
          {isPhone && (
            <CompactBar ref={compactRef} shown={passedControls} hidden={barHidden} testId="opportunities-compact-header">
              <p className="flex-1 text-center text-[17px] font-semibold text-ink-1">{t('list.title')}</p>
              {showFiltersChip && (
                <div className="absolute right-4 top-1">
                <FiltersButton
                  count={shownFilterCount}
                  label={shownFilterCount > 0 ? t('list.filtersCount', { count: shownFilterCount }) : t('list.filters')}
                  onClick={() => setFiltersOpen(true)}
                />
                </div>
              )}
            </CompactBar>
          )}
          {isPhone && (
          <div ref={controlsRef}>
            <LargeTitleBar
              title={t('list.title')}
              className={showFiltersChip && profile?.role !== 'player' && profile?.role !== 'coach' ? 'pb-3' : undefined /* 12 above the chips where no tabs sit between */}
              leading={user ? <DrawerAvatarButton /> : undefined}
              trailing={showMyRoles ? (
                <IconButton label={t('list.postOpportunity')} onClick={postNew}>
                  <Plus className="h-6 w-6" strokeWidth={2} />
                </IconButton>
              ) : user ? (
                /* Hockia AI header button (Figma B1 178:26); Filters moved to the first quick chip. */
                <span className="relative mr-1">
                  <HockiaAiButton onClick={openAi} />
                </span>
              ) : undefined /* Signed out: the Filters chip is the one way into the sheet (design review 2026-12-11). */}
            />
            {/* One-time tip (rebrand PR 4): in the flow under the mascot, right-aligned,
                so it never covers the tabs, chips or tab bar. Shown once, gone on tap or after 6 s. */}
            {aiTipVisible && (
              <div className="flex justify-end px-4 pb-2">
                {/* The button is a 44 tall hit area (-my/py cancel out); the inner span keeps the 34 tall look. */}
                <button type="button" onClick={dismissAiTip} className="relative -my-[5px] max-w-[260px] py-[5px]" data-testid="hockia-ai-tip">
                  <span className="relative block truncate rounded-[12px] bg-ink-1 px-3 py-2 text-[13px] font-semibold leading-[18px] text-white shadow-float">
                    <span aria-hidden="true" className="absolute -top-1 right-5 h-2.5 w-2.5 rotate-45 rounded-[2px] bg-ink-1" />
                    <span className="relative min-[390px]:hidden">{t('list.aiTipShort')}</span>
                    <span className="relative hidden min-[390px]:inline">{t('list.aiTip')}</span>
                  </span>
                </button>
              </div>
            )}
            {user && profile?.role === 'coach' && (
              /* Coach v2 (Figma D6.2 / D6.4): Roles · Applied · My roles — the
                 last one only for a coach who recruits for their team. */
              <div className="px-5 pb-3">
                <SegmentedControl<'roles' | 'applied' | 'mine'>
                  ariaLabel={t('list.segmentAria')}
                  value={showMyRoles ? 'mine' : phoneTab === 'applied' ? 'applied' : 'roles'}
                  onChange={(v) => {
                    if (v === 'applied') { setCoachView('roles'); setPhoneTab('applied') }
                    else { setPhoneTab('open'); setCoachView(v) }
                  }}
                  options={[
                    { value: 'roles', label: t('list.tabs.open'), shortLabel: t('list.tabs.openShort'), count: isLoading ? undefined : mobileList.length },
                    { value: 'applied', label: t('list.tabs.applied'), count: activeApplicationCount },
                    ...(recruitingCoach ? [{ value: 'mine' as const, label: t('list.tabs.mine'), shortLabel: t('list.tabs.mineShort'), spokenLabel: t('list.tabs.mineSpoken'), count: myOpenRoleCount }] : []),
                  ]}
                />
              </div>
            )}
            {candidateCoach && !isLoading && !fetchError && !showAppliedTab && (
              <p className="px-5 pb-2.5 text-secondary text-ink-2" data-testid="coach-roles-open-line">{coachingRolesOpenLine(phoneBase.length)}</p>
            )}
            {user && profile?.role === 'player' && (
              <div className="px-5 pb-3">
                <SegmentedControl<'open' | 'applied'>
                  ariaLabel={t('list.segmentAria')}
                  value={phoneTab}
                  onChange={setPhoneTab}
                  options={[
                    { value: 'open', label: t('list.tabs.open'), shortLabel: t('list.tabs.openShort'), count: isLoading ? undefined : mobileList.length },
                    { value: 'applied', label: t('list.tabs.applied'), count: activeApplicationCount },
                  ]}
                />
              </div>
            )}
            {/* Quick filters (founder 2026-12-11): Filters, the member's team, the
                countries that have results with their count, then Paid, Housing,
                Flights and "No EU passport needed". Nothing that would show zero. */}
            {showFiltersChip && (
            <div className="-mt-1 flex gap-2 overflow-x-auto px-5 pb-1 pt-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="group" aria-label={t('list.quickFiltersAria')} data-testid="opportunity-quick-chips">
              {isLoading ? (
                [84, 104, 112, 96].map((w, i) => <Skeleton key={i} width={w} height={44} className="shrink-0 rounded-full bg-white" />)
              ) : (
              <>
              {listSet && setLabel && (
                <Chip
                  label={setLabel}
                  selected
                  leading={<X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />}
                  className="flex-row-reverse"
                  aria-label={t('list.set.remove', { name: setLabel })}
                  onClick={() => { void hapticSelection(); clearListSet() }}
                  data-testid="list-set-chip"
                />
              )}
              <Chip
                label={shownFilterCount > 0 ? t('list.filtersCount', { count: shownFilterCount }) : t('list.filters')}
                selected={shownFilterCount > 0}
                leading={shownFilterCount > 0 ? undefined : <SlidersHorizontal className="h-4 w-4" strokeWidth={1.8} />}
                onClick={() => setFiltersOpen(true)}
                data-testid="phone-filters-chip"
              />
              {quickFilters.map((c) => (
                <Chip
                  key={c.key}
                  label={quickFilterLabel(c)}
                  selected={c.selected}
                  onClick={() => { void hapticSelection(); setRoleFilters((f) => toggleQuickFilter(f, c)) }}
                  data-testid={`quick-${c.kind}`}
                />
              ))}
              </>
              )}
            </div>
            )}
          </div>
          )}
          {/* Desktop header (Figma D1 192:770): Display title + "N open opportunities",
              Open roles | Applied on the right. Clubs and recruiting coaches
              keep "Post Opportunity" until the D3 club roles screen lands. */}
          {!isPhone && (
          <div className="mb-7 flex items-center gap-4" data-testid="opportunities-desktop-header">
            <div className="min-w-0 flex-1">
              <h1 className="text-[34px] font-bold leading-[41px] tracking-[-0.015em] text-ink-1">{t('list.title')}</h1>
              <p className="mt-1 text-[16px] leading-[22px] text-ink-2">
                {isUmpire
                  ? t('list.subtitleUmpire')
                  : isLoading || fetchError
                    ? t('list.subtitle')
                    : t('list.subtitleCount', { count: mobileList.length })}
              </p>
            </div>
            {user && (profile?.role === 'player' || profile?.role === 'coach') && (
              <div className="shrink-0">
                <SegmentedControl<'open' | 'applied' | 'mine'>
                  ariaLabel={t('list.segmentAria')}
                  value={showMyRoles ? 'mine' : 'open'}
                  className="[&_button]:whitespace-nowrap [&_button]:px-4"
                  onChange={(v) => {
                    if (v === 'applied') navigate('/opportunities/applications', { state: { from: '/opportunities' } })
                    else setCoachView(v === 'mine' ? 'mine' : 'roles')
                  }}
                  options={[
                    { value: 'open', label: profile.role === 'coach' ? t('list.tabs.opportunities') : t('list.tabs.open'), shortLabel: profile.role === 'coach' ? undefined : t('list.tabs.openShort'), count: mobileList.length },
                    { value: 'applied', label: t('list.tabs.applied'), count: activeApplicationCount },
                    ...(recruitingCoach ? [{ value: 'mine' as const, label: t('list.tabs.mine'), shortLabel: t('list.tabs.mineShort'), spokenLabel: t('list.tabs.mineSpoken'), count: myOpenRoleCount }] : []),
                  ]}
                />
              </div>
            )}
            {user && <HockiaAiButton onClick={openAi} />}
            {canPostOpportunity && !showMyRoles && (
              <Button
                onClick={postNew}
                className="flex-shrink-0 inline-flex items-center gap-1.5 bg-gradient-to-r from-hockia-primary to-hockia-secondary hover:opacity-90"
              >
                <Plus className="w-4 h-4" />
                {t('list.postOpportunity')}
              </Button>
            )}
          </div>
          )}

          {/* Umpire read-only notice: these opportunities are for players and
              coaches, so an umpire can look but not apply. Kept low-key so it
              informs without blocking the browsing. 16 pt under the phone's
              filter chips (iPhone check of 1.3.30, fault 34). */}
          {isUmpire && (
            <div className="mx-5 mb-6 mt-3 flex items-start gap-3 rounded-xl bg-surface-grouped border border-line px-4 py-3 lg:mx-0 lg:mt-0" data-testid="umpire-browse-note">
              <Shield className="w-5 h-5 text-ink-2 flex-shrink-0 mt-0.5" />
              <div className="text-sm text-ink-1">
                <p className="font-medium">{t('list.umpireTitle')}</p>
                <p className="text-ink-2 mt-0.5">
                  {t('list.umpireBody')}
                </p>
              </div>
            </div>
          )}

          {/* Desktop filters (Figma D1 192:784): Filters opens the sheet as a
              floating dialog; the quick chips are the phone ones (selected =
              soft violet). Deep-link filters (?role, ?position, ?applied=mine…)
              keep working and show a clear chip. */}
          {!isPhone && !coachEmpty && !showMyRoles && (
          <div className="mb-9 flex flex-wrap items-center gap-2" role="group" aria-label={t('list.filters')} data-testid="opportunity-desktop-chips">
            <Chip
              label={t('list.filters')}
              selected={activeRoleFilterCount > 0}
              leading={<SlidersHorizontal className="h-4 w-4" strokeWidth={1.8} />}
              onClick={() => setFiltersOpen(true)}
              data-testid="desktop-filters"
            />
            {QUICK_CHIPS.map((c) => {
              const family = c.key === 'women' ? 'women' : c.key === 'men' ? 'men' : c.key === 'mixed' ? 'mixed' : null
              return (
                <Chip
                  key={c.key}
                  label={c.label}
                  selected={isQuickChipOn(roleFilters, c.key)}
                  leading={family ? <span aria-hidden="true" className={`h-2 w-2 rounded-full ${CATEGORY_DOT_CLASSES[family]}`} /> : undefined}
                  onClick={() => setRoleFilters((f) => toggleQuickChip(f, c.key))}
                />
              )
            })}
            {filters.applied === 'mine' && (
              <Chip label={t('list.myApplicationsChip')} selected onClick={() => setFilters((prev) => ({ ...prev, applied: 'all' }))} aria-label={t('list.myApplicationsChipAria')} />
            )}
            {hasActiveFilters && (
              <button type="button" onClick={clearFilters} className="ml-1 text-[14px] font-semibold leading-[19px] text-ink-2 hover:text-brand-primary">{t('list.clearFilters')}</button>
            )}
          </div>
          )}

          {showMyRoles && profile ? (
            <Suspense fallback={<div className="min-h-[40vh]" />}>
              <CoachMyRoles
                profile={profile}
                data={myRoles}
                layout={isPhone ? 'phone' : 'desktop'}
                onPostRole={postNew}
                onEditRole={(role: ClubRole) => editRole(role)}
                onPostAgainRole={(role: ClubRole) => postAgain(role)}
              />
            </Suspense>
          ) : showAppliedTab ? (
            <div className="pt-1" data-testid="applied-tab">
              <MyApplicationsList variant="tab" onBrowse={() => setPhoneTab('open')} />
            </div>
          ) : coachEmpty && isPhone ? (
            <CoachRolesEmptyState
              postedThisYear={coachHistory.postedThisYear}
              recentlyClosed={coachHistory.recentlyClosed}
              ownStatuses={applicationStatuses}
              careerEntryCount={profile?.career_entry_count ?? 0}
              acceptedReferenceCount={profile?.accepted_reference_count ?? 0}
              alertsOn={settings.read('notify_opportunities', true)}
              alertsBusy={settings.busy === 'notify_opportunities'}
              onToggleAlerts={() => void settings.toggle('notify_opportunities', true)}
              onAddCareer={() => navigate('/dashboard/profile/journey')}
              onAskReference={() => navigate('/dashboard/profile/references')}
              onOpenRole={(id) => navigate(`/opportunities/${id}`, navState('opportunities'))}
            />
          ) : (
          <>
          {/* New opportunities banner */}
          {opportunityCount > 0 && (
            <div className="mx-5 mb-6 flex flex-col gap-3 rounded-xl border border-hockia-primary/10 bg-hockia-primary/5 p-4 text-gray-900 sm:flex-row sm:items-center sm:justify-between lg:mx-0">
              <div>
                <p className="font-semibold text-sm">
                  {t('list.newAvailableTitle', { count: opportunityCount })}
                </p>
                <p className="text-sm text-gray-600">
                  {t('list.newAvailableBody', { count: opportunityCount })}
                </p>
              </div>
              <Button
                variant="outline"
                className="border-hockia-primary/20 text-hockia-primary bg-white hover:bg-hockia-primary/5 disabled:opacity-60 flex-shrink-0"
                disabled={isSyncingNewVacancies}
                onClick={handleSyncNewVacancies}
              >
                {isSyncingNewVacancies ? t('list.updating') : t('list.viewLatest')}
              </Button>
            </div>
          )}

          {/* Content */}
          {isLoading ? (
            <div className="columns-1 gap-4 px-5 pt-3 md:columns-2 lg:px-0 lg:pt-0" data-testid="opportunities-loading">
              {(isPhone ? [1, 2, 3] : [1, 2, 3, 4]).map(i => (
                <div key={i} className="break-inside-avoid mb-3 lg:mb-4">
                  <OpportunityCardSkeleton />
                </div>
              ))}
            </div>
          ) : fetchError ? (
            <div className="bg-white rounded-xl p-12 text-center border border-red-100">
              <div className="w-16 h-16 bg-red-50 rounded-full flex items-center justify-center mx-auto mb-4">
                <svg className="w-8 h-8 text-red-400" fill="none" viewBox="0 0 24 24" strokeWidth="1.5" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z" />
                </svg>
              </div>
              <h3 className="text-lg font-semibold text-gray-900 mb-2">{t('list.errorTitle')}</h3>
              <p className="text-gray-600 mb-6">{fetchError}</p>
              <Button
                onClick={() => fetchVacancies({ skipCache: true })}
                className="mx-auto bg-gradient-to-r from-hockia-primary to-hockia-secondary"
              >
                {t('list.tryAgain')}
              </Button>
            </div>
          ) : totalFilteredCount === 0 ? (
            <div className="bg-white rounded-xl p-12 text-center">
              <div className="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-4">
                <span className="text-3xl">🔍</span>
              </div>
              <h3 className="text-lg font-semibold text-gray-900 mb-2">
                {filters.applied === 'mine' ? t('list.emptyAppliedTitle') : t('list.emptyTitle')}
              </h3>
              <p className="text-gray-600 mb-6">
                {filters.applied === 'mine'
                  ? t('list.emptyAppliedBody')
                  : hasActiveFilters
                    ? t('list.emptyFilteredBody')
                    : t('list.emptyBody')}
              </p>
              {hasActiveFilters && (
                <Button onClick={clearFilters} className="mx-auto">
                  {t('list.clearFiltersButton')}
                </Button>
              )}
              {/* Posting an opportunity is recruiter-only.
                  - Clubs: always.
                  - Coaches: only when coach_recruits_for_team is true.
                  Without the coach gate, candidate-only coaches saw the
                  CTA and got bounced by CoachDashboard's tab=opportunities
                  redirect — confusing dead-end. */}
              {canPostOpportunity && (
                <div className="mt-4 pt-4 border-t border-gray-100">
                  <p className="text-sm text-gray-500 mb-3">
                    {profile?.role === 'coach'
                      ? t('list.postHintCoach')
                      : t('list.postHintClub')}
                  </p>
                  <Button
                    onClick={postNew}
                    className="mx-auto inline-flex items-center gap-1.5 bg-gradient-to-r from-hockia-primary to-hockia-secondary"
                  >
                    <Plus className="w-4 h-4" />
                    {t('list.postOpportunityButton')}
                  </Button>
                </div>
              )}
            </div>
          ) : (
            /* Flat newest-first feed — App Store-style masonry bento.
               Tiles flow into columns at their natural height, so a
               richly-completed opportunity reads taller than a sparse
               one and the feed never looks like a repetitive list. */
                        <>
              {/* Phone (Figma O1): featured role → themed rails → all open roles. Tap → detail; Apply → sheet. */}
              {isPhone && (
              <div>
              {featured && (() => {
                const d = describeRole(featured)
                return (
                  <div className="px-5 pt-3">
                    <FeaturedRoleCard vacancy={featured} clubName={d.identity.displayName} clubLogo={d.identity.displayLogo} countryFlag={d.flag} league={d.league} palette={d.palette} onOpen={() => navigate(`/opportunities/${featured.id}`, navState('opportunities'))} />
                  </div>
                )
              })()}
              {rails.map((rail) => (
                <RoleRail key={rail.key} title={rail.title} subtitle={rail.subtitle} onSeeAll={() => seeAll(rail.key)} testId={`rail-${rail.key}`}>
                  {rail.roles.map((v) => {
                    const d = describeRole(v)
                    return <RailCard key={v.id} data={{ vacancy: v, clubName: d.identity.displayName, clubLogo: d.identity.displayLogo, palette: d.palette }} countryName={countryLabel(v.location_country?.trim()) || null} onOpen={() => navigate(`/opportunities/${v.id}`, navState('opportunities'))} />
                  })}
                </RoleRail>
              ))}
              {(() => {
                const renderCard = (vacancy: Vacancy) => {
                  const { identity, flag, league } = describeRole(vacancy)
                  return (
                    <RoleCard
                      key={vacancy.id}
                      vacancy={vacancy}
                      clubName={identity.displayName}
                      clubLogo={identity.displayLogo}
                      publisherRole={identity.hiringClub ? 'club' : 'coach'}
                      postedBy={identity.kind === 'coach-for-club' && identity.postedBy ? { name: identity.postedBy.name, avatar: identity.postedBy.avatar } : null}
                      countryFlag={flag}
                      league={league}
                      applied={appliedSet.has(vacancy.id)}
                      appliedAt={appliedAt[vacancy.id] ?? null}
                      onOpen={() => navigate(`/opportunities/${vacancy.id}`, navState('opportunities'))}
                    />
                  )
                }
                const sortControl = (
                  <button type="button" onClick={() => setSortOpen(true)} aria-label={t('list.sortAria', { current: sort === 'deadline' ? t('list.sortClosingSoon') : t('list.sortNewest') })} className="-my-3 -mr-2 flex min-h-[44px] shrink-0 items-center gap-1 px-2 text-[14px] font-semibold leading-[19px] text-brand-primary" data-testid="opportunity-sort">
                    {sort === 'deadline' ? t('list.sortClosingSoon') : t('list.sortNewest')}
                    <ChevronDown className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                  </button>
                )
                if (mobileList.length === 0) {
                  return (
                    <div className="px-5 pt-6" data-testid="opportunities-no-match">
                      <h2 className="break-words text-title text-ink-1">{noMatchTitle}</h2>
                      {loosened.length > 0 ? (
                        <>
                          <p className="mt-1 text-secondary text-ink-2">{t('list.noMatchBody')}</p>
                          <ul className="mt-4 flex flex-col gap-3">
                            {loosened.map((set) => (
                              <li key={set.key}>
                                <button type="button" onClick={() => setRoleFilters(set.filters)} className="flex min-h-[64px] w-full items-center gap-3 rounded-[20px] bg-surface-subtle px-4 py-3 text-left active:bg-surface-muted-pressed" data-testid={`loosened-${set.key}`}>
                                  <span className="min-w-0 flex-1">
                                    <span className="block truncate text-row font-semibold text-ink-1">{loosenedLabel(set.key, set.filters)}</span>
                                    <span className="block text-secondary text-ink-2">{t('list.openCount', { count: set.count })}</span>
                                  </span>
                                  <ChevronRight className="h-[18px] w-[18px] shrink-0 text-ink-3" strokeWidth={1.8} aria-hidden="true" />
                                </button>
                              </li>
                            ))}
                          </ul>
                        </>
                      ) : (
                        <button type="button" onClick={() => { if (listSet && countActiveRoleFilters(roleFilters) === 0) clearListSet(); else setRoleFilters(EMPTY_ROLE_FILTERS) }} className="-ml-2 mt-1 flex min-h-[44px] items-center px-2 text-row font-semibold text-hockia-primary" data-testid="no-match-way-out">{listSet && setLabel && countActiveRoleFilters(roleFilters) === 0 ? t('list.set.remove', { name: setLabel }) : t('list.resetFilters')}</button>
                      )}
                    </div>
                  )
                }
                if (!phoneSections) {
                  return (
                    <>
                      {structured && (
                        <div ref={allRolesRef} className="flex items-end px-5 pb-3 pt-7 [scroll-margin-top:12px]">
                          <h2 className="flex-1 text-title text-ink-1">{t('list.allOpen')}</h2>
                          {sortControl}
                        </div>
                      )}
                      <div className="flex flex-col gap-3 px-5">{mobileList.map(renderCard)}</div>
                    </>
                  )
                }
                const hasForYou = sections.forYou.length > 0
                return (
                  <div data-testid="opportunities-sections">
                    {hasForYou && (
                      <section data-testid="section-for-you">
                        <div className="px-5 pb-3 pt-5">
                          <h2 className="text-title text-ink-1">{t('list.forYou')}</h2>
                          <p className="text-secondary text-ink-2">{t('list.forYouSubtitle')}</p>
                        </div>
                        <div className="flex flex-col gap-3 px-5">{sections.forYou.map(renderCard)}</div>
                      </section>
                    )}
                    {sections.more.length > 0 && (
                      <section data-testid="section-more">
                        <div ref={allRolesRef} className="flex items-start gap-3 px-5 pb-3 pt-5 [scroll-margin-top:12px]">
                          <div className="min-w-0 flex-1">
                            {/* Without a "For you" above there is nothing to be "more" than: no heading, only the sort. */}
                            {hasForYou && <h2 className="text-title text-ink-1">{t('list.more')}</h2>}
                            {hasForYou && teamShown && <p className="text-secondary text-ink-2">{t(`list.moreSubtitleTeam.${teamShown}`)}</p>}
                          </div>
                          {sortControl}
                        </div>
                        <div className="flex flex-col gap-3 px-5">{sections.more.map(renderCard)}</div>
                      </section>
                    )}
                    {teamShown && phoneBase.length > mobileList.length && (
                      <div className="px-5 pt-5 text-center" data-testid="opportunities-showing">
                        <p className="text-secondary text-ink-2">{t(`list.showing.${teamShown}`, { count: mobileList.length })}</p>
                        <button type="button" onClick={() => setRoleFilters(EMPTY_ROLE_FILTERS)} className="mx-auto flex min-h-[44px] items-center px-3 text-row font-semibold text-hockia-primary" data-testid="opportunities-see-all">{t('list.seeAllCount', { count: phoneBase.length })}</button>
                      </div>
                    )}
                    {/* A coach with the alert on has no "Alert on" card while coaching opportunities are listed:
                        a quiet row says so and lets them turn it off (founder 2026-12-11). */}
                    {profile?.role === 'coach' && settings.read('notify_opportunities', true) && (
                      <div className="mx-5 mt-5 flex items-center gap-3 border-t border-line pt-3" data-testid="coach-alert-row">
                        <p className="min-w-0 flex-1 text-secondary text-ink-2">{t('coachEmpty.listRow')}</p>
                        <button type="button" disabled={settings.busy === 'notify_opportunities'} onClick={() => void settings.toggle('notify_opportunities', true)} className="flex min-h-[44px] shrink-0 items-center px-1 text-row font-semibold text-hockia-primary disabled:opacity-50" data-testid="coach-alert-row-off">
                          {t('coachEmpty.turnOff')}
                        </button>
                      </div>
                    )}
                  </div>
                )
              })()}
              </div>
              )}
              {/* Desktop (Figma D1 192:755): wide featured → paged rails → All open roles in 3 columns (2 at 1024–1199). */}
              {!isPhone && (
              <div className="flex flex-col gap-9" data-testid="opportunities-desktop">
                {featured && (() => {
                  const d = describeRole(featured)
                  return <FeaturedRoleCard layout="wide" vacancy={featured} clubName={d.identity.displayName} clubLogo={d.identity.displayLogo} countryFlag={d.flag} league={d.league} palette={d.palette} onOpen={() => navigate(`/opportunities/${featured.id}`, navState('opportunities'))} />
                })()}
                {rails.map((rail) => (
                  <RoleRailDesktop
                    key={rail.key}
                    title={rail.title}
                    subtitle={rail.subtitle}
                    onSeeAll={() => seeAll(rail.key)}
                    testId={`rail-${rail.key}`}
                    cards={rail.roles.map((v) => {
                      const d = describeRole(v)
                      return <RailCard key={v.id} fluid data={{ vacancy: v, clubName: d.identity.displayName, clubLogo: d.identity.displayLogo, palette: d.palette }} countryName={countryLabel(v.location_country?.trim()) || null} onOpen={() => navigate(`/opportunities/${v.id}`, navState('opportunities'))} />
                    })}
                  />
                ))}
                <div ref={allRolesRef} className="[scroll-margin-top:96px]">
                  {structured && mobileList.length > 0 && (
                    <div className="flex items-end pb-3.5">
                      <h2 className="flex-1 text-title text-ink-1">{t('list.allOpen')}</h2>
                      <span className="text-[14px] font-semibold leading-[19px] text-brand-primary">{sort === 'deadline' ? t('list.sortClosingSoon') : t('list.sortNewest')}</span>
                    </div>
                  )}
                  {mobileList.length === 0 ? (
                    <div className="rounded-[24px] bg-white py-12 text-center">
                      <p className="text-row font-semibold text-ink-1">{t('list.noMatch')}</p>
                      <button type="button" onClick={() => setRoleFilters(EMPTY_ROLE_FILTERS)} className="mt-2 text-row font-semibold text-hockia-primary hover:underline">{t('list.resetFilters')}</button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-4 min-[1200px]:grid-cols-3">
                      {mobileList.map((vacancy) => {
                        const { identity, flag, league } = describeRole(vacancy)
                        return (
                          <RoleCard
                            key={vacancy.id}
                            vacancy={vacancy}
                            clubName={identity.displayName}
                            clubLogo={identity.displayLogo}
                            publisherRole={identity.hiringClub ? 'club' : 'coach'}
                            postedBy={identity.kind === 'coach-for-club' && identity.postedBy ? { name: identity.postedBy.name, avatar: identity.postedBy.avatar } : null}
                            countryFlag={flag}
                            league={league}
                            applied={userApplications.includes(vacancy.id)}
                            appliedAt={appliedAt[vacancy.id] ?? null}
                            onOpen={() => navigate(`/opportunities/${vacancy.id}`, navState('opportunities'))}
                          />
                        )
                      })}
                    </div>
                  )}
                </div>
              </div>
              )}
            </>
          )}
          </>
          )}
          </>
          )}
        </main>
      </div>

      <OpportunityFiltersSheet
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        value={roleFilters}
        onApply={setRoleFilters}
        countFor={(draft) => applyRoleFilters(phoneBase, draft, viewerIsEuEligible).length}
        passportHint={passportHint}
        base={phoneBase}
        viewerIsEuEligible={viewerIsEuEligible}
        hideType={profile?.role === 'player' || candidateCoach}
      />

      {/* Sort by (founder 2026-12-11): Newest or Closing soon, the current one checked. */}
      <BottomSheet open={sortOpen} onClose={() => setSortOpen(false)} ariaLabel={t('list.sortBy')}>
        <div className="px-5 pb-3 pt-1" data-testid="opportunity-sort-sheet">
          <h2 className="pb-2 text-title text-ink-1">{t('list.sortBy')}</h2>
          {([['newest', t('list.sortNewest')], ['deadline', t('list.sortClosingSoon')]] as const).map(([value, label]) => {
            const current = (sort === 'deadline' ? 'deadline' : 'newest') === value
            return (
              <button key={value} type="button" aria-pressed={current} onClick={() => { setSort(value); setSortOpen(false) }} className={`flex min-h-[56px] w-full items-center gap-3 text-left text-row ${current ? 'font-semibold text-brand-primary' : 'font-semibold text-ink-1'}`} data-testid={`sort-${value}`}>
                <span className="flex-1">{label}</span>
                {current && <Check className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />}
              </button>
            )
          })}
        </div>
      </BottomSheet>


    </>
  )
}
