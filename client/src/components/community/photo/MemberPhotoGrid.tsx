import { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/lib/auth'
import { useToastStore } from '@/lib/toast'
import { logger } from '@/lib/logger'
import { useCountries } from '@/hooks/useCountries'
import { useMemberAges } from '@/hooks/useMemberAges'
import { useMemberPhotosBatch } from '@/hooks/useMemberPhotos'
import { useOpenRolePositions } from '@/hooks/useOpenRoleCounts'
import { useClubCrestColors } from '@/hooks/useClubCrestColors'
import { prefetchFriendsInCommon } from '@/hooks/useFriendsInCommonBatch'
import { notifyBlockListChanged } from '@/hooks/useBlockedUsers'
import { invalidateFriendshipEdges } from '@/hooks/friendshipEdgeCache'
import { getPlayerLeagueName } from '@/hooks/useWorldClubLogo'
import { rememberBlockedPair } from '@/lib/publicProfileCache'
import { clubMetaLine, displayPlace, placeLabel } from '@/lib/communityCard'
import { nationalityCountries } from '@/lib/nationality'
import type { FitState } from '@/lib/clubRecruiting'
import type { Profile } from '../PeopleListView'
import { MemberPhotoCard } from './MemberPhotoCard'
import { useBothRoles } from '@/hooks/useBothRoles'
import { memberCardShown } from '@/lib/memberAhead'
import { ClubWideCard } from './ClubWideCard'
import { packWideCards } from '@/lib/communityGridPack'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useCommunityT } from '@/i18n/ns/community'
import { lazyWithRetry } from '@/lib/lazyWithRetry'
import { usePreviewOnReturn } from '@/lib/previewReturn'

const MemberFullPreview = lazyWithRetry(() => import('./MemberFullPreview'))

/**
 * The Community grid (Figma Community P1–P3, P15), phones and desktop (design
 * audit 2026-10-21, B1). One chronological list (founder ruling 2026-10-11):
 * people two per row on phones, four or five from 1024 px (3:4 cards); clubs
 * always full width. Dense packing keeps a lone person next to the next
 * person instead of leaving a hole before a club. Margins 16, gap 12.
 *
 * Owns the full-screen preview and the "<Name> is blocked · Undo" toast that
 * follows a block from the preview (P26). Blocked members drop out of the
 * grid through useBlockedUsers in PeopleListView.
 */
interface MemberPhotoGridProps {
  members: Profile[]
  /** Recruiters only: fit per player id (Strong / Possible; grey → none). */
  fitById?: Map<string, FitState | null>
  /** Recruiters with Club v2 off-phone rules: open the full profile instead. */
  openProfile?: (member: Profile) => boolean
  /** The whole filtered list the deck swipes through (the grid shows a page of it). */
  deckMembers?: Profile[]
  /** "All members · Newest" — the deck's top label. */
  contextLabel?: string
  /** End of the deck → open the filters. */
  onAdjustFilters?: () => void
}

interface BlockedToast {
  member: Profile
  at: number
}

const UNDO_MS = 5000

