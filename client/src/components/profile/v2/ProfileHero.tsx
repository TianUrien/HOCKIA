import { useEffect, useState, type ReactNode } from 'react'
import { HockiaAiButton } from '@/components/hockiaAi/HockiaAiButton'
import { Camera, Instagram, Settings, Share } from 'lucide-react'
import { DrawerMenuButton } from '@/components/nav/NavDrawer'
import { useCoverPhotos } from '@/hooks/useCoverPhotos'
import { GLASS, roleGradient, type CommunityRole } from '@/lib/communityCard'
import { CoverPhoto } from './CoverPhoto'
import { NationalityPills } from '@/components/ui/NationalityBadges'
import type { NationalityCountry } from '@/lib/nationality'
import { cn } from '@/lib/utils'
import { FitBadge } from '@/components/ui/FitBadge'
import type { FitState } from '@/lib/clubRecruiting'
import { BackGlyph } from '@/components/ui/BackGlyph'
import RolePlaceholder from '@/components/RolePlaceholder'
import { isRoleAvatarRole } from '@/lib/roleAvatar'
import { useProfileT } from '@/i18n/ns/profile'

/**
 * Profile v2 hero (Figma PR1 97:5 / PR2): the best photo full-bleed (540 pt),
 * a top shade + eased bottom scrim, photo progress (tap the left / right third
 * = previous / next), glass 44 buttons, and the identity over the photo —
 * name + age, role line, flag + city, Instagram. Continuous with the
 * Community preview. No photo → the role gradient (owner gets the dashed
 * photo target from the strength card instead).
 */
export interface ProfileHeroProps {
  photos: string[]
  /** The gallery is still being read: the role colour alone, no "no photo" figure yet. */
  photosPending?: boolean
  name: string
  age?: number | null
  roleLine: string | null
  /** "🇬🇧 London" — base city + flag only (ruling 11 Oct). */
  /** Where the member is based. People pass it as text without a flag ('Based in Santander, Spain'); clubs keep '🇪🇸 Santander'. */
  place: string | null
  /** People: the nationality pills (flag + name) and the EU badge under the role line. */
  nationalities?: NationalityCountry[]
  /** They have a nationality but its name and flag are still being read: the line's place is kept. */
  nationalitiesPending?: boolean
  instagram?: string | null
  role: CommunityRole
  owner: boolean
  /** Recruiters only: STRONG / POSSIBLE FIT pill above the name. */
  /** Recruiters only: the one Fit badge (audit B3), glass over the photo. */
  fitPill?: { state: FitState; suffix: string | null } | null
  onBack?: () => void
  onShare: () => void
  /** Public: the ⋯ menu (report / block), rendered by the host. */
  moreMenu?: ReactNode
  onCamera?: () => void
  onSettings?: () => void
  /** Owner only: the Hockia AI mascot, first in the top bar (slice 5, design 2026-12-12). */
  onAi?: () => void
  /** Glass pill above the name, e.g. "Recruiting players" (coach_recruits_for_team). */
  badge?: string | null
  /** Owner with a gap in the role line: "Add your umpire level →" opens the editor. */
  roleLineAction?: (() => void) | null
}

const SCRIM =
  'linear-gradient(180deg, rgba(15,15,20,0) 45%, rgba(15,15,20,0.016) 54.2%, rgba(15,15,20,0.13) 63.3%, rgba(15,15,20,0.44) 72.5%, rgba(15,15,20,0.75) 81.7%, rgba(15,15,20,0.864) 90.8%, rgba(15,15,20,0.88) 100%), linear-gradient(180deg, rgba(15,15,20,0.45) 0%, rgba(15,15,20,0) 22%)'

const GLASS_BTN = cn('flex h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-[rgba(15,15,20,0.35)] text-white', GLASS)

