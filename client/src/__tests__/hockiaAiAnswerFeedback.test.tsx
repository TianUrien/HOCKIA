/**
 * Hockia AI answer feedback: the thumbs under an answer and the row they save.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const { saveSpy, clearSpy } = vi.hoisted(() => ({ saveSpy: vi.fn(), clearSpy: vi.fn() }))

vi.mock('@/lib/hockiaAiFeedback', async (orig) => ({
  ...(await orig<typeof import('@/lib/hockiaAiFeedback')>()),
  saveAiFeedback: saveSpy,
  clearAiFeedback: clearSpy,
}))
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() } }))
vi.mock('@/lib/trackDbEvent', () => ({ trackDbEvent: vi.fn() }))
vi.mock('@/lib/haptics', () => ({ hapticSelection: vi.fn(), hapticLight: vi.fn() }))

import { AnswerFeedback } from '@/components/hockiaAi/AnswerFeedback'
import { aiFeedbackGiven, aiFeedbackRow } from '@/lib/hockiaAiFeedback'

const props = { userId: 'u1', messageId: 'm1', question: 'Find me a goalkeeper', answer: 'Here are three goalkeepers.', kind: 'results' }

describe('AnswerFeedback', () => {
  beforeEach(() => {
    cleanup()
    aiFeedbackGiven.clear()
    saveSpy.mockReset().mockResolvedValue(true)
    clearSpy.mockReset().mockResolvedValue(true)
  })

  it('saves a thumbs up with the question and the answer, and thanks the member', async () => {
    render(<AnswerFeedback {...props} />)
    await userEvent.click(screen.getByTestId('hockia-ai-feedback-up'))
    await waitFor(() => expect(saveSpy).toHaveBeenCalledTimes(1))
    expect(saveSpy.mock.calls[0][0]).toMatchObject({ userId: 'u1', messageId: 'm1', rating: 'up', question: props.question, answer: props.answer, kind: 'results' })
    expect(screen.getByTestId('hockia-ai-feedback-up')).toHaveAttribute('aria-pressed', 'true')
    expect(await screen.findByTestId('hockia-ai-feedback-thanks')).toBeInTheDocument()
    expect(screen.queryByTestId('hockia-ai-feedback-detail')).toBeNull()
  })

  it('saves a thumbs down at once, then the reason and the note', async () => {
    render(<AnswerFeedback {...props} />)
    await userEvent.click(screen.getByTestId('hockia-ai-feedback-down'))
    await waitFor(() => expect(saveSpy).toHaveBeenCalledTimes(1))
    expect(saveSpy.mock.calls[0][0]).toMatchObject({ rating: 'down' })
    expect(saveSpy.mock.calls[0][0].reason).toBeUndefined()

    expect(screen.getByTestId('hockia-ai-feedback-send')).toBeDisabled()
    await userEvent.click(screen.getAllByTestId('hockia-ai-feedback-reason').find((b) => b.getAttribute('data-reason') === 'wrong')!)
    await userEvent.type(screen.getByTestId('hockia-ai-feedback-comment'), 'They play outfield')
    await userEvent.click(screen.getByTestId('hockia-ai-feedback-send'))

    await waitFor(() => expect(saveSpy).toHaveBeenCalledTimes(2))
    expect(saveSpy.mock.calls[1][0]).toMatchObject({ rating: 'down', reason: 'wrong', comment: 'They play outfield' })
    await waitFor(() => expect(screen.queryByTestId('hockia-ai-feedback-detail')).toBeNull())
    expect(screen.getByTestId('hockia-ai-feedback-thanks')).toBeInTheDocument()
  })

  it('saves "offensive" like any other reason, with the chips in the agreed order (fault 74)', async () => {
    render(<AnswerFeedback {...props} />)
    await userEvent.click(screen.getByTestId('hockia-ai-feedback-down'))
    await waitFor(() => expect(saveSpy).toHaveBeenCalledTimes(1))
    const chips = screen.getAllByTestId('hockia-ai-feedback-reason')
    expect(chips.map((c) => c.getAttribute('data-reason'))).toEqual(['wrong', 'not_asked', 'vague', 'offensive', 'other'])
    await userEvent.click(chips[3])
    await userEvent.click(screen.getByTestId('hockia-ai-feedback-send'))
    await waitFor(() => expect(saveSpy).toHaveBeenCalledTimes(2))
    expect(saveSpy.mock.calls[1][0]).toMatchObject({ rating: 'down', reason: 'offensive' })
  })

  it('tapping the selected thumb again removes the rating', async () => {
    render(<AnswerFeedback {...props} />)
    await userEvent.click(screen.getByTestId('hockia-ai-feedback-up'))
    await waitFor(() => expect(saveSpy).toHaveBeenCalledTimes(1))
    await userEvent.click(screen.getByTestId('hockia-ai-feedback-up'))
    await waitFor(() => expect(clearSpy).toHaveBeenCalledWith('u1', 'm1'))
    expect(screen.getByTestId('hockia-ai-feedback-up')).toHaveAttribute('aria-pressed', 'false')
  })

  it('says so and unselects the thumb when the rating could not be saved', async () => {
    saveSpy.mockResolvedValue(false)
    render(<AnswerFeedback {...props} />)
    await userEvent.click(screen.getByTestId('hockia-ai-feedback-up'))
    expect(await screen.findByTestId('hockia-ai-feedback-failed')).toBeInTheDocument()
    expect(screen.getByTestId('hockia-ai-feedback-up')).toHaveAttribute('aria-pressed', 'false')
  })

  it('keeps the selected thumb when the answer is shown again', async () => {
    const first = render(<AnswerFeedback {...props} />)
    await userEvent.click(screen.getByTestId('hockia-ai-feedback-up'))
    await waitFor(() => expect(saveSpy).toHaveBeenCalledTimes(1))
    first.unmount()
    render(<AnswerFeedback {...props} />)
    expect(screen.getByTestId('hockia-ai-feedback-up')).toHaveAttribute('aria-pressed', 'true')
  })
})

describe('aiFeedbackRow', () => {
  it('drops the reason and the note from a thumbs up and clips long text', () => {
    const row = aiFeedbackRow({ userId: 'u', messageId: 'm', rating: 'up', reason: 'wrong', comment: 'x', question: 'q'.repeat(1500), answer: 'a'.repeat(2500), kind: 'text', language: 'es' })
    expect(row.reason).toBeNull()
    expect(row.comment).toBeNull()
    expect(row.question).toHaveLength(1000)
    expect(row.answer).toHaveLength(2000)
    expect(row.language).toBe('es')
  })

  it('keeps the reason and a trimmed note on a thumbs down', () => {
    const row = aiFeedbackRow({ userId: 'u', messageId: 'm', rating: 'down', reason: 'vague', comment: '  too short  ' })
    expect(row).toMatchObject({ rating: 'down', reason: 'vague', comment: 'too short', question: null, answer: null })
  })

  it('offers "Offensive or harmful" fourth, before "Something else", in both languages (fault 74)', async () => {
    const { AI_FEEDBACK_REASONS } = await import('@/lib/hockiaAiFeedback')
    expect([...AI_FEEDBACK_REASONS]).toEqual(['wrong', 'not_asked', 'vague', 'offensive', 'other'])
    const en = (await import('@/locales/en/hockiaAi.json')).default as { answerFeedback: { reasons: Record<string, string> } }
    const es = (await import('@/locales/es/hockiaAi.json')).default as { answerFeedback: { reasons: Record<string, string> } }
    expect(en.answerFeedback.reasons.offensive).toBe('Offensive or harmful')
    expect(es.answerFeedback.reasons.offensive).toBe('Ofensiva o dañina')
    // Every reason the app can send has its words in both languages.
    for (const r of AI_FEEDBACK_REASONS) {
      expect(en.answerFeedback.reasons[r]).toBeTruthy()
      expect(es.answerFeedback.reasons[r]).toBeTruthy()
    }
  })
})