export function MemberPhotoGrid({ members, fitById, openProfile, deckMembers, contextLabel: contextLabelProp, onAdjustFilters }: MemberPhotoGridProps) {
  const t = useCommunityT()
  const contextLabel = contextLabelProp ?? t('photoGrid.allMembers')
  // The preview's code, fetched once the grid has settled, so the first tap
  // does not wait for it (it is a separate chunk). Best effort.
  useEffect(() => {
    const id = setTimeout(() => { void import('./MemberFullPreview').catch(() => undefined) }, 1500)
    return () => clearTimeout(id)
  }, [])
  const { countries } = useCountries()
  const viewerId = useAuthStore((s) => s.user?.id ?? null)
  const addToast = useToastStore((s) => s.addToast)
  const positions = useOpenRolePositions()
  // Same column counts as the grid classes below: 2, lg 4, ≥1440 px 5.
  const lg = useMediaQuery('(min-width: 1024px)')
  const xl = useMediaQuery('(min-width: 1440px)')
  const columns = xl ? 5 : lg ? 4 : 2
  // Clubs span the row: keep them from leaving a hole beside a lone person card.
  const ordered = useMemo(() => packWideCards(members, (m) => m.role === 'club', columns), [members, columns])
  const ids = useMemo(() => members.map((m) => m.id), [members])
  const personIds = useMemo(() => members.filter((m) => m.role !== 'club' && m.role !== 'brand').map((m) => m.id), [members])
  const photoIds = useMemo(() => members.filter((m) => m.role !== 'brand').map((m) => m.id), [members])
  const ages = useMemberAges(personIds)
  // Two roles (2027-01): who gets the mark under the name.
  const bothRoles = useBothRoles(members)
  // Friends in common for the page in one call, so the deck opens on them.
  useEffect(() => { void prefetchFriendsInCommon(personIds) }, [personIds])
  const batch = useMemberPhotosBatch(photoIds)
  const clubs = useMemo(() => members.filter((m) => m.role === 'club'), [members])
  const crestColors = useClubCrestColors(clubs)
  const [preview, setPreview] = useState<Profile | null>(null)
  const [blocked, setBlocked] = useState<BlockedToast | null>(null)

  const placeOf = useCallback(
    (m: Profile, withCountry = false) => placeLabel(displayPlace(m.base_location, m.base_country_id, countries), withCountry),
    [countries],
  )
  // People: the flag is nationality; the place is the city as text (16 Oct 2026).
  const cityOf = useCallback((m: Profile) => { const p = displayPlace(m.base_location, m.base_country_id, countries); return p.city ?? p.country ?? null }, [countries])
  const nationalitiesOf = useCallback((m: Profile) => nationalityCountries([m.nationality_country_id, m.nationality2_country_id], countries), [countries])

  useEffect(() => {
    if (!blocked) return
    const timer = window.setTimeout(() => setBlocked(null), Math.max(0, UNDO_MS - (Date.now() - blocked.at)))
    return () => window.clearTimeout(timer)
  }, [blocked])

  const undoBlock = async () => {
    const target = blocked?.member
    setBlocked(null)
    if (!target || !viewerId) return
    try {
      const { error } = await supabase.rpc('unblock_user', { p_blocked_id: target.id })
      if (error) throw error
      rememberBlockedPair(viewerId, target.id, false)
      notifyBlockListChanged()
      invalidateFriendshipEdges()
    } catch (err) {
      logger.error('[MemberPhotoGrid] undo block failed', err)
      addToast(t('photoGrid.undoBlockFailed'), 'error')
    }
  }

  const open = (m: Profile) => {
    if (openProfile?.(m)) return
    setPreview(m)
  }
  // Every card opens the deck (Figma P18): the full filtered list, starting here.
  const deckList = deckMembers && deckMembers.length > 0 ? deckMembers : members
  usePreviewOnReturn(({ memberId }) => {
    const member = deckList.find((m) => m.id === memberId)
    if (member) setPreview(member)
    return Boolean(member)
  })
  const deckStart = preview ? Math.max(0, deckList.findIndex((m) => m.id === preview.id)) : 0

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4 min-[1440px]:grid-cols-5" data-testid="community-photo-grid" data-count={ids.length}>
        {ordered.map((m, i) => {
          if (m.role === 'club') {
            const cover = batch.photos.get(m.id)?.[0] ?? null
            const recruiting = (m.open_role_count ?? 0) > 0
            const meta = clubMetaLine({
              recruiting,
              positions: positions.get(m.id) ?? [],
              league: getPlayerLeagueName(m.current_world_club_id, null),
              place: placeOf(m, true),
            })
            return (
              <div key={m.id} className="col-span-full" data-testid="community-club-wide">
                <ClubWideCard
                  name={m.full_name?.trim() || t('photoGrid.clubFallbackName')}
                  meta={meta}
                  coverUrl={batch.isPending(m.id) ? null : cover}
                  crestUrl={m.avatar_url}
                  crestColor={crestColors.get(m.id) ?? null}
                  recruiting={recruiting}
                  onOpen={() => open(m)}
                  priority={i < 3}
                />
              </div>
            )
          }
          const gallery = batch.photos.get(m.id)
          const pending = m.role !== 'brand' && batch.isPending(m.id)
          const photo = pending ? null : gallery?.[0] ?? m.avatar_url
          return (
            <MemberPhotoCard
              key={m.id}
              member={m}
              photoUrl={photo}
              pending={pending}
              age={ages.get(m.id) ?? null}
              place={m.role === 'brand' ? placeOf(m) : cityOf(m)}
              nationalities={m.role === 'brand' ? [] : nationalitiesOf(m)}
              fit={fitById?.get(m.id) ?? null}
              bothRoles={bothRoles.has(m.id)}
              onOpen={() => open(m)}
              priority={i < 4}
              onPhotoShown={() => memberCardShown(m)}
            />
          )
        })}
      </div>

      {preview && (
        <Suspense fallback={null}>
          <MemberFullPreview
            member={preview}
            age={ages.get(preview.id) ?? null}
            fit={fitById?.get(preview.id) ?? null}
            crestColor={crestColors.get(preview.id) ?? null}
            deck={{
              members: deckList,
              startIndex: deckStart,
              contextLabel,
              ageOf: (id) => ages.get(id) ?? null,
              fitOf: (id) => fitById?.get(id) ?? null,
              crestOf: (id) => crestColors.get(id) ?? null,
              onAdjustFilters,
            }}
            onClose={() => setPreview(null)}
            onBlocked={(m) => setBlocked({ member: m, at: Date.now() })}
          />
        </Suspense>
      )}

      {blocked && (
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+76px)] z-50 flex justify-center px-4" role="status" aria-live="polite">
          <div className="pointer-events-auto flex w-full max-w-[361px] items-center justify-between gap-3 rounded-2xl bg-ink-1 py-3 pl-4 pr-2 text-white shadow-lg" data-testid="block-undo-toast">
            <span className="min-w-0 truncate text-row">{t('photoGrid.blocked', { name: blocked.member.full_name?.trim() || t('photoGrid.memberFallbackName') })}</span>
            <button type="button" onClick={() => void undoBlock()} className="shrink-0 rounded-full px-3 py-1.5 text-row font-semibold text-white">
              {t('photoGrid.undo')}
            </button>
          </div>
        </div>
      )}
    </>
  )
}

