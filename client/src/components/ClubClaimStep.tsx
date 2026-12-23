/**
 * ClubClaimStep - Club onboarding step for claiming/creating a club
 * 
 * Flow: Country → Region (if applicable) → Club → Leagues
 * 
 * Supports:
 * - Countries WITH regions (Argentina, Australia)
 * - Countries WITHOUT regions (England, Italy, Germany)
 * - Gender-independent league dropdowns (same options for men/women)
 * - Escape hatch: "None / Not applicable" and "Other"
 */

import { useState, useEffect, useMemo } from 'react'
import { useBackGuard } from '@/hooks/useBackGuard'
import { Search, Building2, MapPin, Trophy, Plus, CheckCircle, ChevronRight } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { logger } from '@/lib/logger'
import { normalizeClubNameCasing } from '@/lib/clubNameCasing'
import { Button } from '@/components'
import ClubClaimConfirmModal from './ClubClaimConfirmModal'
import { useOnboardingT } from '@/i18n/ns/onboarding'
import { SearchClearButton } from '@/components/ui/SearchClearButton'

interface Region {
  id: number
  name: string
  slug: string
  country_id: number
  logical_id: string | null
}

interface League {
  id: number
  name: string
  tier: number | null
  logical_id: string | null
}

interface WorldClub {
  id: string
  club_id: string
  club_name: string
  is_claimed: boolean
  province_id: number | null
}

interface WorldCountry {
  country_id: number | null
  country_code: string | null
  country_name: string | null
  flag_emoji: string | null
  region: string | null
  has_regions: boolean | null
  total_leagues: number | null
  total_clubs: number | null
}

export interface ClubClaimResult {
  mode: 'claimed' | 'created' | 'skipped'
  worldClubId?: string
  clubName: string
  countryId: number
  countryName: string
  regionId?: number
  regionName?: string
  menLeagueId?: number | null
  womenLeagueId?: number | null
  menLeagueName?: string | null
  womenLeagueName?: string | null
}

interface ClubClaimStepProps {
  onComplete: (result: ClubClaimResult) => void
  onSkip: () => void
  profileId: string
}

