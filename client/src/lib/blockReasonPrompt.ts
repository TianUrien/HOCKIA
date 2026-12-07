import { create } from 'zustand'

/** Same keys as the server list (set_block_reason, user_blocks.reason). */
export const BLOCK_REASONS = ['spam', 'harassment', 'inappropriate', 'fake_profile', 'no_contact', 'other'] as const
export type BlockReason = (typeof BLOCK_REASONS)[number]

export interface BlockReasonTarget {
  id: string
  name: string | null
}

interface BlockReasonPromptState {
  target: BlockReasonTarget | null
  ask: (target: BlockReasonTarget) => void
  close: () => void
}

/**
 * "Why did you block …?" (founder 2026-12-07). The block has already
 * happened when this opens: the question is optional and never stands
 * between a member and the block. One store so every block path (chat menu,
 * conversation menu, profile menu) asks the same way, and the sheet survives
 * the navigation that follows a block.
 */
export const useBlockReasonPrompt = create<BlockReasonPromptState>((set) => ({
  target: null,
  ask: (target) => set({ target }),
  close: () => set({ target: null }),
}))

export const askBlockReason = (target: BlockReasonTarget) => useBlockReasonPrompt.getState().ask(target)
