import { useMemo, useState } from 'react'
import { personActionGate, useAmbassadorInvite } from '@/lib/ambassadorInvite'
import { useNavigate, useLocation } from 'react-router-dom'
import { Check, ChevronRight, MessageCircle, UserPlus, X } from 'lucide-react'
import { BottomSheet } from '@/components/ui/BottomSheet'
import { EntityAvatar } from '@/components/ui/EntityAvatar'
import { DetailRowItem } from '@/components/ui/DetailRowItem'
import { buttonClassName } from '@/components/ui/buttonClasses'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import SignInPromptModal from '@/components/SignInPromptModal'
import { MediaLightbox } from '@/components/home/MediaLightbox'
import { useAuthStore } from '@/lib/auth'
import { useToastStore } from '@/lib/toast'
import { useFriendship } from '@/hooks/useFriendship'
import { inCommonLabel, useFriendsInCommon } from '@/hooks/useFriendsInCommon'
import { openRolesLabel } from '@/hooks/useOpenRoleCounts'
import { useCountries, isEuCountryCode } from '@/hooks/useCountries'
import { availabilityLabel } from '@/lib/availabilityLabel'
import { getSpecializationLabel } from '@/lib/coachSpecializations'
import { getImageUrl, getImageSrcSet } from '@/lib/imageUrl'
import { SmoothImage } from '@/components/ui/SmoothImage'
import { humanizeToken, identityLine, isOrganisationRole } from '@/lib/identity'
import { nationalityLine } from '@/lib/nationalityLine'
import { resolveConversationRoute } from '@/lib/startConversation'
import { trackEvent, trackProtectedActionBlocked } from '@/lib/analytics'
import { logger } from '@/lib/logger'
import type { Profile } from './PeopleListView'
import { useCommunityT } from '@/i18n/ns/community'
import { useEnumsT } from '@/i18n/ns/enums'
import { placeText } from '@/i18n/countryNames'
import { umpireLevelLabel } from '@/lib/umpireLabels'

interface MemberPreviewSheetProps {
  member: Profile
  onClose: () => void
}

const BRAND_CATEGORIES = ['equipment', 'apparel', 'accessories', 'nutrition', 'technology', 'coaching', 'recruiting', 'media', 'services', 'other'] as const
type BrandCategory = (typeof BRAND_CATEGORIES)[number]
const isBrandCategory = (value: string): value is BrandCategory => (BRAND_CATEGORIES as readonly string[]).includes(value)

function profileRouteFor(member: Profile): string {
  if (member.role === 'brand') return `/brands/id/${member.id}?ref=community_preview`
  if (member.role === 'club') return `/clubs/id/${member.id}?ref=community_preview`
  if (member.role === 'umpire') return `/umpires/id/${member.id}?ref=community_preview`
  if (member.role === 'coach') return `/coaches/id/${member.id}?ref=community_preview`
  return `/players/id/${member.id}?ref=community_preview`
}

/**
 * Member preview (Figma 72:316 / 221:556) — the half-sheet a Community card
 * opens for players, umpires, brands and guests. Passports · Club · Based
 * (· In common); never Evidence or Available. Tapping the photo opens the
 * Member photo viewer; See full profile opens the profile. Long names wrap
 * to two lines then truncate; the role line and buttons never move.
 * Recruiters (clubs, coaches) keep the richer preview in MemberPreviewModal.
 */
