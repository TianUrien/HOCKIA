import { Suspense, useEffect, useState } from 'react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ScreenLoader } from '@/components/PageLoader'
import { WorldCrest, WorldFlag, WorldGroup, WorldLoadError, WorldMessage, WorldRow, WorldScreen, WorldSkeleton } from '@/components/world/WorldUi'
import { openedInApp, useWorldBack } from '@/components/world/worldNav'
import { BottomSheet } from '@/components/ui/BottomSheet'
import { Button } from '@/components/ui/Button'
import { buttonClassName } from '@/components/ui/buttonClasses'
import { useScrollRestore } from '@/hooks/useScrollRestore'
import { countryLabel } from '@/i18n/countryNames'
import { useWorldT } from '@/i18n/ns/world'
import { useAuthStore } from '@/lib/auth'
import { clubRegisterPath, forgetClubToRegister } from '@/lib/clubRegistrationLink'
import { lazyWithRetry } from '@/lib/lazyWithRetry'
import { logger } from '@/lib/logger'
import { getShareOrigin } from '@/lib/profileShare'
import { qk } from '@/lib/queryKeys'
import { useToastStore } from '@/lib/toast'
import { fetchClubMemberCount, fetchWorldClub, worldClubPath, worldLeaguePath } from '@/lib/worldDirectory'

const ConfirmClubScreen = lazyWithRetry(() => import('@/components/onboarding/ConfirmClubScreen'))
/** Below this the number says little, and with one or two it could point at a person. */
const MEMBERS_WORTH_SAYING = 3

/**
 * A club's public page (Figma 34, frame 7). A club on Hockia opens its profile
 * instead when the member comes from inside the app; a visitor arriving from
 * a link or a search engine keeps this page, with the way to the profile.
 *
 * A club nobody registered can be registered from here: by a visitor, who goes
 * on to create the club's account, or by a club account without a club yet.
 */
