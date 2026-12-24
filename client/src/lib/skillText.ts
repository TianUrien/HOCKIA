import { tClub } from '@/i18n/ns/club'
import { humanizeToken } from '@/lib/identity'

/** The specialist vocabulary (lib/specialistSkills values) in its short form. */
export const SKILL_TEXT: Readonly<Record<string, () => string>> = {
  drag_flicker: () => tClub('postRoleLib.skills.dragFlicker'),
  penalty_corner: () => tClub('postRoleLib.skills.penaltyCorner'),
  defensive_leader: () => tClub('postRoleLib.skills.defensiveLeader'),
  target_forward: () => tClub('postRoleLib.skills.targetForward'),
  pressing: () => tClub('postRoleLib.skills.pressing'),
  playmaker: () => tClub('postRoleLib.skills.playmaker'),
  indoor: () => tClub('postRoleLib.skills.indoor'),
  sweeper_keeper: () => tClub('postRoleLib.skills.sweeperKeeper'),
}

/**
 * A stored skill as a member reads it, in the interface language (fault 58:
 * "Drag flicker" showed in English inside the Spanish app). An unknown or
 * retired value still reads cleanly.
 */
export function skillText(value: string | null | undefined): string | null {
  if (!value) return null
  return Object.prototype.hasOwnProperty.call(SKILL_TEXT, value) ? SKILL_TEXT[value]() : humanizeToken(value)
}