export function MemberPreviewSheet({ member, onClose }: MemberPreviewSheetProps) {
  const t = useCommunityT()
  const tEnums = useEnumsT()
  const { user } = useAuthStore()
  // Brands have followers, not friends (audit A7): Message + Invite as ambassador.
  const viewerRole = useAuthStore((s) => s.profile?.role ?? null)
  const gate = personActionGate(viewerRole, member.role)
  const navigate = useNavigate()
  const location = useLocation()
  const addToast = useToastStore((s) => s.addToast)
  const ambassador = useAmbassadorInvite(gate.inviteAmbassador ? member.id : null, addToast)
  const { countries } = useCountries()
  const friendship = useFriendship(member.id)
  const inCommon = useFriendsInCommon(member.role === 'club' || member.role === 'brand' ? null : member.id)
  const [signIn, setSignIn] = useState<'view' | 'message' | 'connect' | null>(null)
  const [photoOpen, setPhotoOpen] = useState(false)
  const [sending, setSending] = useState(false)
  // Phone = the Figma component pass (72:316). Desktop keeps the earlier look.
  const isPhone = useMediaQuery('(max-width: 1023px)')

  const isOrg = isOrganisationRole(member.role)
  const name = member.full_name?.trim() || t('previewSheet.fallbackName')
  const rawPhoto = member.role === 'brand' ? (member.brand_logo_url ?? member.avatar_url) : member.avatar_url
  const photoUrl = rawPhoto ? getImageUrl(rawPhoto, 'avatar-lg') ?? rawPhoto : null

  const positions = [member.position, member.secondary_position].filter((p): p is string => Boolean(p)).map((p) => humanizeToken(p) ?? p)
  const detail = (() => {
    switch (member.role) {
      case 'player': return positions.join(', ') || null
      case 'coach': return member.coach_specialization ? getSpecializationLabel(member.coach_specialization, member.coach_specialization_custom) : null
      case 'umpire': return umpireLevelLabel(member.umpire_level)
      case 'club': return (member as { competition_name?: string | null }).competition_name?.trim() || null
      case 'brand': return member.brand_category && isBrandCategory(member.brand_category) ? tEnums(`brandCategory.${member.brand_category}`) : null
      default: return null
    }
  })()
  const availability = openRolesLabel(member.open_role_count) ?? availabilityLabel(member.role, member)

  const passports = useMemo(() => {
    const ids = [member.nationality_country_id, member.role === 'club' ? null : member.nationality2_country_id].filter((id): id is number => typeof id === 'number')
    return ids.map((id) => countries.find((c) => c.id === id)).filter((c): c is NonNullable<typeof c> => Boolean(c))
  }, [countries, member.nationality_country_id, member.nationality2_country_id, member.role])
  const passportsText = nationalityLine(passports) ?? (member.nationality?.trim() || null)
  const holdsEu = passports.some((c) => isEuCountryCode(c.code))

  const rows: { label: string; value: string; sub?: string | null; subTone?: 'positive' | 'muted' }[] = []
  if (!isOrg && passportsText) rows.push({ label: t('previewSheet.rows.passports'), value: passportsText, sub: holdsEu ? t('previewSheet.rows.euPassport') : null, subTone: 'positive' })
  if ((member.role === 'player' || member.role === 'coach') && member.current_club) rows.push({ label: t('previewSheet.rows.club'), value: member.current_club })
  if (member.role === 'club' && member.year_founded) rows.push({ label: t('previewSheet.rows.founded'), value: String(member.year_founded) })
  if (member.role === 'umpire' && member.federation) rows.push({ label: t('previewSheet.rows.federation'), value: member.federation })
  if (member.base_location) rows.push({ label: t('previewSheet.rows.based'), value: placeText(member.base_location) })
  const commonText = inCommonLabel(inCommon.people)
  if (commonText) rows.push({ label: t('previewSheet.rows.inCommon'), value: commonText })
  if (member.role === 'brand' && member.brand_website_url) rows.push({ label: t('previewSheet.rows.website'), value: member.brand_website_url.replace(/^https?:\/\//, '') })

  const requireMember = (action: 'view' | 'message' | 'connect') => {
    if (user) return true
    setSignIn(action)
    trackProtectedActionBlocked(action === 'view' ? 'view_profile' : action)
    return false
  }

  const viewProfile = () => {
    if (!requireMember('view')) return
    trackEvent({ action: 'community_preview_view_profile', category: 'community', label: member.role })
    onClose()
    navigate(profileRouteFor(member))
  }

  const message = async () => {
    if (!requireMember('message')) return
    if (user!.id === member.id) { addToast(t('previewSheet.errors.messageSelf'), 'error'); return }
    setSending(true)
    try {
      const route = await resolveConversationRoute(user!.id, member.id)
      onClose()
      navigate(route, { state: { from: location.pathname + location.search } })
    } catch (err) {
      logger.error('[MemberPreviewSheet] message failed', err)
      addToast(t('previewSheet.errors.messageFailed'), 'error')
    } finally {
      setSending(false)
    }
  }

  const addFriend = () => {
    if (!requireMember('connect')) return
    if (friendship.isIncomingRequest) void friendship.acceptRequest()
    else if (!friendship.isFriend && !friendship.isOutgoingRequest) void friendship.sendRequest()
  }

  const friendButton = (() => {
    if (friendship.isOwnProfile || isOrg || !gate.addFriend) return null
    if (friendship.isFriend) return { label: t('previewSheet.friend.friends'), icon: <Check className="h-[18px] w-[18px]" strokeWidth={2.5} />, cls: 'bg-positive-soft text-positive', disabled: true }
    if (friendship.isOutgoingRequest) return { label: t('previewSheet.friend.requested'), icon: <Check className="h-[18px] w-[18px]" strokeWidth={2.5} />, cls: 'bg-surface-grouped text-ink-2', disabled: true }
    if (friendship.isIncomingRequest) return { label: t('previewSheet.friend.accept'), icon: <UserPlus className="h-[18px] w-[18px]" strokeWidth={2} />, cls: 'bg-hockia-primary text-white', disabled: friendship.mutating }
    return { label: t('previewSheet.friend.add'), icon: <UserPlus className="h-[18px] w-[18px]" strokeWidth={2} />, cls: 'bg-hockia-primary text-white', disabled: friendship.mutating }
  })()

  return (
    <>
      <BottomSheet open onClose={onClose} ariaLabel={t('previewSheet.label', { name })}>
        <div className="px-5 pb-3 pt-1">
          <div className="flex justify-end">
            <button type="button" onClick={onClose} aria-label={t('previewSheet.close')} className="relative before:absolute before:content-[''] before:-inset-1.5 -mr-2 flex h-8 w-8 items-center justify-center rounded-full text-ink-2">
              <X className="h-5 w-5" strokeWidth={2} />
            </button>
          </div>
          <div className={isPhone ? 'flex items-center gap-3.5' : 'flex items-start gap-3.5'}>
            <button type="button" onClick={() => photoUrl && setPhotoOpen(true)} aria-label={photoUrl ? t('previewSheet.openPhoto', { name }) : undefined} className="shrink-0">
              {isPhone ? (
                // Avatar 80: people are circles, organisations rounded squares.
                isOrg || !photoUrl ? (
                  <EntityAvatar src={photoUrl} name={name} role={member.role} size={80} />
                ) : (
                  <SmoothImage src={photoUrl} srcSet={getImageSrcSet(rawPhoto, 'avatar-lg') ?? undefined} sizes="80px" alt="" priority wrapperClassName="h-20 w-20 overflow-hidden rounded-full" className="object-cover" />
                )
              ) : isOrg ? (
                <EntityAvatar src={photoUrl} name={name} role={member.role} size={96} />
              ) : photoUrl ? (
                <SmoothImage src={photoUrl} srcSet={getImageSrcSet(rawPhoto, 'avatar-lg') ?? undefined} sizes="96px" alt="" priority wrapperClassName="h-24 w-24 overflow-hidden rounded-[20px]" className="object-cover" />
              ) : (
                <EntityAvatar src={null} name={name} role={member.role} size={96} className="rounded-[20px]" />
              )}
            </button>
            <div className="min-w-0 flex-1 pt-0.5">
              <h2 className={isPhone ? 'line-clamp-2 text-title text-ink-1' : 'line-clamp-2 text-[24px] font-bold leading-[29px] text-ink-1'}>{name}</h2>
              <p className="mt-0.5 text-row text-ink-2">{identityLine(member.role, detail)}</p>
              {availability && <p className="mt-0.5 text-secondary font-semibold text-positive">{availability}</p>}
            </div>
          </div>

          {isPhone ? (
            <>
              <div className="mt-3 divide-y divide-line border-b border-line" data-testid="member-preview-rows">
                {rows.map((r) => <DetailRowItem key={r.label} label={r.label} value={r.value} sub={r.sub} />)}
              </div>

              <button type="button" onClick={viewProfile} className="flex min-h-[44px] items-center text-row font-semibold text-hockia-primary" data-testid="member-preview-full-profile">
                {t('previewSheet.seeFullProfile')}
              </button>

              <div className="mt-1 flex gap-2.5">
                {friendButton && (friendship.isFriend || friendship.isOutgoingRequest ? (
                  // Request sent (Figma 115:904): Secondary, disabled.
                  <button type="button" disabled className={buttonClassName({ variant: 'secondary', size: 'large', radius: 'rounded-full', className: 'min-w-0 flex-1' })} data-testid="member-preview-friend">
                    <Check className="h-[18px] w-[18px]" strokeWidth={2.5} aria-hidden="true" /> {friendButton.label}
                  </button>
                ) : (
                  <button type="button" onClick={addFriend} disabled={friendButton.disabled} className={buttonClassName({ variant: 'primary', size: 'large', radius: 'rounded-full', className: 'min-w-0 flex-1' })} data-testid="member-preview-friend">
                    <UserPlus className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden="true" /> {friendButton.label}
                  </button>
                ))}
                {!friendship.isOwnProfile && (
                  <button type="button" onClick={() => void message()} disabled={sending} className={buttonClassName({ variant: gate.messagePrimary ? 'primary' : 'secondary', size: 'large', radius: 'rounded-full', className: 'min-w-0 flex-1' })} data-testid="member-preview-message">
                    <MessageCircle className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden="true" /> {t('previewSheet.message')}
                  </button>
                )}
                {gate.inviteAmbassador && (
                  <button type="button" onClick={() => void ambassador.invite()} disabled={ambassador.state !== 'idle'} className={buttonClassName({ variant: 'tonal', size: 'large', radius: 'rounded-full', className: 'min-w-0 flex-1' })} data-testid="member-preview-invite-ambassador">
                    {ambassador.label}
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
          <div className="mt-2 divide-y divide-line">
            {rows.map((r) => (
              <div key={r.label} className="flex items-start gap-3 py-2.5">
                <span className="w-24 shrink-0 text-row text-ink-2">{r.label}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-row text-ink-1">{r.value}</span>
                  {r.sub && <span className={`block text-secondary ${r.subTone === 'positive' ? 'text-positive' : 'text-ink-2'}`}>{r.sub}</span>}
                </span>
              </div>
            ))}
          </div>

          <button type="button" onClick={viewProfile} className="mt-1 flex items-center gap-1 py-2.5 text-row font-semibold text-hockia-primary">
            {t('previewSheet.seeFullProfile')} <ChevronRight className="h-4 w-4" strokeWidth={2} />
          </button>

          <div className="mt-1 flex gap-2.5">
            {friendButton && (
              <button
                type="button"
                onClick={addFriend}
                disabled={friendButton.disabled}
                className={`flex h-[50px] flex-1 items-center justify-center gap-1.5 rounded-full text-body font-semibold ${friendButton.cls} disabled:opacity-100`}
              >
                {friendButton.icon} {friendButton.label}
              </button>
            )}
            {!friendship.isOwnProfile && (
              <button
                type="button"
                onClick={() => void message()}
                disabled={sending}
                className={`flex h-[50px] flex-1 items-center justify-center gap-1.5 rounded-full text-body font-semibold disabled:opacity-60 ${gate.messagePrimary ? 'bg-hockia-primary text-white' : 'bg-surface-grouped text-ink-1'}`}
              >
                <MessageCircle className="h-[18px] w-[18px]" strokeWidth={1.8} /> {t('previewSheet.message')}
              </button>
            )}
            {gate.inviteAmbassador && (
              <button type="button" onClick={() => void ambassador.invite()} disabled={ambassador.state !== 'idle'} className="flex h-[50px] flex-1 items-center justify-center gap-1.5 rounded-full bg-brand-soft text-body font-semibold text-brand-primary disabled:opacity-60" data-testid="member-preview-invite-ambassador">
                {ambassador.label}
              </button>
            )}
          </div>
            </>
          )}
        </div>
      </BottomSheet>

      {photoOpen && photoUrl && (
        <MediaLightbox
          images={[{ url: rawPhoto ?? photoUrl, media_type: 'image', order: 0 }]}
          initialIndex={0}
          onClose={() => setPhotoOpen(false)}
          author={{ id: member.id, name, avatarUrl: photoUrl, role: member.role, profilePath: user ? profileRouteFor(member) : null }}
        />
      )}

      <SignInPromptModal
        isOpen={signIn !== null}
        onClose={() => setSignIn(null)}
        title={signIn === 'message' ? t('previewSheet.signIn.message') : signIn === 'connect' ? t('previewSheet.signIn.connect') : t('previewSheet.signIn.view')}
        action={signIn ?? undefined}
      />
    </>
  )
}
