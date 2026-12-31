import { supabase } from '@/lib/supabase'
import { logger } from '@/lib/logger'
import type { ApplicationFactsRow } from '@/lib/applicationRole'

/**
 * The two reads of lib/applicationRole. Both are fenced on the server (hidden
 * profiles, blocked pairs, only the publisher or the applicant).
 *
 * A FAILED read is not "no second role" (design, 31 December): with the first
 * read missing, a coach who applied to play would be shown as a coach under a
 * player opportunity. So readApplicationRoles tries once more and then throws,
 * and the screen shows its own "could not load". Empty is empty. The second
 * read only adds the mark and the tile, so it may fail in silence.
 *
 * One exception: a server that does not have the function yet knows no second
 * roles at all, so "function not found" (PGRST202) is an empty answer.
 */
const FUNCTION_NOT_FOUND = 'PGRST202'
// Asked once per visit: a server without the function is not asked again.
const missing = new Set<string>()
/** Tests only. */
export function resetRoleReadsForTests(): void { missing.clear() }
type RpcResult = { data: unknown; error: { code?: string; message?: string } | null } | null | undefined

async function rpcRows<T>(fn: string, arg: string, ids: string[]): Promise<T[]> {
  const out: T[] = []
  if (missing.has(fn)) return out
  for (let i = 0; i < ids.length; i += 200) {
    const res = (await supabase.rpc(fn as never, { [arg]: ids.slice(i, i + 200) } as never)) as RpcResult
    if (res?.error) {
      if (res.error.code === FUNCTION_NOT_FOUND) { missing.add(fn); return [] }
      throw new Error(`${fn}: ${res.error.message ?? res.error.code ?? 'failed'}`)
    }
    out.push(...((res?.data ?? []) as T[]))
  }
  return out
}

export async function readApplicationRoles(applicationIds: string[]): Promise<ApplicationFactsRow[]> {
  if (!applicationIds.length) return []
  try {
    return await rpcRows<ApplicationFactsRow>('get_application_role_facts', 'p_application_ids', applicationIds)
  } catch (err) {
    logger.debug('[applicationRoles] read failed, trying once more', err)
    return rpcRows<ApplicationFactsRow>('get_application_role_facts', 'p_application_ids', applicationIds)
  }
}

export async function readExtraRoles(profileIds: string[]): Promise<{ profile_id: string; role: string }[]> {
  const ids = [...new Set(profileIds)]
  if (!ids.length) return []
  try {
    return await rpcRows<{ profile_id: string; role: string }>('get_profile_extra_roles', 'p_ids', ids)
  } catch (err) {
    logger.debug('[extraRoles] read failed', err)
    return []
  }
}
