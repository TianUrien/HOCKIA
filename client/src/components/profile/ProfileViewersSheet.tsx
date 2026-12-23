import type { ReactNode } from 'react'
import { BottomSheet } from '@/components/ui/BottomSheet'
import { ProfileViewersSection } from '@/components/ProfileViewersSection'
import { useViewersDeepLink } from '@/hooks/useViewersDeepLink'
import { useProfileT } from '@/i18n/ns/profile'

/** Who viewed the member's own profile: one sheet for every role. */
export function ProfileViewersSheet({ open, onClose, club = false, children }: {
  open: boolean
  onClose: () => void
  club?: boolean
  /** A line above the list (the brand's searches). */
  children?: ReactNode
}) {
  const t = useProfileT()
  return (
    <BottomSheet open={open} onClose={onClose} ariaLabel={t(club ? 'profileViewersSection.titleClub' : 'profileViewersSection.title')}>
      <div className="px-1 pb-4" data-testid="profile-viewers-sheet">
        {children}
        <ProfileViewersSection club={club} onLeave={onClose} />
      </div>
    </BottomSheet>
  )
}

/** The sheet opened by a link, over the member's own profile. */
export function ProfileViewersLinkSheet({ profileId, club = false }: { profileId: string; club?: boolean }) {
  const [open, setOpen] = useViewersDeepLink(profileId)
  return <ProfileViewersSheet open={open} onClose={() => setOpen(false)} club={club} />
}
