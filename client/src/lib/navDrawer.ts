import { campsPageOn } from '@/lib/campsSwitch'

// Phone navigation v2 (founder 2026-12-10, build go 2026-12-12): the left
// drawer opened by the avatar in the root top bar. Profile, the role's own
// tools and Settings live here now that the Profile tab has left the bar.
// Pure (no React, no Supabase) so the per-role rows unit-test directly.
// Every row links to a screen that already exists; no route changes.

export type DrawerRole = 'player' | 'coach' | 'club' | 'brand' | 'umpire'

/** Icon ids; components/nav/NavDrawer maps them to the app's icon set. */
export type DrawerIcon =
  | 'search' | 'post' | 'squad' | 'club' | 'viewers'
  | 'applied' | 'availability' | 'passports' | 'references' | 'friends' | 'partnerships'
  | 'myOpportunities' | 'campaigns' | 'ambassadors' | 'followers' | 'products' | 'openToPartners'
  | 'matches' | 'level' | 'marketplace' | 'world' | 'settings' | 'help'

export interface DrawerRow {
  id: string
  /** Key under `navDrawer.rows` in the common namespace. */
  labelKey: string
  icon: DrawerIcon
  to: string
}

export interface DrawerGroup {
  id: string
  /** Key under `navDrawer.groups`. */
  titleKey: string
  rows: DrawerRow[]
}

const row = (id: string, icon: DrawerIcon, to: string): DrawerRow => ({ id, labelKey: id, icon, to })

const FIND_PLAYERS = row('findPlayers', 'search', '/dashboard/find-players')
const APPLIED = row('applied', 'applied', '/opportunities/applications')
const REFERENCES = row('references', 'references', '/dashboard/profile/references')
const FRIENDS = row('friends', 'friends', '/dashboard/profile/friends')

/**
 * The drawer's groups for a role, in order. `recruits` is the coach's
 * coach_recruits_for_team flag: only coaches who recruit get "Recruiting".
 * Shortlist is not a row (decision 9): it lives inside Find players.
 */
export function drawerGroups(role: DrawerRole, opts: { recruits?: boolean } = {}): DrawerGroup[] {
  const explore: DrawerGroup = {
    id: 'explore',
    titleKey: 'explore',
    rows: [row('marketplace', 'marketplace', '/community/brands'), row('world', 'world', '/world')],
  }
  switch (role) {
    case 'club':
      return [{
        id: 'recruiting', titleKey: 'recruiting', rows: [
          FIND_PLAYERS,
          row('postOpportunity', 'post', '/dashboard/opportunities/new'),
          row('squad', 'squad', '/dashboard/profile/members'),
          row('clubLeague', 'club', '/dashboard/profile/league'),
          row('viewers', 'viewers', '/dashboard/profile?section=viewers'),
        ],
      }, explore]
    case 'player':
      return [{
        id: 'yourHockey', titleKey: 'yourHockey', rows: [
          APPLIED,
          row('availability', 'availability', '/dashboard/profile/open-to-play'),
          row('passports', 'passports', '/dashboard/profile/passports'),
          REFERENCES,
          FRIENDS,
          row('partnerships', 'partnerships', '/settings/brand-partnerships'),
        ],
      }, explore]
    case 'coach': {
      const groups: DrawerGroup[] = [{
        id: 'yourHockey', titleKey: 'yourHockey', rows: [
          APPLIED,
          // Coaches switch Open to coach in Settings › Availability (no own screen yet).
          row('openToCoach', 'availability', '/settings#availability'),
          REFERENCES,
          FRIENDS,
        ],
      }]
      if (opts.recruits) {
        groups.push({
          id: 'recruiting', titleKey: 'recruiting', rows: [
            row('myOpportunities', 'myOpportunities', '/opportunities?view=mine'),
            FIND_PLAYERS,
          ],
        })
      }
      return [...groups, explore]
    }
    case 'brand':
      return [{
        id: 'yourBrand', titleKey: 'yourBrand', rows: [
          row('campaigns', 'campaigns', '/dashboard/offers'),
          row('ambassadors', 'ambassadors', '/dashboard/ambassadors'),
          row('followers', 'followers', '/dashboard/profile?tab=followers'),
          row('products', 'products', '/dashboard/profile?tab=products'),
          // The Open to partners switch sits on the brand's own profile.
          row('openToPartners', 'openToPartners', '/dashboard/profile?section=partners'),
        ],
      }, explore]
    case 'umpire':
      return [{
        id: 'yourHockey', titleKey: 'yourHockey', rows: [
          row('matches', 'matches', '/dashboard/profile?tab=officiating'),
          // Level and federation are edited in Edit profile, which opens at them.
          row('levelFederation', 'level', '/dashboard/profile?action=edit&field=level'),
          REFERENCES,
          FRIENDS,
        ],
      }, explore]
  }
}

