import { isEnglish } from '@/i18n/format'
import { tProfileEdit } from '@/i18n/ns/profileEdit'
import { humanizeToken } from '@/lib/identity'

/** Stored match formats of an umpire's appointment. */
export const MATCH_FORMAT_TEXT: Readonly<Record<string, () => string>> = {
  outdoor_11v11: () => tProfileEdit('umpireSection.formatOutdoor'),
  hockey5s: () => 'Hockey5s',
  indoor_5v5: () => tProfileEdit('umpireSection.formatIndoor'),
  other: () => tProfileEdit('umpireSection.formatOther'),
}

/** A stored match format as a member reads it (fault 58). English keeps the stored words. */
export function matchFormatText(value: string | null | undefined): string | null {
  if (!value) return null
  if (!isEnglish() && Object.prototype.hasOwnProperty.call(MATCH_FORMAT_TEXT, value)) return MATCH_FORMAT_TEXT[value]()
  return humanizeToken(value)
}
