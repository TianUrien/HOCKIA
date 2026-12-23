// NOTE: This file runs on Supabase Edge Functions (Deno runtime).

/**
 * Keyed hash of an account's email.
 *
 * Used where Hockia must be able to recognise an address later without
 * keeping the address: the record kept for 12 months when a reported account
 * is deleted. The key (HOCKIA_IDENTITY_HMAC_KEY) lives in the functions'
 * secrets and never reaches the database, so the stored value cannot be turned
 * back into an address, nor be recomputed, by anyone who only has the data.
 *
 * Each use has its own purpose label, so a hash kept for one purpose never
 * matches a hash kept for another, even for the same address.
 *
 * Returns null when there is no key or no address: the caller decides what a
 * missing hash means. It never throws.
 */

export type IdentityPurpose = 'report-identity'

const KEY_ENV = 'HOCKIA_IDENTITY_HMAC_KEY'
/** Shorter keys are refused: a guessable key makes the hash reversible by trial. */
const MIN_KEY_LENGTH = 32

export function normalizeEmailForHash(email: string): string {
  return email.trim().toLowerCase()
}

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')
}

export async function identityHash(
  purpose: IdentityPurpose,
  email: string | null | undefined,
  // deno-lint-ignore no-explicit-any
  key: string | undefined = (globalThis as any).Deno?.env.get(KEY_ENV),
): Promise<string | null> {
  if (!email || !email.trim()) return null
  if (!key || key.length < MIN_KEY_LENGTH) return null
  try {
    const enc = new TextEncoder()
    const cryptoKey = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    const sig = await crypto.subtle.sign('HMAC', cryptoKey, enc.encode(`${purpose}:v1:${normalizeEmailForHash(email)}`))
    return toHex(sig)
  } catch {
    return null
  }
}

/** Any Supabase client. Loosely typed: the generated types list only the
 *  functions that existed when they were last generated. */
interface RpcClient {
  // deno-lint-ignore no-explicit-any
  rpc: any
}

export type StageOutcome = 'not_reported' | 'staged' | 'staged_without_hash' | 'failed'

/**
 * Call just before deleting an account, on every path that deletes one. If
 * the account has reports against it, the hash is kept with them; if it has
 * none, nothing is stored. Never throws and never blocks the deletion: a
 * person's right to delete their account does not depend on our bookkeeping.
 */
export async function stageDeletedAccountIdentity(
  supabase: RpcClient,
  profileId: string,
  email: string | null | undefined,
  key?: string,
): Promise<StageOutcome> {
  try {
    const hash = key === undefined ? await identityHash('report-identity', email) : await identityHash('report-identity', email, key)
    const { data, error } = (await supabase.rpc('stage_deleted_account_identity', {
      p_profile_id: profileId,
      p_identity_hash: hash,
    })) as { data: unknown; error: { message: string } | null }
    if (error) return 'failed'
    if (data !== true) return 'not_reported'
    return hash ? 'staged' : 'staged_without_hash'
  } catch {
    return 'failed'
  }
}
