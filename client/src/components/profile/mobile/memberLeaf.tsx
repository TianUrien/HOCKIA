import type { StackScreen } from '@/components/nav/PushStack'
import CommentsTab from '@/components/CommentsTab'
import ProfilePostsTab from '@/components/ProfilePostsTab'
import type { Profile } from '@/lib/supabase'
import { tProfile } from '@/i18n/ns/profile'
import CareerScreen from './CareerScreen'
import FriendsScreen from './FriendsScreen'
import GalleryScreen from './GalleryScreen'
import ManageMediaScreen from './ManageMediaScreen'
import { ProfileLeaf } from './ProfileLeaf'
import ReferencesScreen from './ReferencesScreen'

/** Sub-screens every member profile shares, whatever the role. */
export type MemberLeafId = 'friends' | 'references' | 'career' | 'gallery' | 'manage-photos' | 'posts' | 'comments'

interface MemberLeafOptions {
  profile: Partial<Profile> & Pick<Profile, 'id' | 'role' | 'full_name' | 'avatar_url'>
  mode: 'own' | 'public'
  back: () => void
  /** False when the profile is not the screen underneath (useLeafNavigation). */
  swipe: boolean
  openReferenceId?: string | null
  highlightedCommentIds?: Set<string>
}

/**
 * One of the shared sub-screens, ready for PushStack. Coaches and umpires use
 * the player's screens; posts and comments keep their content in a ProfileLeaf.
 */
export function memberLeaf(id: MemberLeafId, { profile, mode, back, swipe, openReferenceId = null, highlightedCommentIds }: MemberLeafOptions): StackScreen {
  const person = { profileId: profile.id, profileName: profile.full_name ?? null, profileRole: profile.role ?? null, mode, onBack: back }
  const node = (() => {
    switch (id) {
      case 'friends': return <FriendsScreen {...person} />
      case 'references': return <ReferencesScreen {...person} initialReferenceId={openReferenceId} />
      case 'career': return <CareerScreen profileId={profile.id} mode={mode} profileRole={profile.role} onBack={back} />
      case 'gallery': return <GalleryScreen profile={profile} mode={mode} onBack={back} />
      case 'manage-photos': return <ManageMediaScreen profileId={profile.id} onBack={back} photosOnly />
      case 'posts': return (
        <ProfileLeaf title={tProfile('profileLeaf.posts')} onBack={back} testId="posts-leaf">
          <ProfilePostsTab profileId={profile.id} readOnly={mode === 'public'} />
        </ProfileLeaf>
      )
      case 'comments': return (
        <ProfileLeaf title={tProfile('profileLeaf.comments')} onBack={back} testId="comments-leaf">
          <CommentsTab profileId={profile.id} profileRole={profile.role} highlightedCommentIds={highlightedCommentIds} hideTitle />
        </ProfileLeaf>
      )
    }
  })()
  return { key: id, depth: 1, back, swipe, node }
}
