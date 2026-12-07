/**
 * BlockReasonSheet: the optional "why did you block …?" after a block. A tap
 * saves the reason on the member's own block; Skip saves nothing; a failed
 * save never shows an error (the block itself is already done).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, cleanup, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const { rpcSpy, toastSpy } = vi.hoisted(() => ({ rpcSpy: vi.fn(), toastSpy: vi.fn() }))

vi.mock('@/lib/supabase', () => ({ supabase: { rpc: rpcSpy } }))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() } }))
vi.mock('@/lib/toast', () => ({ useToastStore: (sel: (s: { addToast: typeof toastSpy }) => unknown) => sel({ addToast: toastSpy }) }))
vi.mock('@/components/ui/BottomSheet', () => ({
  BottomSheet: ({ open, children }: { open: boolean; children: React.ReactNode }) => (open ? <div>{children}</div> : null),
}))

import { BlockReasonSheet } from '@/components/safety/BlockReasonSheet'
import { askBlockReason, useBlockReasonPrompt } from '@/lib/blockReasonPrompt'

describe('BlockReasonSheet', () => {
  beforeEach(() => {
    cleanup()
    rpcSpy.mockReset().mockResolvedValue({ error: null })
    toastSpy.mockReset()
    useBlockReasonPrompt.setState({ target: null })
  })

  it('stays closed until a block asks for it', () => {
    render(<BlockReasonSheet />)
    expect(screen.queryByTestId('block-reason-sheet')).not.toBeInTheDocument()
  })

  it('saves the tapped reason on the block and closes', async () => {
    render(<BlockReasonSheet />)
    act(() => askBlockReason({ id: 'member-1', name: 'Sam' }))
    expect(screen.getByText('Why did you block Sam?')).toBeInTheDocument()
    await userEvent.click(screen.getByTestId('block-reason-harassment'))
    expect(rpcSpy).toHaveBeenCalledWith('set_block_reason', { p_blocked_id: 'member-1', p_reason: 'harassment' })
    await waitFor(() => expect(screen.queryByTestId('block-reason-sheet')).not.toBeInTheDocument())
    expect(toastSpy).toHaveBeenCalledWith('Thanks for telling us', 'success')
  })

  it('Skip closes without saving anything', async () => {
    render(<BlockReasonSheet />)
    act(() => askBlockReason({ id: 'member-1', name: 'Sam' }))
    await userEvent.click(screen.getByTestId('block-reason-skip'))
    expect(rpcSpy).not.toHaveBeenCalled()
    expect(screen.queryByTestId('block-reason-sheet')).not.toBeInTheDocument()
  })

  it('closes quietly when the save fails', async () => {
    rpcSpy.mockResolvedValue({ error: { message: 'nope' } })
    render(<BlockReasonSheet />)
    act(() => askBlockReason({ id: 'member-1', name: null }))
    expect(screen.getByText('Why did you block this member?')).toBeInTheDocument()
    await userEvent.click(screen.getByTestId('block-reason-other'))
    await waitFor(() => expect(screen.queryByTestId('block-reason-sheet')).not.toBeInTheDocument())
    expect(toastSpy).not.toHaveBeenCalled()
  })
})
