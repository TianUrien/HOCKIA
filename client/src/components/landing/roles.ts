/** The five roles, in the order the home page speaks to them. */
export const ROLES = ['player', 'club', 'coach', 'umpire', 'brand'] as const
export type Role = (typeof ROLES)[number]
/** Where a role's banner is on the page: #clubs, #coaches. */
export const roleAnchor = (role: Role) => (role === 'coach' ? 'coaches' : `${role}s`)
