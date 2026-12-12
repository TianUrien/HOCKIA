import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const h = vi.hoisted(() => ({ read: vi.fn(), save: vi.fn(), startStep: vi.fn(), role: 'player' as 'player' | 'coach', bio: null as string | null }))
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/trackDbEvent', () => ({ trackDbEvent: vi.fn() }))
vi.mock('@/lib/aiChats', () => ({ recordAiAction: vi.fn(), profileSavedSummary: () => '' }))
vi.mock('@/components/hockiaAi/mascot', () => ({ MascotAvatar: () => null }))
vi.mock('@/lib/auth', () => ({ useAuthStore: (pick: (s: unknown) => unknown) => pick({ profile: { id: 'p1', role: h.role, full_name: 'Sam Lee', bio: h.bio } }) }))
vi.mock('@/components/hockiaAi/hockiaAiSheetStore', () => ({ useHockiaAiSheet: (pick: (s: unknown) => unknown) => pick({ entry: 'test', startStep: h.startStep }) }))
vi.mock('@/lib/profileBuilder', async (orig) => ({
  ...(await orig<typeof import('@/lib/profileBuilder')>()),
  readForProfile: (...a: unknown[]) => h.read(...a),
  saveProfileDraft: (...a: unknown[]) => h.save(...a),
  stillMissing: () => Promise.resolve([]),
}))

import { ProfileBuilder } from '@/components/hockiaAi/ProfileBuilder'

/**
 * Create with Hockia AI, slice 8 (exports 11, 12, 14, 18, 34, 99): the
 * member gives files or words, Hockia AI reads them, and a full-screen
 * "Check what I found" lists removable items. Nothing is saved before
 * "Save all to my profile"; Cancel goes back with the files still there.
 */
const DRAFT = {
  career: [{ key: 'c1', club_name: 'HC Bologna', city: 'Italy', years: '2023 to 2026', league: 'Serie A1', world_club_id: null, matched: true }],
  passports: [{ country_id: 1, name: 'Italy', code: 'IT', flag: null }, { country_id: 2, name: 'Argentina', code: 'AR', flag: null }],
  position: 'midfielder', secondary_position: null, date_of_birth: null, dob_note: null,
  videos: [], socials: [], photos: [{ index: 0, ok: false }],
}
const draw = () => render(<MemoryRouter><ProfileBuilder onClose={() => {}} /></MemoryRouter>)

beforeEach(() => { h.read.mockReset(); h.save.mockReset(); h.startStep.mockReset(); h.role = 'player'; h.bio = null })

describe('give files, then check what I found', () => {
  it('reads the words, opens the check screen, and Cancel goes back with the words kept', async () => {
    h.read.mockResolvedValue({ ok: true, draft: DRAFT, steps: [] })
    draw()
    expect(screen.getByTestId('builder-caption').textContent).toContain('Never photos of ID documents')
    fireEvent.change(screen.getByTestId('builder-composer'), { target: { value: 'I also have an Argentine passport' } })
    await act(async () => { fireEvent.click(screen.getByTestId('builder-send')) })
    expect(screen.getByText('Check what I found')).toBeTruthy()
    expect(screen.getByTestId('builder-source').textContent).toBe('Read by Hockia AI from what you wrote')
    // Each passport has its own row and X, so one wrong passport can go and the other stays.
    expect(screen.getByText('Italy')).toBeTruthy()
    expect(screen.getByText('Argentina')).toBeTruthy()
    expect(screen.getAllByText('EU passport')).toHaveLength(1)
    fireEvent.click(screen.getByLabelText('Remove Argentina'))
    expect(screen.queryByText('Argentina')).toBeNull()
    expect(screen.getByText('Italy')).toBeTruthy()
    expect(screen.getByTestId('builder-id-photo').textContent).toBe('I left out 1 photo because it looks like an ID document. I never keep those.')
    expect(h.save).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('builder-cancel'))
    expect(screen.queryByTestId('builder-review')).toBeNull()
    expect((screen.getByTestId('builder-composer') as HTMLTextAreaElement).value).toBe('I also have an Argentine passport')
  })

  it('a coach sees no position item', async () => {
    h.role = 'coach'
    h.read.mockResolvedValue({ ok: true, draft: DRAFT, steps: [] })
    draw()
    fireEvent.change(screen.getByTestId('builder-composer'), { target: { value: 'Head coach at HC Bologna' } })
    await act(async () => { fireEvent.click(screen.getByTestId('builder-send')) })
    expect(screen.getByText('Check what I found')).toBeTruthy()
    expect(screen.queryByText('Position')).toBeNull()
  })

  it('after saving with an empty bio, "Write my bio" starts the bio step', async () => {
    h.read.mockResolvedValue({ ok: true, draft: DRAFT, steps: [] })
    h.save.mockResolvedValue({ saved: 3, failed: [] })
    draw()
    fireEvent.change(screen.getByTestId('builder-composer'), { target: { value: 'HC Bologna since 2023' } })
    await act(async () => { fireEvent.click(screen.getByTestId('builder-send')) })
    await act(async () => { fireEvent.click(screen.getByTestId('builder-save-all')) })
    expect(screen.queryByTestId('builder-review')).toBeNull()
    expect(screen.getByTestId('builder-saved')).toBeTruthy()
    fireEvent.click(screen.getByTestId('builder-write-bio'))
    expect(h.startStep).toHaveBeenCalledWith('bio')
  })

  it('the daily limit keeps the words and offers no Try again', async () => {
    h.read.mockResolvedValue({ ok: false, reason: 'limit' })
    draw()
    fireEvent.change(screen.getByTestId('builder-composer'), { target: { value: 'HC Bologna since 2023' } })
    await act(async () => { fireEvent.click(screen.getByTestId('builder-send')) })
    expect(screen.getByTestId('builder-error')).toBeTruthy()
    expect((screen.getByTestId('builder-send') as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByTestId('builder-composer') as HTMLTextAreaElement).value).toBe('HC Bologna since 2023')
  })

  it('a passport past the free slots is named back, never dropped silently (UX 2026-12-12)', async () => {
    h.read.mockResolvedValue({ ok: true, draft: { ...DRAFT, passports: [DRAFT.passports[1]], passports_left_out: ['Italy'], passports_owned: ['Australia'] }, steps: [] })
    draw()
    fireEvent.change(screen.getByTestId('builder-composer'), { target: { value: 'Argentina and Italy' } })
    await act(async () => { fireEvent.click(screen.getByTestId('builder-send')) })
    expect(screen.getByTestId('builder-passports-left-out').textContent).toBe('I left out Italy. Your profile already has Australia, and it holds two passports. You can change them in Edit profile.')
  })

  it('with no free slot the card shows only the note, with no X', async () => {
    h.read.mockResolvedValue({ ok: true, draft: { ...DRAFT, career: [], position: null, photos: [], passports: [], passports_left_out: ['Argentina', 'Italy'], passports_owned: ['Australia', 'Spain'] }, steps: [] })
    draw()
    fireEvent.change(screen.getByTestId('builder-composer'), { target: { value: 'Argentina and Italy' } })
    await act(async () => { fireEvent.click(screen.getByTestId('builder-send')) })
    expect(screen.getByTestId('builder-passports-left-out').textContent).toBe('I left out Argentina and Italy. Your profile already has Australia and Spain, and it holds two passports. You can change them in Edit profile.')
    expect(screen.queryByLabelText(/^Remove /)).toBeNull()
    expect(screen.queryByTestId('builder-nothing')).toBeNull()
  })
})
