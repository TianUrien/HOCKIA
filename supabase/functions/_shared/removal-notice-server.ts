// NOTE: This file runs on Supabase Edge Functions (Deno runtime).
declare const Deno: { env: { get(key: string): string | undefined } }

import { sendRemovalNotice, type RemovalNoticeDeps, type RemovalNoticeOutcome } from './content-removed-email.ts'
import { createLogger, sendTrackedEmail } from './email-sender.ts'
import type { getServiceClient } from './supabase-client.ts'

/** sendRemovalNotice with the real database, address book and mail service. */
export function tellAuthorWith(supabase: ReturnType<typeof getServiceClient>, prefix: string): (holdId: string) => Promise<RemovalNoticeOutcome> {
  const logger = createLogger(prefix, crypto.randomUUID().slice(0, 8))
  const deps: RemovalNoticeDeps = {
    rpc: async (name, args) => {
      const { data, error } = await supabase.rpc(name as never, args as never)
      return { data, error }
    },
    address: async (id) => {
      const { data, error } = await supabase.auth.admin.getUserById(id)
      return { email: data?.user?.email ?? null, error: !!error }
    },
    send: (mail) => {
      const resendApiKey = Deno.env.get('RESEND_API_KEY')
      if (!resendApiKey) return Promise.resolve({ success: false })
      return sendTrackedEmail({ supabase, resendApiKey, logger, accountNotice: true, ...mail })
    },
  }
  return (holdId) => sendRemovalNotice(holdId, deps)
}
