import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Trans } from 'react-i18next'
import { Check, ChevronRight } from 'lucide-react'
import type { ClubClaimResult } from '@/components/ClubClaimStep'
import { FormError } from '@/components/auth/authUi'
import { BackGlyph } from '@/components/ui/BackGlyph'
import { BottomSheet } from '@/components/ui/BottomSheet'
import { Button } from '@/components/ui/Button'
import { IconButton } from '@/components/ui/IconButton'
import { WorldCrest, WorldLoadError, WorldMessage, WorldSkeleton } from '@/components/world/WorldUi'
import { countryLabel } from '@/i18n/countryNames'
import { useOnboardingT } from '@/i18n/ns/onboarding'
import { useAuthStore } from '@/lib/auth'
import { fetchLeaguesForClub, registerClub } from '@/lib/clubRegistration'
import { logger } from '@/lib/logger'
import { qk } from '@/lib/queryKeys'
import { supabase } from '@/lib/supabase'
import { PageSurface } from '@/components/nav/PageSurface'
import { trackDbEvent } from '@/lib/trackDbEvent'
import { cn } from '@/lib/utils'
import { fetchWorldClub } from '@/lib/worldDirectory'
import { SetupSignOut } from './SetupSignOut'

interface ConfirmClubScreenProps {
  clubId: string
  /** Saves the club role when the account has none. Only called from "Register club". */
  ensureRole?: () => Promise<boolean>
  /** Why the role could not be saved. */
  roleError?: string | null
  onSignInAgain?: () => void
  onBusy?: (busy: boolean) => void
  onRegistered: (result: ClubClaimResult) => void
  onNotMine: () => void
  /** "Choose another club", when this one cannot be registered. The same as `onNotMine` if not given. */
  onAnother?: () => void
  /** A club that finished set-up came from the club's page and can go back. During set-up: Sign out. */
  onBack?: () => void
}

type Side = 'women' | 'men'

/**
 * Confirm your club: takes the place of the role choice, the club search and
 * its confirmation window for a person who came from the club's shared page.
 * The role cannot be changed later, so nothing is saved before "Register club".
 */
