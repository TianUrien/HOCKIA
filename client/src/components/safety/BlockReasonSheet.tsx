import { useState } from 'react'
import { BottomSheet } from '@/components/ui/BottomSheet'
import { supabase } from '@/lib/supabase'
import { logger } from '@/lib/logger'
import { useToastStore } from '@/lib/toast'
import { BLOCK_REASONS, useBlockReasonPrompt } from '@/lib/blockReasonPrompt'
import type { BlockReason } from '@/lib/blockReasonPrompt'
import { useInboxT } from '@/i18n/ns/inbox'

/**
 * Optional one-tap "why did you block …?" shown after a block (founder
 * 2026-12-07). Mounted once at the app root; opened through
 * askBlockReason(). Tapping a reason saves it on the member's own block row
 * (set_block_reason) and closes; Skip, the scrim and Escape close without
 * saving. A failed save is logged and never shown: the block itself is done.
 * Only admins see the answer; the blocked person is never told.
 */
export function BlockReasonSheet() {
  const t = useInboxT()
  const target = useBlockReasonPrompt((s) => s.target)
  const close = useBlockReasonPrompt((s) => s.close)
  const addToast = useToastStore((s) => s.addToast)
  const [saving, setSaving] = useState<BlockReason | null>(null)

  const choose = async (reason: BlockReason) => {
    if (!target || saving) return
    setSaving(reason)
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any).rpc('set_block_reason', { p_blocked_id: target.id, p_reason: reason })
      if (error) throw error
      addToast(t('safety.blockReason.thanks'), 'success')
    } catch (err) {
      logger.error('[BlockReasonSheet] could not save the reason', err)
    } finally {
      setSaving(null)
      close()
    }
  }

  const title = target?.name ? t('safety.blockReason.title', { name: target.name }) : t('safety.blockReason.titleNoName')

  return (
    <BottomSheet open={Boolean(target)} onClose={() => { if (!saving) close() }} ariaLabel={title} initialFocus="panel">
      <div className="px-5 pb-2 pt-2" data-testid="block-reason-sheet">
        <h2 className="text-center text-title text-ink-1">{title}</h2>
        <p className="mt-2 text-center text-row leading-[21px] text-ink-2">{t('safety.blockReason.message')}</p>
        <ul className="mt-4 flex flex-col gap-2">
          {BLOCK_REASONS.map((reason) => (
            <li key={reason}>
              <button
                type="button"
                onClick={() => void choose(reason)}
                disabled={saving !== null}
                className="flex h-12 w-full items-center rounded-[16px] border border-line bg-white px-4 text-left text-[16px] font-medium text-ink-1 active:bg-hockia-soft disabled:opacity-60"
                data-testid={`block-reason-${reason}`}
              >
                {t(`safety.blockReason.reasons.${reason}`)}
              </button>
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={close}
          disabled={saving !== null}
          className="mt-1 flex h-11 w-full items-center justify-center text-[16px] font-semibold text-ink-1 disabled:opacity-60"
          data-testid="block-reason-skip"
        >
          {t('safety.blockReason.skip')}
        </button>
      </div>
    </BottomSheet>
  )
}
