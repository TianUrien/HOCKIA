/**
 * Club role check on the phone (2026-12-19): age on the recruiting rows, one
 * shortlist icon, the feedback sheet on the shared sheet, and the area behind
 * the tab bar in the page's own colour.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PageSurface } from '@/components/nav/PageSurface'
import { SuggestionCard } from '@/components/club/SuggestionCard'
import FeedbackModal from '@/components/FeedbackModal'
import { clearFeedbackDraft } from '@/lib/feedbackDraft'
import { ageLabel } from '@/lib/findPlayers'
import { useNavChrome } from '@/lib/navChrome'
import type { RoleSuggestion } from '@/lib/roleSuggestions'

const feedback = vi.hoisted(() => ({ status: { kind: 'idle' } as { kind: string; message?: string }, submitFeedback: vi.fn(), reset: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/hooks/useFeedback', () => ({ useFeedback: () => feedback }))
vi.mock('@/components/HockiaHelpLine', () => ({ HockiaHelpLine: () => null }))

const source = (path: string) => readFileSync(resolve(__dirname, '..', path), 'utf8')

describe('age on the recruiting rows', () => {
  it('reads "Age 31", and nothing when it is not known', () => {
    expect(ageLabel(31)).toMatch(/^Age\s31$/)
    expect(ageLabel(null)).toBeNull()
    expect(ageLabel(undefined)).toBeNull()
  })

  const card = (age: number | null) => render(
    <SuggestionCard
      suggestion={{ player_id: 'p1', full_name: 'Test Player', avatar_url: null, role: 'player', position: 'midfielder', secondary_position: null, fit_state: 'green' } as unknown as RoleSuggestion}
      rank={1} nationalities={[]} age={age} reasons={[]} shortlisted={false} onToggleShortlist={() => undefined}
      invitePill={null} inviteLimitReason={null} onInvite={() => undefined} onOpen={() => undefined}
    />,
  )
  it('shows on a Hockia suggests card', () => {
    card(31)
    expect(screen.getByTestId('nationality-flags-line')).toHaveTextContent(/Age\s31/)
  })
  it('leaves the line out when there is nothing to show', () => {
    card(null)
    expect(screen.queryByTestId('nationality-flags-line')).toBeNull()
  })

  it.each(['ApplicantsScreen', 'ApplicantsDesktop', 'SuggestRefineScreen', 'ScoutPlayerRow', 'SuggestionCard'])('%s passes the age to the flags line', (name) => {
    expect(source(`components/club/${name}.tsx`)).toMatch(/<NationalityFlagsLine [^>]*tail=\{ageLabel\(/)
  })
})

it('Find players shortlists with the star, not a plus or a check', () => {
  const s = source('components/club/FindPlayersScreen.tsx')
  expect(s).not.toMatch(/<(Plus|Check)\b/)
  expect(s).toMatch(/<Star [^>]*fill=\{saved \? 'currentColor' : 'none'\}/)
})

describe('Send feedback', () => {
  beforeEach(() => { feedback.status = { kind: 'idle' }; feedback.submitFeedback.mockClear(); clearFeedbackDraft() })
  const LONG = 'The list of applicants does not open when I tap it twice.'

  it('sends the category, the text and the urgent flag, only once it is complete', () => {
    render(<FeedbackModal open onClose={() => undefined} />)
    const send = screen.getByRole('button', { name: 'Send feedback' })
    expect(send).toBeDisabled()
    fireEvent.click(screen.getByTestId('feedback-category-bug'))
    expect(screen.getByTestId('feedback-category-bug')).toHaveAttribute('aria-pressed', 'true')
    fireEvent.change(screen.getByTestId('feedback-body'), { target: { value: 'Too short' } })
    expect(send).toBeDisabled()
    fireEvent.change(screen.getByTestId('feedback-body'), { target: { value: LONG } })
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(send)
    expect(feedback.submitFeedback).toHaveBeenCalledWith({ category: 'bug', body: LONG, isUrgent: true })
  })

  it('has one way out, the X, and it waits while sending', () => {
    const onClose = vi.fn()
    const { rerender } = render(<FeedbackModal open onClose={onClose} />)
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Close feedback' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    feedback.status = { kind: 'submitting' }
    rerender(<FeedbackModal open onClose={onClose} />)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('thanks the member, or says what went wrong', () => {
    feedback.status = { kind: 'success' }
    const { unmount } = render(<FeedbackModal open onClose={() => undefined} />)
    expect(screen.getByText('Thanks, we got it.')).toBeInTheDocument()
    unmount()
    feedback.status = { kind: 'error', message: 'Try again' }
    render(<FeedbackModal open onClose={() => undefined} />)
    expect(screen.getByRole('alert')).toHaveTextContent('Try again')
  })
})

describe('the area behind the tab bar', () => {
  it('follows the newest grey page and goes back to white', () => {
    const tones = () => useNavChrome.getState().pageSurfaces
    const a = render(<PageSurface tone="subtle" />)
    const b = render(<PageSurface tone="muted" />)
    expect(tones()).toEqual(['subtle', 'muted'])
    b.unmount()
    expect(tones()).toEqual(['subtle'])
    a.unmount()
    expect(tones()).toEqual([])
  })

  it('every grey page with the tab bar says so', () => {
    for (const p of ['components/settings/SettingsMobile.tsx', 'components/world/WorldUi.tsx', ...['SettingsPage', 'BrandResultsPage', 'BrandAmbassadorsPage', 'CampaignReportPage', 'MyApplicationsPage', 'BrandPartnershipsPage', 'NeedPage'].map((n) => `pages/${n}.tsx`)]) {
      expect(source(p), p).toMatch(/(min-h-screen|flex-1) bg-surface-(subtle|muted|grouped)[^>]*>\s*<PageSurface tone="(subtle|muted)" \/>/)
    }
  })
})