export default function ClubClaimStep({ onComplete, onSkip, profileId }: ClubClaimStepProps) {
  const t = useOnboardingT()
  // State - flow can skip 'region' step for countries without regions
  const [step, setStep] = useState<'country' | 'region' | 'club' | 'leagues'>('country')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  // Last-mile confirmation gate before the claim RPC fires. Prevents
  // accidental impersonation and puts the user on notice that
  // misrepresentation is a terms violation. The RPC itself does NOT
  // validate authority — the modal is the deterrent.
  const [showClaimConfirm, setShowClaimConfirm] = useState(false)
  
  // Data
  const [countries, setCountries] = useState<WorldCountry[]>([])
  const [regions, setRegions] = useState<Region[]>([])
  const [leagues, setLeagues] = useState<League[]>([])
  const [clubs, setClubs] = useState<WorldClub[]>([])
  
  // Selections
  const [selectedCountry, setSelectedCountry] = useState<WorldCountry | null>(null)
  const [selectedRegion, setSelectedRegion] = useState<Region | null>(null)
  const [selectedClub, setSelectedClub] = useState<WorldClub | null>(null)
  const [isCreatingNew, setIsCreatingNew] = useState(false)
  const [regionSkipped, setRegionSkipped] = useState(false)
  const [newClubName, setNewClubName] = useState('')
  const [menLeagueId, setMenLeagueId] = useState<number | null>(null)
  const [womenLeagueId, setWomenLeagueId] = useState<number | null>(null)
  
  // Search
  const [clubSearch, setClubSearch] = useState('')
  const [countrySearch, setCountrySearch] = useState('')

  // Fetch the FULL country list on mount — never GATED on
  // world_countries_with_directory, which only contains countries that
  // already have World content. That gating dead-ended every club in an
  // unmapped country (e.g. Scotland, Ireland): the country never appeared,
  // so the club could neither be found nor created. A legitimate country
  // must always be selectable. The view is still used — but only as a small
  // per-country stats lookup (has_regions / league / club counts, one row
  // per country WITH content) merged over the full list, instead of pulling
  // every world_provinces + world_leagues row to count client-side.
  useEffect(() => {
    const fetchCountries = async () => {
      try {
        setLoading(true)
        const [countriesRes, statsRes] = await Promise.all([
          supabase.from('countries').select('id, code, name, flag_emoji, region').order('name'),
          supabase
            .from('world_countries_with_directory')
            .select('country_id, has_regions, total_leagues, total_clubs'),
        ])

        if (countriesRes.error) throw countriesRes.error
        // Stats are enrichment only — a fetch failure must not block
        // country selection, so it degrades to zero-content defaults.
        const statsByCountry = new Map(
          (statsRes.data || []).map(s => [s.country_id, s]),
        )

        setCountries(
          (countriesRes.data || []).map(c => {
            const stats = statsByCountry.get(c.id)
            return {
              country_id: c.id,
              country_code: c.code,
              country_name: c.name,
              flag_emoji: c.flag_emoji,
              region: c.region,
              has_regions: stats?.has_regions ?? false,
              total_leagues: stats?.total_leagues ?? 0,
              total_clubs: stats?.total_clubs ?? null,
            }
          }),
        )
      } catch (err) {
        logger.error('[ClubClaimStep] Failed to fetch countries:', err)
        setError(t('claim.errors.countries'))
      } finally {
        setLoading(false)
      }
    }
    fetchCountries()
    // Once on mount: a language change must not refetch the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Handle country selection
  const handleCountrySelect = async (country: WorldCountry) => {
    if (!country.country_id) return
    setSelectedCountry(country)
    setLoading(true)
    setError('')
    
    try {
      if (country.has_regions) {
        // Fetch regions for this country
        const { data, error } = await supabase
          .from('world_provinces')
          .select('id, name, slug, country_id, logical_id')
          .eq('country_id', country.country_id)
          .order('display_order')

        if (error) throw error
        setRegions(data || [])
        setStep('region')
      } else {
        // No regions - fetch leagues directly for country
        await fetchLeaguesForLocation(country.country_id, null)
        // Also fetch clubs for this country
        const { data: clubsData, error: clubsError } = await supabase
          .from('world_clubs')
          .select('id, club_id, club_name, is_claimed, province_id')
          .eq('country_id', country.country_id)
          .is('province_id', null)
          .order('club_name')

        if (clubsError) throw clubsError
        setClubs(clubsData || [])
        setStep('club')
      }
    } catch (err) {
      logger.error('[ClubClaimStep] Failed to process country:', err)
      setError(t('claim.errors.countryData'))
    } finally {
      setLoading(false)
    }
  }

  // Handle region selection
  const handleRegionSelect = async (region: Region) => {
    if (!selectedCountry?.country_id) return
    setSelectedRegion(region)
    setLoading(true)
    setError('')
    
    try {
      // Fetch leagues and clubs for this region
      await fetchLeaguesForLocation(selectedCountry.country_id, region.id)
      
      const { data: clubsData, error: clubsError } = await supabase
        .from('world_clubs')
        .select('id, club_id, club_name, is_claimed, province_id')
        .eq('province_id', region.id)
        .order('club_name')

      if (clubsError) throw clubsError
      setClubs(clubsData || [])
      setStep('club')
    } catch (err) {
      logger.error('[ClubClaimStep] Failed to process region:', err)
      setError(t('claim.errors.regionClubs'))
    } finally {
      setLoading(false)
    }
  }

  // Handle region skip - "My region isn't listed" (dashed card at bottom of region list)
  const handleRegionSkip = async () => {
    if (!selectedCountry?.country_id) return
    setRegionSkipped(true)
    setSelectedRegion(null)
    setLoading(true)
    setError('')

    try {
      // Fetch country-level leagues (province_id IS NULL)
      // For Argentina this returns [] since all leagues are Buenos Aires-scoped — that's fine
      await fetchLeaguesForLocation(selectedCountry.country_id, null)

      // Go directly to create-new mode (no clubs to browse without a region)
      setSelectedClub(null)
      setIsCreatingNew(true)
      setStep('leagues')
    } catch (err) {
      logger.error('[ClubClaimStep] Failed to process region skip:', err)
      setError(t('claim.errors.data'))
    } finally {
      setLoading(false)
    }
  }

  // Fetch leagues using the RPC function
  const fetchLeaguesForLocation = async (countryId: number, regionId: number | null) => {
     
    const { data, error } = await supabase.rpc('get_leagues_for_location', {
      p_country_id: countryId,
      p_region_id: regionId ?? undefined
    }) as { data: League[] | null; error: Error | null }
    
    if (error) throw error
    setLeagues(data || [])
  }

  const handleClubSelect = (club: WorldClub) => {
    if (club.is_claimed) {
      setError(t('claim.errors.alreadyClaimed'))
      return
    }
    setSelectedClub(club)
    setIsCreatingNew(false)
    setStep('leagues')
  }

  const handleCreateNew = () => {
    setSelectedClub(null)
    setIsCreatingNew(true)
    setStep('leagues')
  }

  const handleBack = () => {
    setError('')
    if (step === 'leagues') {
      if (regionSkipped) {
        // Came from region skip — go back to region selection
        setStep('region')
        setRegionSkipped(false)
        setIsCreatingNew(false)
        setNewClubName('')
        setMenLeagueId(null)
        setWomenLeagueId(null)
        setLeagues([])
        setClubs([])
      } else {
        setStep('club')
        setSelectedClub(null)
        setIsCreatingNew(false)
        setMenLeagueId(null)
        setWomenLeagueId(null)
      }
    } else if (step === 'club') {
      if (selectedCountry?.has_regions) {
        setStep('region')
        setSelectedRegion(null)
        setClubs([])
        setLeagues([])
      } else {
        setStep('country')
        setSelectedCountry(null)
        setClubs([])
        setLeagues([])
      }
    } else if (step === 'region') {
      setStep('country')
      setSelectedCountry(null)
      setRegions([])
    }
  }
  useBackGuard(step !== 'country', handleBack)

  const handleConfirm = async () => {
    if (!selectedCountry?.country_id) return
    
    setLoading(true)
    setError('')
    
    try {
      if (selectedClub) {
        // Claim existing club
         
        const { data, error } = await supabase.rpc('claim_world_club', {
          p_world_club_id: selectedClub.id,
          p_profile_id: profileId,
          p_men_league_id: menLeagueId ?? undefined,
          p_women_league_id: womenLeagueId ?? undefined,
        }) as { data: { success: boolean; error?: string } | null; error: Error | null }

        if (error) throw error
        if (data && !data.success) {
          throw new Error(data.error || t('claim.errors.claimFailed'))
        }

        const menLeague = leagues.find(l => l.id === menLeagueId)
        const womenLeague = leagues.find(l => l.id === womenLeagueId)

        onComplete({
          mode: 'claimed',
          worldClubId: selectedClub.id,
          clubName: selectedClub.club_name,
          countryId: selectedCountry.country_id,
          countryName: selectedCountry.country_name || '',
          regionId: selectedRegion?.id,
          regionName: selectedRegion?.name,
          menLeagueId,
          womenLeagueId,
          menLeagueName: menLeague?.name || null,
          womenLeagueName: womenLeague?.name || null,
        })
      } else if (isCreatingNew && newClubName.trim()) {
        // Create and claim new club
         
        const { data, error } = await supabase.rpc('create_and_claim_world_club', {
          p_club_name: normalizeClubNameCasing(newClubName),
          p_country_id: selectedCountry.country_id,
          p_province_id: selectedRegion?.id ?? undefined,
          p_profile_id: profileId,
          p_men_league_id: menLeagueId ?? undefined,
          p_women_league_id: womenLeagueId ?? undefined,
        }) as { data: { success: boolean; error?: string; club_id?: string } | null; error: Error | null }

        if (error) throw error
        if (data && !data.success) {
          throw new Error(data.error || t('claim.errors.createFailed'))
        }

        const menLeague = leagues.find(l => l.id === menLeagueId)
        const womenLeague = leagues.find(l => l.id === womenLeagueId)

        onComplete({
          mode: 'created',
          worldClubId: data?.club_id,
          // Same casing the directory stores (server rule, lib/clubNameCasing mirror).
          clubName: normalizeClubNameCasing(newClubName),
          countryId: selectedCountry.country_id,
          countryName: selectedCountry.country_name || '',
          regionId: selectedRegion?.id,
          regionName: selectedRegion?.name,
          menLeagueId,
          womenLeagueId,
          menLeagueName: menLeague?.name || null,
          womenLeagueName: womenLeague?.name || null,
        })
      }
    } catch (err) {
      logger.error('[ClubClaimStep] Claim/create failed:', err)
      setError(err instanceof Error ? err.message : t('claim.errors.generic'))
    } finally {
      setLoading(false)
    }
  }

  // Filtered clubs based on search
  const filteredClubs = useMemo(() => {
    if (!clubSearch.trim()) return clubs
    const query = clubSearch.toLowerCase()
    return clubs.filter(c => c.club_name.toLowerCase().includes(query))
  }, [clubs, clubSearch])

  // Determine progress steps based on whether country has regions
  const getProgressSteps = () => {
    if (regionSkipped) {
      return ['country', 'leagues']
    }
    if (!selectedCountry || selectedCountry.has_regions) {
      return ['country', 'region', 'club', 'leagues']
    }
    return ['country', 'club', 'leagues']
  }

  const progressSteps = getProgressSteps()
  const currentStepIndex = progressSteps.indexOf(step)

  return (
    <div className="max-w-2xl mx-auto">
      {/* Progress indicator */}
      <div className="flex items-center justify-center gap-2 mb-8">
        {progressSteps.map((s, i) => (
          <div key={s} className="flex items-center">
            <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium ${
              step === s 
                ? 'bg-hockia-primary text-white' 
                : i < currentStepIndex
                  ? 'bg-green-500 text-white'
                  : 'bg-gray-200 text-gray-500'
            }`}>
              {i < currentStepIndex ? '✓' : i + 1}
            </div>
            {i < progressSteps.length - 1 && <div className={`w-8 h-0.5 ${
              i < currentStepIndex ? 'bg-green-500' : 'bg-gray-200'
            }`} />}
          </div>
        ))}
      </div>

      {error && (
        <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-lg">
          <p className="text-sm text-red-600">{error}</p>
        </div>
      )}

      {/* Step 1: Country */}
      {step === 'country' && (
        <div className="space-y-6">
          <div className="text-center mb-8">
            <h2 className="text-2xl font-bold text-gray-900 mb-2">{t('claim.country.title')}</h2>
            <p className="text-gray-600">{t('claim.country.subtitle')}</p>
          </div>

          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map(i => (
                <div key={i} className="animate-pulse h-16 bg-gray-100 rounded-xl" />
              ))}
            </div>
          ) : (
            <div className="space-y-3">
              {/* The list is now every country, so a filter is essential. */}
              <div className="relative">
              <input
                type="search"
                value={countrySearch}
                onChange={e => setCountrySearch(e.target.value)}
                placeholder={t('claim.country.searchPlaceholder')}
                aria-label={t('claim.country.searchLabel')}
                autoComplete="off"
                className="w-full rounded-xl border border-gray-300 py-3 pl-4 pr-11 placeholder-shown:pr-3 focus:border-transparent focus-visible:ring-2 focus-visible:ring-hockia-primary"
              />
              <SearchClearButton value={countrySearch} onClear={() => setCountrySearch('')} />
              </div>
              {countries
                .filter(country =>
                  !countrySearch.trim() ||
                  (country.country_name ?? '').toLowerCase().includes(countrySearch.trim().toLowerCase())
                )
                .map(country => (
                <button
                  key={country.country_id ?? 0}
                  onClick={() => handleCountrySelect(country)}
                  className="w-full flex items-center gap-4 p-4 bg-white border border-gray-200 rounded-xl hover:border-hockia-primary hover:bg-hockia-primary/5 transition-all"
                >
                  <div className="w-10 h-10 rounded-full overflow-hidden border border-gray-200 flex-shrink-0">
                    <img
                      src={`https://flagcdn.com/w80/${(country.country_code ?? 'xx').toLowerCase()}.png`}
                      alt={country.country_name ? t('claim.country.flagAlt', { country: country.country_name }) : t('claim.country.flagAltUnknown')}
                      className="w-full h-full object-cover"
                      onError={(e) => {
                        const target = e.currentTarget;
                        target.style.display = 'none';
                        const span = document.createElement('span');
                        span.className = 'text-2xl';
                        span.textContent = country.flag_emoji || '🏳️';
                        const parent = target.parentElement!;
                        parent.replaceChildren(span);
                        parent.className = 'w-10 h-10 bg-gray-100 rounded-full flex items-center justify-center';
                      }}
                    />
                  </div>
                  <div className="flex-1 text-left">
                    <span className="font-medium text-gray-900">{country.country_name}</span>
                    <span className="text-sm text-gray-500 ml-2">
                      {(country.total_leagues ?? 0) > 0
                        ? t('claim.country.leagues', { count: country.total_leagues ?? 0 })
                        : t('claim.country.noLeagues')}
                    </span>
                  </div>
                  <ChevronRight className="w-5 h-5 text-gray-400" />
                </button>
              ))}
            </div>
          )}

          <div className="pt-4 border-t border-gray-200">
            <button
              onClick={onSkip}
              className="w-full py-3 text-gray-600 hover:text-gray-900 text-sm"
            >
              {t('claim.country.skip')}
            </button>
          </div>
        </div>
      )}

      {/* Step 2: Region (only for countries with regions) */}
      {step === 'region' && selectedCountry && (
        <div className="space-y-6">
          <div className="text-center mb-8">
            <div className="flex items-center justify-center gap-2 text-sm text-gray-500 mb-2">
              <img
                src={`https://flagcdn.com/w40/${(selectedCountry.country_code ?? 'xx').toLowerCase()}.png`}
                alt=""
                className="w-5 h-4 object-cover rounded-sm"
              />
              <span>{selectedCountry.country_name}</span>
            </div>
            <h2 className="text-2xl font-bold text-gray-900 mb-2">{t('claim.region.title')}</h2>
            <p className="text-gray-600">{t('claim.region.subtitle')}</p>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {[1, 2, 3, 4].map(i => (
                <div key={i} className="animate-pulse h-16 bg-gray-100 rounded-xl" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {regions.map(region => (
                <button
                  key={region.id}
                  onClick={() => handleRegionSelect(region)}
                  className="flex items-center gap-3 p-4 bg-white border border-gray-200 rounded-xl hover:border-hockia-primary hover:bg-hockia-primary/5 transition-all text-left"
                >
                  <div className="w-10 h-10 bg-surface-muted rounded-full flex items-center justify-center">
                    <MapPin className="w-5 h-5 text-ink-2" />
                  </div>
                  <span className="font-medium text-gray-900">{region.name}</span>
                </button>
              ))}
            </div>
          )}

          <div className="pt-2">
            <button
              onClick={handleRegionSkip}
              className="flex items-center gap-3 w-full p-4 bg-white border-2 border-dashed border-gray-300 rounded-xl hover:border-hockia-primary hover:bg-hockia-primary/5 transition-all text-left"
            >
              <div className="w-10 h-10 bg-gray-100 rounded-full flex items-center justify-center flex-shrink-0">
                <Plus className="w-5 h-5 text-gray-600" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-medium text-gray-900">{t('claim.region.notListed')}</div>
                <div className="text-sm text-gray-500">{t('claim.region.createNew')}</div>
              </div>
            </button>
          </div>

          <button
            onClick={handleBack}
            className="w-full py-3 text-gray-600 hover:text-gray-900 text-sm"
          >
            {t('claim.region.back')}
          </button>
        </div>
      )}

      {/* Step 3: Club selection */}
      {step === 'club' && (
        <div className="space-y-6">
          <div className="text-center mb-8">
            <div className="flex items-center justify-center gap-2 text-sm text-gray-500 mb-2">
              <img
                src={`https://flagcdn.com/w40/${(selectedCountry?.country_code ?? 'xx').toLowerCase()}.png`}
                alt=""
                className="w-5 h-4 object-cover rounded-sm"
              />
              <span>{selectedCountry?.country_name}</span>
              {selectedRegion && (
                <>
                  <span>/</span>
                  <span>{selectedRegion.name}</span>
                </>
              )}
            </div>
            <h2 className="text-2xl font-bold text-gray-900 mb-2">{t('claim.club.title')}</h2>
            <p className="text-gray-600">{t('claim.club.subtitle')}</p>
          </div>

          {/* Search */}
          <div className="relative">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
            <input
              type="search"
              placeholder={t('claim.club.searchPlaceholder')}
              value={clubSearch}
              onChange={(e) => setClubSearch(e.target.value)}
              className="w-full pl-12 pr-11 placeholder-shown:pr-3 py-3 border border-gray-200 rounded-xl focus-visible:ring-2 focus-visible:ring-hockia-primary focus:border-transparent"
              autoComplete="off"
              enterKeyHint="search"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
            />
            <SearchClearButton value={clubSearch} onClear={() => setClubSearch('')} />
          </div>

          {/* Club list */}
          <div className="max-h-64 overflow-y-auto space-y-2">
            {filteredClubs.length === 0 ? (
              <p className="text-center text-gray-500 py-4">{selectedRegion ? t('claim.club.emptyRegion') : t('claim.club.emptyCountry')}</p>
            ) : (
              filteredClubs.map(club => (
                <button
                  key={club.id}
                  onClick={() => handleClubSelect(club)}
                  disabled={club.is_claimed}
                  className={`w-full flex items-center gap-3 p-4 bg-white border rounded-xl transition-all text-left ${
                    club.is_claimed 
                      ? 'border-gray-100 opacity-50 cursor-not-allowed' 
                      : 'border-gray-200 hover:border-hockia-primary hover:bg-hockia-primary/5'
                  }`}
                >
                  <div className="w-10 h-10 bg-gray-100 rounded-full flex items-center justify-center">
                    <Building2 className="w-5 h-5 text-gray-600" />
                  </div>
                  <div className="flex-1">
                    <span className="font-medium text-gray-900">{club.club_name}</span>
                    {club.is_claimed && (
                      <span className="ml-2 text-xs text-ink-2 bg-surface-muted px-2 py-0.5 rounded-full">{t('claim.club.claimed')}</span>
                    )}
                  </div>
                </button>
              ))
            )}
          </div>

          {/* Create new club button */}
          <button
            onClick={handleCreateNew}
            className="w-full flex items-center justify-center gap-2 p-4 border-2 border-dashed border-gray-300 rounded-xl text-gray-600 hover:border-hockia-primary hover:text-hockia-primary transition-all"
          >
            <Plus className="w-5 h-5" />
            <span>{t('claim.club.notListed')}</span>
          </button>

          <button
            onClick={handleBack}
            className="w-full py-3 text-gray-600 hover:text-gray-900 text-sm"
          >
            {selectedCountry?.has_regions ? t('claim.club.backToRegion') : t('claim.club.backToCountry')}
          </button>
        </div>
      )}

      {/* Step 4: Leagues */}
      {step === 'leagues' && (
        <div className="space-y-6">
          <div className="text-center mb-8">
            <div className="flex items-center justify-center gap-2 text-sm text-gray-500 mb-2">
              <img
                src={`https://flagcdn.com/w40/${(selectedCountry?.country_code ?? 'xx').toLowerCase()}.png`}
                alt=""
                className="w-5 h-4 object-cover rounded-sm"
              />
              <span>{selectedCountry?.country_name}</span>
              {selectedRegion && (
                <>
                  <span>/</span>
                  <span>{selectedRegion.name}</span>
                </>
              )}
            </div>
            <h2 className="text-2xl font-bold text-gray-900 mb-2">
              {isCreatingNew ? t('claim.leagues.createTitle') : t('claim.leagues.claimTitle', { clubName: selectedClub?.club_name })}
            </h2>
            <p className="text-gray-600">
              {leagues.length > 0
                ? t('claim.leagues.subtitleLeagues')
                : t('claim.leagues.subtitleName')}
            </p>
          </div>

          {/* New club name input */}
          {isCreatingNew && (
            <div className="mb-6">
              <label className="block text-sm font-medium text-gray-700 mb-2">
                {t('claim.leagues.nameLabel')}
              </label>
              <input
                type="text"
                placeholder={t('claim.leagues.namePlaceholder')}
                value={newClubName}
                onChange={(e) => setNewClubName(e.target.value)}
                className="w-full px-4 py-3 border border-gray-200 rounded-xl focus-visible:ring-2 focus-visible:ring-hockia-primary focus:border-transparent"
                required
              />
            </div>
          )}

          {/* Claimed club display */}
          {selectedClub && (
            <div className="flex items-center gap-3 p-4 bg-hockia-soft border border-brand-primary/20 rounded-xl mb-6">
              <div className="w-12 h-12 bg-white rounded-full flex items-center justify-center">
                <Building2 className="w-6 h-6 text-hockia-primary" />
              </div>
              <div>
                <p className="font-semibold text-gray-900">{selectedClub.club_name}</p>
                <p className="text-sm text-gray-600">{t('claim.leagues.claiming')}</p>
              </div>
              <CheckCircle className="w-6 h-6 text-green-500 ml-auto" />
            </div>
          )}

          {leagues.length > 0 ? (
            <>
              {/* Women's League */}
              <div>
                <label id="womens-league-label" className="block text-sm font-medium text-gray-700 mb-2">
                  <Trophy className="w-4 h-4 inline mr-1" />
                  {t('claim.leagues.womens')}
                </label>
                <p className="text-xs text-gray-500 mb-1.5">{t('claim.leagues.womensHint')}</p>
                <select
                  aria-labelledby="womens-league-label"
                  value={womenLeagueId ?? ''}
                  onChange={(e) => setWomenLeagueId(e.target.value ? parseInt(e.target.value) : null)}
                  className="w-full px-4 py-3 border border-gray-200 rounded-xl focus-visible:ring-2 focus-visible:ring-hockia-primary focus:border-transparent"
                >
                  <option value="">{t('claim.leagues.none')}</option>
                  {leagues.map(league => (
                    <option key={league.id} value={league.id}>
                      {league.tier ? t('claim.leagues.withTier', { name: league.name, tier: league.tier }) : league.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Men's League */}
              <div>
                <label id="mens-league-label" className="block text-sm font-medium text-gray-700 mb-2">
                  <Trophy className="w-4 h-4 inline mr-1" />
                  {t('claim.leagues.mens')}
                </label>
                <p className="text-xs text-gray-500 mb-1.5">{t('claim.leagues.mensHint')}</p>
                <select
                  aria-labelledby="mens-league-label"
                  value={menLeagueId ?? ''}
                  onChange={(e) => setMenLeagueId(e.target.value ? parseInt(e.target.value) : null)}
                  className="w-full px-4 py-3 border border-gray-200 rounded-xl focus-visible:ring-2 focus-visible:ring-hockia-primary focus:border-transparent"
                >
                  <option value="">{t('claim.leagues.none')}</option>
                  {leagues.map(league => (
                    <option key={league.id} value={league.id}>
                      {league.tier ? t('claim.leagues.withTier', { name: league.name, tier: league.tier }) : league.name}
                    </option>
                  ))}
                </select>
              </div>

              <p className="text-xs text-gray-500 text-center">
                {t('claim.leagues.multiTeams')}
              </p>
            </>
          ) : (
            <div className="p-4 bg-surface-grouped border border-line rounded-xl">
              <p className="text-sm text-ink-2">
                {t('claim.leagues.noLeagues')}
              </p>
            </div>
          )}

          {/* Actions */}
          <div className="flex gap-3 pt-4">
            <button
              onClick={handleBack}
              className="flex-1 py-3 border border-gray-300 rounded-xl text-gray-700 hover:bg-gray-50 transition-colors"
            >
              {t('claim.leagues.back')}
            </button>
            <Button
              onClick={() => setShowClaimConfirm(true)}
              disabled={loading || (isCreatingNew && !newClubName.trim())}
              className="flex-1 bg-gradient-to-r from-hockia-primary to-hockia-secondary"
            >
              {loading ? t('claim.leagues.processing') : isCreatingNew ? t('claim.leagues.createAndClaim') : t('claim.leagues.claimButton')}
            </Button>
          </div>
        </div>
      )}

      <ClubClaimConfirmModal
        isOpen={showClaimConfirm}
        onClose={() => { if (!loading) setShowClaimConfirm(false) }}
        onConfirm={async () => {
          await handleConfirm()
          // handleConfirm closes the step on success via onComplete; if
          // it errored the modal stays open so the user can read the
          // inline error and retry/cancel.
          setShowClaimConfirm(false)
        }}
        clubName={selectedClub?.club_name ?? newClubName.trim() ?? t('claim.leagues.fallbackClubName')}
        isCreating={isCreatingNew}
        loading={loading}
      />
    </div>
  )
}
