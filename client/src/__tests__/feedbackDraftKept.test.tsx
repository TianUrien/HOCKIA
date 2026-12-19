/** A swipe or a tap outside Send feedback must never lose what the member wrote (UX lead, 2026-12-19). */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import FeedbackModal from '@/components/FeedbackModal'
import { clearFeedbackDraft } from '@/lib/feedbackDraft'

const rpc = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase', () => ({ supabase: { rpc, functions: { invoke: () => Promise.resolve({}) } } }))
vi.mock('@/lib/analytics', () => ({ trackFeedbackSubmitted: vi.fn() }))
vi.mock('@/components/HockiaHelpLine', () => ({ HockiaHelpLine: () => null }))

const TEXT = 'The list of applicants does not open when I tap it twice.'
const body = () => screen.getByTestId('feedback-body') as HTMLTextAreaElement
const write = () => {
  fireEvent.click(screen.getByTestId('feedback-category-bug'))
  fireEvent.change(body(), { target: { value: TEXT } })
  fireEvent.click(screen.getByRole('checkbox'))
}
// The screens that unmount the sheet on close, the harder case.
const open = (onClose = () => {}) => render(<FeedbackModal open onClose={onClose} />)

beforeEach(() => { clearFeedbackDraft(); rpc.mockReset() })

it('closed by the scrim and opened again: category, text and urgent are there', () => {
  const onClose = vi.fn()
  const first = open(onClose)
  write()
  fireEvent.click(screen.getByRole('dialog').previousElementSibling!)
  expect(onClose).toHaveBeenCalled()
  first.unmount()
  open()
  expect(body().value).toBe(TEXT)
  expect(screen.getByTestId('feedback-category-bug')).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByRole('checkbox')).toBeChecked()
})

it('sent and opened again: empty', async () => {
  rpc.mockResolvedValue({ data: 'id', error: null })
  const first = open()
  write()
  fireEvent.click(screen.getByRole('button', { name: 'Send feedback' }))
  await screen.findByText('Thanks, we got it.')
  first.unmount()
  open()
  expect(body().value).toBe('')
  expect(screen.getByTestId('feedback-category-bug')).toHaveAttribute('aria-pressed', 'false')
  expect(screen.getByRole('checkbox')).not.toBeChecked()
})

it('a send that fails keeps the text', async () => {
  rpc.mockResolvedValue({ data: null, error: { message: 'down' } })
  open()
  write()
  fireEvent.click(screen.getByRole('button', { name: 'Send feedback' }))
  await screen.findByRole('alert')
  expect(body().value).toBe(TEXT)
})

it('signing out clears it: the next account on this phone never sees it', () => {
  const auth = readFileSync(resolve(__dirname, '../lib/auth.ts'), 'utf8')
  expect(auth.slice(auth.indexOf('clearLocalSession = async'))).toMatch(/clearOfferContacts\(\)\n\s*clearFeedbackDraft\(\)/)
})
