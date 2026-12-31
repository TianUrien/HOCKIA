import { supabase } from '@/lib/supabase'
import { logger } from '@/lib/logger'
import type { ApplicationFactsRow } from '@/lib/applicationRole'

/**
 * The two reads of lib/applicationRole. Both are fenced on the server (hidden
 * profiles, blocked pairs, only the publisher or the applicant). A failure
 * leaves the list as it was before two roles: everyone read by their profile.
 */
async function readRoleRows<T>(fn: string, arg: string, ids: string[]): Promise<T[]> {
  const out: T[] = []
  try {
    for (let i = 0; i < ids.length; i += 200) {
      const res = await supabase.rpc(fn as never, { [arg]: ids.slice(i, i + 200) } as never)
      if (!res || res.error) { logger.debug(`[${fn}] read failed`, res?.error); return [] }
      out.push(...((res.data ?? []) as unknown as T[]))
    }
  } catch (err) {
    logger.debug(`[${fn}] read failed`, err)
    return []
  }
  return out
}
export function readApplicationRoles(applicationIds: string[]): Promise<ApplicationFactsRow[]> {
  return readRoleRows<ApplicationFactsRow>('get_application_role_facts', 'p_application_ids', applicationIds)
}
export function readExtraRoles(profileIds: string[]): Promise<{ profile_id: string; role: string }[]> {
  return readRoleRows<{ profile_id: string; role: string }>('get_profile_extra_roles', 'p_ids', [...new Set(profileIds)])
}
