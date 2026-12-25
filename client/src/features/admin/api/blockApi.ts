/** Blocking an account with a reason, and the email that tells the person. */
import { call, clearTodayCache } from './portalApi'
import { adminAction } from './adminApi'
import type { BlockReasonKey, BlockState, EmailOutcome, WaitingEmail } from '../lib/blockReasons'

/** Opening a block's record is logged by the server. */
export const getBlockState = (profileId: string) => call<BlockState>('admin_get_block_state', { p_profile_id: profileId })

export const getWaitingEmails = () => call<WaitingEmail[]>('admin_get_block_emails_waiting')

export interface BlockInput { profileId: string; reasonKey: BlockReasonKey; section: number; text: string; note: string; notify: boolean; reportId?: string | null }

export async function blockAccount(input: BlockInput): Promise<{ already_blocked: boolean }> {
  const result = await call<{ already_blocked: boolean }>('admin_block_account', {
    p_profile_id: input.profileId, p_reason_key: input.reasonKey, p_terms_section: input.section, p_member_text: input.text,
    p_internal_note: input.note || null, p_notify: input.notify, p_report_id: input.reportId ?? null,
  })
  clearTodayCache() // the menu badge counts waiting reports
  return result
}

export const setBlockEmail = (profileId: string, reasonKey: BlockReasonKey, section: number, text: string) =>
  call('admin_set_block_email', { p_profile_id: profileId, p_reason_key: reasonKey, p_terms_section: section, p_member_text: text }, true)

/**
 * Send, and say what really happened. Never throws: the block or unblock is
 * already done, and an email that failed is a state to show, not an error.
 */
export async function sendAccountEmail(profileId: string, kind: 'closed' | 'reopened'): Promise<EmailOutcome> {
  try {
    const outcome = await adminAction<{ state: 'sent' | 'failed' | 'nothing_to_send'; error?: string; error_at?: string | null }>(
      kind === 'closed' ? 'send_block_email' : 'send_reopen_email', profileId)
    if (outcome.state !== 'nothing_to_send') return { state: outcome.state, error: outcome.error, errorAt: outcome.error_at, at: new Date().toISOString(), tried: new Date().toISOString() }
  } catch {
    // Fall through: the server knows whether it left.
  }
  try {
    const { notice } = await getBlockState(profileId)
    if (!notice) return { state: 'none' }
    const state = kind === 'closed' ? notice.email_state : notice.reopen_state
    // Asked to send and still waiting: the request never got there.
    return {
      state: state === 'pending' ? 'failed' : state,
      error: state === 'pending' ? 'not_sent' : kind === 'closed' ? notice.email_error : notice.reopen_error,
      errorAt: kind === 'closed' ? notice.email_error_at : notice.reopen_error_at,
      at: kind === 'closed' ? notice.email_sent_at : notice.reopen_sent_at,
      tried: kind === 'closed' ? notice.email_attempted_at : notice.reopen_attempted_at,
    }
  } catch {
    return { state: 'failed', error: 'unknown' }
  }
}
