import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { AboutSheet } from '@/components/profile/mobile/AboutSheet'
import { aboutDrafts } from '@/lib/aboutDraft'

const update = vi.fn()
const eq = vi.fn()
vi.mock('@/lib/supabase', () => ({
  supabase: { from: () => ({ update: (patch: unknown) => { update(patch); return { eq: (...a: unknown[]) => eq(...a) } } }) },
}))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))
vi.mock('@/lib/profile', () => ({ invalidateProfile: vi.fn() }))
const haptic = vi.fn()
vi.mock('@/lib/haptics', () => ({ hapticSuccess: () => haptic() }))
const refreshProfile = vi.fn(async () => {})
let bio: string | null = 'Old bio'
let storeProfile: { id: string; bio: string | null } = { id: 'u1', bio }
const setProfile = vi.fn((p: { id: string; bio: string | null }) => { storeProfile = p })
vi.mock('@/lib/auth', () => {
  const useAuthStore = () => ({ user: { id: 'u1' }, profile: { id: 'u1', bio }, refreshProfile, setProfile })
  useAuthStore.getState = () => ({ profile: storeProfile })
  return { useAuthStore }
})
const addToast = vi.fn()
vi.mock('@/lib/toast', () => ({ useToastStore: (sel: (s: { addToast: typeof addToast }) => unknown) => sel({ addToast }) }))

beforeEach(() => {
  aboutDrafts.reset()
  update.mockClear(); eq.mockReset(); haptic.mockClear()
  eq.mockResolvedValue({ error: null })
  bio = 'Old bio'
  storeProfile = { id: 'u1', bio }
  setProfile.mockClear(); addToast.mockClear()
})

const box = () => screen.getByTestId('about-sheet-text') as HTMLTextAreaElement
const save = () => screen.getByTestId('about-sheet-save') as HTMLButtonElement

describe('AboutSheet (About in place, design spec 2026-12-13)', () => {
  it('opens with the saved bio and keeps Save off until the text changes', () => {
    render(<AboutSheet open onClose={() => {}} />)
    expect(box().value).toBe('Old bio')
    expect(save().disabled).toBe(true)
    fireEvent.change(box(), { target: { value: 'New bio' } })
    expect(save().disabled).toBe(false)
  })

  it('keeps typed text as a draft when closed without saving, and restores it on reopen', () => {
    const onClose = vi.fn()
    const { rerender } = render(<AboutSheet open onClose={onClose} />)
    fireEvent.change(box(), { target: { value: 'Half written' } })
    fireEvent.keyDown(document, { key: 'Escape' })
    rerender(<AboutSheet open={false} onClose={onClose} />)
    expect(aboutDrafts.get('u1')).toBe('Half written')
    rerender(<AboutSheet open onClose={onClose} />)
    expect(box().value).toBe('Half written')
  })

  it('saves the trimmed bio, closes, fires the success haptic and drops the draft', async () => {
    const onClose = vi.fn()
    aboutDrafts.set('u1', 'stale')
    render(<AboutSheet open onClose={onClose} />)
    fireEvent.change(box(), { target: { value: '  Forward, Buenos Aires  ' } })
    fireEvent.click(save())
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(update).toHaveBeenCalledWith({ bio: 'Forward, Buenos Aires' })
    expect(eq).toHaveBeenCalledWith('id', 'u1')
    expect(haptic).toHaveBeenCalled()
    expect(aboutDrafts.get('u1')).toBeUndefined()
  })

  it('puts the new bio on the profile before the sheet closes', () => {
    let pending: (v: { error: null }) => void = () => {}
    eq.mockReturnValue(new Promise((r) => { pending = r }))
    const onClose = vi.fn()
    render(<AboutSheet open onClose={onClose} />)
    fireEvent.change(box(), { target: { value: 'New bio' } })
    fireEvent.click(save())
    // Synchronously, before the write answers.
    expect(setProfile).toHaveBeenCalledWith({ id: 'u1', bio: 'New bio' })
    expect(setProfile.mock.invocationCallOrder[0]).toBeLessThan(onClose.mock.invocationCallOrder[0])
    pending({ error: null })
  })

  it('rolls back, keeps the text as a draft and shows a toast when the save fails', async () => {
    eq.mockResolvedValue({ error: { message: 'nope' } })
    const onClose = vi.fn()
    render(<AboutSheet open onClose={onClose} />)
    fireEvent.change(box(), { target: { value: 'New bio' } })
    fireEvent.click(save())
    expect(onClose).toHaveBeenCalled()
    await waitFor(() => expect(addToast).toHaveBeenCalledWith(expect.any(String), 'error'))
    expect(storeProfile.bio).toBe('Old bio')
    expect(aboutDrafts.get('u1')).toBe('New bio')
    expect(haptic).not.toHaveBeenCalled()
  })
})