export default function WorldClubPage() {
  const { id = '' } = useParams<{ id: string }>()
  const t = useWorldT()
  const addToast = useToastStore((s) => s.addToast)
  const viewer = useAuthStore((s) => s.user?.id ?? null)
  const profile = useAuthStore((s) => s.profile)
  // Who is looking is known: a visitor, or a member whose profile has arrived.
  const known = useAuthStore((s) => !s.loading && (!s.user || Boolean(s.profile)))
  const [fromApp] = useState(openedInApp)
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [ownerSheet, setOwnerSheet] = useState(false)
  const canRegister = !viewer || (profile?.role === 'club' && !profile.current_world_club_id)
  const otherRole = Boolean(viewer && profile && profile.role !== 'club')

  const { data, isPending, isError, error, refetch } = useQuery({ queryKey: qk.worldClub(viewer, id), queryFn: () => fetchWorldClub(id) })
  const members = useQuery({ queryKey: ['world', 'club-members', viewer, id], queryFn: () => fetchClubMemberCount(id), enabled: canRegister && Boolean(data) && !data?.club.claimed, retry: false })
  useScrollRestore(!isPending)
  useEffect(() => { if (error) logger.error('[WorldClubPage] failed', error) }, [error])

  const club = data?.club
  const country = data?.country ? countryLabel(data.country.name) : null
  const league = data?.leagues[0]
  const { label, back } = useWorldBack(
    data?.country ? (league ? worldLeaguePath(data.country.code, league.id, league.category) : `/world/${data.country.code.toLowerCase()}`) : '/world',
    league?.name ?? country ?? t('worldPage.title'),
  )
  useEffect(() => {
    if (club) document.title = country ? t('worldClub.documentTitleCountry', { club: club.name, country }) : t('worldClub.documentTitle', { club: club.name })
  }, [t, club, country])

  const asked = params.get('register') === '1'
  const confirming = Boolean(club && viewer && canRegister && asked)
  // The address says "register" only while that is what the screen shows (the bottom bar follows it).
  useEffect(() => { if (asked && known && club && !confirming) setParams({}, { replace: true }) }, [asked, known, club, confirming, setParams])
  // Back on the page without an account: they may join as something else. The button remembers the club again.
  useEffect(() => { if (known && !viewer) forgetClubToRegister(null) }, [known, viewer])

  // A club account that came back here to finish (lib/clubRegistrationLink).
  if (club && confirming) {
    const page = `/world/clubs/${club.id}`
    return (
      <Suspense fallback={<ScreenLoader />}>
        <ConfirmClubScreen clubId={club.id} onRegistered={() => navigate('/dashboard/profile', { replace: true })} onNotMine={() => navigate(page, { replace: true })} onAnother={() => navigate('/dashboard/profile/link', { replace: true })} onBack={() => navigate(page, { replace: true })} />
      </Suspense>
    )
  }

  const screen = { backLabel: label, onBack: back }
  if (isPending) return <WorldScreen {...screen}><WorldSkeleton heading rows={2} /></WorldScreen>
  if (isError) return <WorldScreen {...screen}><WorldLoadError onRetry={() => void refetch()} /></WorldScreen>
  if (!data || !club) {
    return (
      <WorldScreen {...screen}>
        <WorldMessage title={t('worldClub.notFound')} body={t('worldClub.notFoundBody')}>
          <Link to="/world" className={buttonClassName({ variant: 'ink' })}>{t('country.goToWorld')}</Link>
        </WorldMessage>
      </WorldScreen>
    )
  }
  if (club.id !== id.toLowerCase()) return <Navigate to={`/world/clubs/${club.id}`} replace />
  if (club.profile && fromApp) return <Navigate to={worldClubPath(club)} replace />

  const offersRegister = canRegister && !club.claimed
  const url = `${getShareOrigin()}/world/clubs/${club.id}`
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      addToast(t('worldClub.linkCopied'), 'success')
    } catch {
      addToast(t('worldClub.copyFailed'), 'error')
    }
  }
  const share = async () => {
    if (typeof navigator.share !== 'function') { await copy(); return }
    try {
      await navigator.share({ title: club.name, url })
    } catch (err) {
      // Closing the share sheet is not an error.
      if ((err as { name?: string })?.name !== 'AbortError') await copy()
    }
  }

  return (
    <WorldScreen {...screen} title={club.name} ownHeading>
      <div className="flex flex-col items-center px-1 pb-4 pt-2 text-center">
        <WorldCrest src={club.crest} large />
        <h1 className="mt-3 max-w-full break-words font-display text-[30px] font-bold leading-[34px] tracking-[-0.03em] text-ink-1">{club.name}</h1>
        {data.country && (
          <p className="mt-3 flex items-center gap-2 text-[15px] leading-[22px] text-ink-2">
            <WorldFlag code={data.country.code} emoji={data.country.flag} small /> {country}
          </p>
        )}
      </div>
      {data.leagues.length > 0 && data.country && (
        <WorldGroup>
          {data.leagues.map((l) => {
            const category = t(l.category === 'men' ? 'worldPage.men' : 'worldPage.women')
            return <WorldRow key={l.category} to={worldLeaguePath(data.country!.code, l.id, l.category)} fromLabel={club.name} title={l.name} meta={l.region ? t('worldClub.categoryRegion', { category, region: l.region }) : category} />
          })}
        </WorldGroup>
      )}
      <section className="mt-4 rounded-[24px] bg-white p-5">
        <h2 className="font-display text-[19px] font-bold leading-6 tracking-[-0.02em] text-ink-1">{t(club.profile ? 'worldClub.onHockia' : offersRegister ? 'registerClub.title' : 'worldClub.notOnHockia')}</h2>
        {club.profile ? (
          <Link to={worldClubPath(club)} className={buttonClassName({ block: true, className: 'mt-4' })}>{t('worldClub.viewProfile')}</Link>
        ) : (
          <>
            <p className="mt-1.5 text-[15px] leading-[22px] text-ink-2">
              {offersRegister && (members.data ?? 0) >= MEMBERS_WORTH_SAYING && <><strong className="font-semibold text-ink-1">{t('registerClub.members', { count: members.data })}</strong>{' '}</>}
              {t(offersRegister ? 'registerClub.body' : 'worldClub.notOnHockiaBody')}
            </p>
            {offersRegister && (
              <Button block className="mt-5" onClick={() => navigate(viewer ? clubRegisterPath(club.id) : `/signup?next=${encodeURIComponent(clubRegisterPath(club.id))}`)}>{t('registerClub.cta')}</Button>
            )}
            <Button block variant={offersRegister ? 'link' : 'primary'} className={offersRegister ? 'mt-1' : 'mt-5'} onClick={() => void share()}>{t('worldClub.share')}</Button>
            {otherRole && !club.claimed && <Button block variant="link" className="mt-1" onClick={() => setOwnerSheet(true)}>{t('registerClub.iRunIt')}</Button>}
          </>
        )}
      </section>
      <BottomSheet open={ownerSheet} onClose={() => setOwnerSheet(false)} ariaLabel={t('registerClub.iRunIt')} initialFocus="panel">
        <div className="px-5 pb-6 pt-2">
          <h2 className="font-display text-[22px] font-bold leading-7 tracking-[-0.02em] text-ink-1">{t('registerClub.iRunIt')}</h2>
          <p className="mt-2 text-[17px] leading-6 text-ink-2">{t('registerClub.iRunItBody')}</p>
          <Button block className="mt-6" onClick={() => { setOwnerSheet(false); void copy() }}>{t('registerClub.copyLink')}</Button>
        </div>
      </BottomSheet>
    </WorldScreen>
  )
}