export function ProfileHero({ photos: urls, photosPending = false, name, age, roleLine, place, nationalities = [], nationalitiesPending = false, instagram, role, owner, fitPill, onBack, onShare, moreMenu, onCamera, onSettings, onAi, badge, roleLineAction }: ProfileHeroProps) {
  const t = useProfileT()
  const [index, setIndex] = useState(0)
  // The role colour is always the base; a photo covers it once decoded.
  const { photos, settled, isReady } = useCoverPhotos(urls)
  const count = photos.length
  useEffect(() => { if (index >= count) setIndex(0) }, [count, index])

  const tap = (e: React.MouseEvent<HTMLDivElement>) => {
    if (count < 2) return
    const rect = e.currentTarget.getBoundingClientRect()
    const x = (e.clientX - rect.left) / rect.width
    if (x < 1 / 3) setIndex((i) => (i - 1 + count) % count)
    else if (x > 2 / 3) setIndex((i) => (i + 1) % count)
  }

  const current = photos[index] ?? null
  return (
    <section className="relative h-[540px] w-full overflow-hidden lg:h-[min(480px,max(400px,calc(100dvh-200px)))] xl:h-[min(640px,max(400px,calc(100dvh-200px)))]" data-testid="profile-hero" style={{ backgroundImage: roleGradient(role) }}>
      {current && (
        <div className="absolute inset-0" onClick={tap} aria-hidden="true">
          <CoverPhoto url={isReady(current) ? current : null} />
        </div>
      )}
      {!current && !photosPending && !owner && (
        <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center pb-24">
          <span className="block h-32 w-32 overflow-hidden rounded-full ring-1 ring-white/25"><RolePlaceholder role={isRoleAvatarRole(role) ? role : 'player'} label="" /></span>
        </span>
      )}
      {!current && !photosPending && owner && (
        // PR25: a new profile gets the dashed photo target in the hero itself.
        <button type="button" onClick={onCamera} className="absolute left-1/2 top-[34%] z-10 flex h-[120px] w-[120px] -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center gap-1.5 rounded-full border-2 border-dashed border-white/50 bg-white/10 text-[13px] font-semibold text-white" data-testid="profile-hero-add-photos">
          <Camera className="h-6 w-6" strokeWidth={1.6} /> {t('profileHero.addPhotos')}
        </button>
      )}
      <div className="pointer-events-none absolute inset-0" style={{ backgroundImage: SCRIM }} aria-hidden="true" />

      <div className="absolute inset-x-4 top-[max(env(safe-area-inset-top),12px)] flex items-center justify-between pt-1">
        {owner ? (
          <DrawerMenuButton className={GLASS_BTN} />
        ) : (
          <button type="button" onClick={onBack} aria-label={t('profileHero.back')} className={cn(GLASS_BTN, 'lg:invisible')}><BackGlyph className="h-[22px] w-[22px]" strokeWidth={1.8} /></button>
        )}
        <div className="flex items-center gap-2">
          {owner && onAi ? <HockiaAiButton onClick={onAi} hasSuggestion={false} glass testId="profile-hockia-ai" /> : null}
          {owner && <button type="button" onClick={onCamera} aria-label={t('profileHero.changePhotos')} className={GLASS_BTN}><Camera className="h-[22px] w-[22px]" strokeWidth={1.6} /></button>}
          <button type="button" onClick={onShare} aria-label={t('profileHero.share')} className={GLASS_BTN}><Share className="h-[22px] w-[22px]" strokeWidth={1.6} /></button>
          {/* Owner: Settings lives in the drawer now; the right cluster keeps three icons at most (UX 2026-12-12). */}
          {owner ? (onAi ? null : <button type="button" onClick={onSettings} aria-label={t('profileHero.settings')} className={GLASS_BTN}><Settings className="h-[22px] w-[22px]" strokeWidth={1.6} /></button>) : moreMenu}
        </div>
      </div>

      {count > 1 && settled && (
        <div className="pointer-events-none absolute inset-x-4 top-[calc(max(env(safe-area-inset-top),12px)+56px)] flex gap-1" aria-label={t('profileHero.photoPosition', { index: index + 1, count })}>
          {photos.map((p, i) => (
            <span key={p} className={cn('h-[3px] flex-1 rounded-[2px] transition-colors duration-150', i === index ? 'bg-white' : 'bg-white/40')} />
          ))}
        </div>
      )}

      <div className="pointer-events-none absolute inset-x-4 bottom-6 flex flex-col gap-1.5">
        {badge && (
          <span className={cn('mb-1 inline-flex w-fit items-center gap-1.5 rounded-full border border-white/20 bg-[rgba(15,15,20,0.35)] px-2.5 py-[5px] text-caption font-semibold text-white', GLASS)} data-testid="profile-hero-badge">
            <span className="h-[7px] w-[7px] rounded-full bg-[#a78bfa]" aria-hidden="true" /> {badge}
          </span>
        )}
        {fitPill && (
          <span className="mb-1 flex" data-testid="profile-fit-pill">
            <FitBadge state={fitPill.state} surface="photo" suffix={fitPill.suffix} />
          </span>
        )}
        <h1 className="text-[28px] font-bold leading-[34px] tracking-[-0.28px] text-white" data-testid="profile-hero-name">
          {name}{typeof age === 'number' ? `, ${age}` : ''}
        </h1>
        {roleLineAction ? (
          <button type="button" onClick={roleLineAction} className="pointer-events-auto line-clamp-2 w-fit break-words text-left text-[15px] leading-5 text-white/90">{roleLine}{'\u00a0'}→</button>
        ) : roleLine && <p className="line-clamp-2 break-words text-[15px] leading-5 text-white/90">{roleLine}</p>}
        {nationalities.length === 0 && nationalitiesPending && <span className="h-[33px]" aria-hidden="true" />}
        {nationalities.length > 0 && <NationalityPills nationalities={nationalities} className="pointer-events-auto pt-0.5" />}
        {(place || instagram) && (
          <div className="flex items-center gap-2.5">
            {place && <p className="truncate text-secondary text-white/85">{place}</p>}
            {instagram && (
              <a
                href={`https://instagram.com/${instagram}`}
                target="_blank"
                rel="noopener noreferrer"
                className={cn('relative before:absolute before:inset-x-0 before:-inset-y-[11px] pointer-events-auto inline-flex items-center gap-1 rounded-full bg-[rgba(15,15,20,0.35)] px-2 py-[3px] text-caption text-white', GLASS)}
              >
                <Instagram className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" /> {instagram}
              </a>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