/** Footer rows for every role. Sign out stays inside Settings. */
export const DRAWER_FOOTER: DrawerRow[] = [
  row('settings', 'settings', '/settings'),
  row('help', 'help', '/settings#support'),
]

/** "View profile" label key for the drawer header. */
export function viewProfileKey(role: DrawerRole): 'viewClubProfile' | 'viewBrandProfile' | 'viewProfile' {
  return role === 'club' ? 'viewClubProfile' : role === 'brand' ? 'viewBrandProfile' : 'viewProfile'
}

export function isDrawerRole(role: unknown): role is DrawerRole {
  return role === 'player' || role === 'coach' || role === 'club' || role === 'brand' || role === 'umpire'
}

// ── Bottom bar (decision 2) ───────────────────────────────────────────────

/** 'camps' takes the place of 'activity' while Camps & brands is on (lib/campsSwitch). */
export type TabId = 'home' | 'community' | 'opportunities' | 'activity' | 'camps' | 'messages'

/**
 * Which of the five tabs a path belongs to, or null. Activity = today's
 * /inbox/activity and /inbox/requests (merged in slice 2); Messages = /inbox,
 * /inbox/messages and /messages. A role's applicants under
 * /dashboard/opportunities belong to Opportunities. With Camps & brands on,
 * Activity is an inner page of the bell, so its paths belong to no tab.
 */
export function tabForPath(pathname: string): TabId | null {
  const p = pathname.replace(/\/+$/, '') || '/'
  const under = (base: string) => p === base || p.startsWith(base + '/')
  if (under('/inbox/activity') || under('/inbox/requests') || under('/notifications')) return campsPageOn() ? null : 'activity'
  if (campsPageOn() && under('/marketplace')) return 'camps'
  if (under('/inbox') || under('/messages')) return 'messages'
  if (under('/home')) return 'home'
  if (under('/community')) return 'community'
  if (under('/opportunities') || under('/dashboard/opportunities')) return 'opportunities'
  return null
}

/** The root screens: the five tabs' own top level, where the avatar opens the drawer. */
export function isRootPath(pathname: string): boolean {
  const p = pathname.replace(/\/+$/, '') || '/'
  const fourth = campsPageOn() ? ['/marketplace'] : ['/inbox/activity', '/inbox/requests']
  return ['/home', '/community', '/opportunities', ...fourth, '/inbox', '/inbox/messages'].includes(p) || /^\/community\/[^/]+$/.test(p)
}

/**
 * Swipe to close (UX 2026-12-12): the drawer follows a right-to-left drag and
 * closes past a third of its width or on a fast flick (over 0.5 px/ms).
 * `dx` is the horizontal travel (negative = towards the left edge).
 */
export function drawerSwipeCloses(dx: number, ms: number, width: number): boolean {
  if (dx >= 0) return false
  const travel = -dx
  return travel > width / 3 || (travel > 24 && travel / Math.max(ms, 1) > 0.5)
}