export default function ConfirmClubScreen({ clubId, ensureRole, roleError, onSignInAgain, onBusy, onRegistered, onNotMine, onAnother = onNotMine, onBack }: ConfirmClubScreenProps) {
  const t = useOnboardingT()
  const queryClient = useQueryClient()
  const user = useAuthStore((s) => s.user)
  const fetchProfile = useAuthStore((s) => s.fetchProfile)
  const viewer = user?.id ?? null
  const { data, isPending, isError, refetch } = useQuery({ queryKey: qk.worldClub(viewer, clubId), queryFn: () => fetchWorldClub(clubId) })
  const countryId = data?.club.countryId ?? null
  const provinceId = data?.club.provinceId ?? null
  const leagues = useQuery({ queryKey: ['world', 'club-leagues', countryId, provinceId], queryFn: () => fetchLeaguesForClub({ countryId: countryId!, provinceId }), enabled: countryId !== null })
  // undefined: as the directory has it.
  const [changed, setChanged] = useState<Partial<Record<Side, number | null>>>({})
  const [picker, setPicker] = useState<Side | null>(null)
  const [agreed, setAgreed] = useState(false)
  const [taken, setTaken] = useState(false)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => { try { window.scrollTo(0, 0) } catch { /* jsdom */ } }, [])

  const club = data?.club
  const country = data?.country ? countryLabel(data.country.name) : ''
  const leagueId = (side: Side) => (side in changed ? changed[side] ?? null : (side === 'women' ? club?.womenLeagueId : club?.menLeagueId) ?? null)
  const known = [...(leagues.data ?? []), ...(data?.leagues ?? [])]
  const leagueOf = (side: Side) => known.find((l) => l.id === leagueId(side)) ?? null
  const twice = (name: string) => (leagues.data ?? []).filter((l) => l.name === name).length > 1
  const leagueText = (l: { name: string; region: string | null }) => (l.region && twice(l.name) ? `${l.name}, ${l.region}` : l.name)

  const register = async () => {
    if (!user || saving) return
    setSaving(true)
    onBusy?.(true)
    setFailed(false)
    try {
      // Someone may have registered it since the page opened: ask before the role is saved for good.
      const fresh = await refetch()
      if (fresh.isError) throw fresh.error
      if (!fresh.data) return
      if (fresh.data.club.claimed) { setTaken(true); return }
      if (ensureRole && !(await ensureRole())) return
      const outcome = await registerClub({ clubId: fresh.data.club.id, profileId: user.id, womenLeagueId: leagueId('women'), menLeagueId: leagueId('men') })
      if (outcome === 'taken') { setTaken(true); return }
      const result: ClubClaimResult = {
        mode: 'claimed',
        worldClubId: fresh.data.club.id,
        clubName: fresh.data.club.name,
        countryId: fresh.data.club.countryId ?? 0,
        countryName: fresh.data.country?.name ?? '',
        menLeagueId: leagueId('men'),
        womenLeagueId: leagueId('women'),
        menLeagueName: leagueOf('men')?.name ?? null,
        womenLeagueName: leagueOf('women')?.name ?? null,
      }
      if (ensureRole) {
        trackDbEvent('onboarding_step', 'profile', user.id, { step: 'club_registered_from_link', role: 'club' })
        // The set-up form opens with these filled in, also after a reload.
        const { error } = await supabase.from('profiles').update({ full_name: result.clubName, ...(result.countryId ? { nationality_country_id: result.countryId, nationality: result.countryName } : {}) }).eq('id', user.id)
        if (error) logger.warn('[ConfirmClub] name and country not filled in', error)
      }
      await fetchProfile(user.id, { force: true })
      void queryClient.invalidateQueries({ queryKey: ['world'] })
      onRegistered(result)
    } catch (err) {
      logger.error('[ConfirmClub] failed', err)
      setFailed(true)
    } finally {
      setSaving(false)
      onBusy?.(false)
    }
  }

  const another = <Button variant="ink" onClick={onAnother}>{t('confirmClub.another')}</Button>
  const sideLabel = (side: Side) => t(side === 'women' ? 'confirmClub.womenLeague' : 'confirmClub.menLeague')

  return (
    <div className="flex min-h-app-screen flex-col bg-surface-muted pb-[max(env(safe-area-inset-bottom),16px)] pt-[env(safe-area-inset-top)]" data-testid="confirm-club-screen">
      <PageSurface tone="muted" />
      <div className="mx-auto flex h-14 w-full max-w-md shrink-0 items-center justify-between px-2">
        {onBack ? <IconButton label={t('confirmClub.back')} tone="brand" onClick={onBack}><BackGlyph className="h-6 w-6" strokeWidth={2} /></IconButton> : <span />}
        {!onBack && <div className="pr-2"><SetupSignOut /></div>}
      </div>
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col px-4">
        <div className="px-1 pb-5 pt-2">
          <h1 className="text-large-title text-ink-1">{t('confirmClub.title')}</h1>
          {(isPending || (club && !taken && !club.claimed)) && <p className="mt-2 text-[17px] leading-[22px] text-ink-2">{t('confirmClub.subtitle')}</p>}
        </div>
        {isPending ? <WorldSkeleton rows={3} />
          : isError && !club ? <WorldLoadError onRetry={() => void refetch()} />
          : !club ? <WorldMessage title={t('confirmClub.notFound')}>{another}</WorldMessage>
          : taken || club.claimed ? (
            <div className="rounded-[24px] bg-white p-5" role="status">
              <p className="text-[17px] leading-6 text-ink-1">
                <Trans t={t} i18nKey="confirmClub.taken" components={{ mail: <a href="mailto:team@inhockia.com" className="font-semibold text-brand-text" /> }} />
              </p>
              <div className="mt-5">{another}</div>
            </div>
          ) : (
            <>
              <div className="divide-y divide-line overflow-hidden rounded-[24px] bg-white">
                <div className="flex items-center gap-3.5 px-4 py-4">
                  <WorldCrest src={club.crest} medium />
                  <div className="min-w-0">
                    <h2 className="break-words text-[19px] font-semibold leading-6 text-ink-1">{club.name}</h2>
                    {country && <p className="text-[15px] leading-5 text-ink-2">{country}</p>}
                  </div>
                </div>
                {(['women', 'men'] as Side[]).map((side) => {
                  const league = leagueOf(side)
                  return (
                    <button key={side} type="button" onClick={() => setPicker(side)} disabled={saving} className="flex min-h-[60px] w-full items-center gap-3 px-4 py-2.5 text-left active:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring">
                      <span className="min-w-0 flex-1">
                        <span className="block text-[15px] leading-5 text-ink-2">{sideLabel(side)}</span>
                        <span className={cn('block break-words text-[17px] leading-[22px]', league ? 'font-semibold text-ink-1' : 'text-ink-2')}>{league ? leagueText(league) : t('confirmClub.noLeague')}</span>
                      </span>
                      <ChevronRight className="h-[18px] w-[18px] shrink-0 text-ink-3" strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  )
                })}
              </div>
              <button type="button" role="checkbox" aria-checked={agreed} disabled={saving} onClick={() => setAgreed((v) => !v)} className="mt-4 flex w-full items-start gap-3 rounded-[24px] bg-white px-4 py-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring">
                <span aria-hidden="true" className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px]', agreed ? 'bg-brand-primary text-white' : 'border-[1.5px] border-ink-4')}>
                  {agreed && <Check className="h-4 w-4" strokeWidth={3} />}
                </span>
                <span className="text-[17px] leading-6 text-ink-1">{t('confirmClub.agree')}</span>
              </button>
              <p className="px-1 pt-3 text-[15px] leading-5 text-ink-2">{t('confirmClub.review')}</p>
              <div className="mt-auto space-y-2 pt-8 lg:mt-0">
                <FormError>{roleError || (failed ? t('confirmClub.failed') : null)}</FormError>
                {onSignInAgain && <Button block variant="secondary" onClick={onSignInAgain}>{t('chooseRole.signInAgain')}</Button>}
                <Button block loading={saving} disabled={!agreed} onClick={() => void register()}>{t('confirmClub.register')}</Button>
                <Button block variant="link" disabled={saving} onClick={onNotMine}>{t('confirmClub.notMine')}</Button>
              </div>
            </>
          )}
      </main>

      <BottomSheet open={picker !== null} onClose={() => setPicker(null)} ariaLabel={picker ? sideLabel(picker) : ''} initialFocus="panel">
        <div className="px-5 pb-6 pt-2">
          <h2 className="mb-3 font-display text-[22px] font-bold leading-7 tracking-[-0.02em] text-ink-1">{picker && sideLabel(picker)}</h2>
          {leagues.isPending && countryId !== null ? <WorldSkeleton rows={4} />
            : leagues.isError ? <WorldLoadError onRetry={() => void leagues.refetch()} />
            : (
              <div role="radiogroup" aria-label={picker ? sideLabel(picker) : undefined} className="divide-y divide-line overflow-hidden rounded-card bg-surface-grouped">
                {[...(leagues.data ?? []).map((l) => ({ id: l.id as number | null, label: leagueText(l) })), { id: null, label: t('confirmClub.noLeague') }].map((option) => {
                  const on = picker !== null && leagueId(picker) === option.id
                  return (
                    <button key={option.id ?? 'none'} type="button" role="radio" aria-checked={on} onClick={() => { if (picker) setChanged((c) => ({ ...c, [picker]: option.id })); setPicker(null) }} className="flex min-h-[50px] w-full items-center gap-3 px-4 py-3 text-left">
                      <span className={cn('min-w-0 flex-1 text-body', option.id === null ? 'text-ink-2' : 'text-ink-1')}>{option.label}</span>
                      {on && <Check className="h-5 w-5 shrink-0 text-brand-primary" strokeWidth={2.5} aria-hidden="true" />}
                    </button>
                  )
                })}
              </div>
            )}
        </div>
      </BottomSheet>
    </div>
  )
}
