import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import IosEdgeBack from '@/components/nav/IosEdgeBack'
import { backGuardHoldsSwipe, runBackGuard } from '@/lib/nativeBack'
import { loadProfileDraft, saveProfileDraft } from '@/lib/profileDrafts'

// Edit profile for a coach or an umpire on the phone: a full screen with the
// same fields, rules and save as the dialog (UX spec 2026-12-16).
const h = vi.hoisted(() => {
  const base = { id: 'u1', full_name: 'Sam Lee', email: 'sam@example.com', base_location: 'Rosario, Argentina', base_city: 'Rosario', base_country_id: 1, bio: 'Hi', coach_current_role: null, nationality_country_id: 1, nationality: 'Argentine', social_links: {} }
  return {
    coach: { ...base, role: 'coach', coaching_categories: ['adult_women'] } as Record<string, unknown>,
    umpire: { ...base, role: 'umpire', umpire_level: 'National', federation: 'FIH', officiating_specialization: 'both', languages: ['English'] } as Record<string, unknown>,
    profile: {} as Record<string, unknown>,
    setProfile: vi.fn(), update: vi.fn(), result: { error: null as unknown }, toast: vi.fn(),
  }
})
vi.mock('@/lib/supabase', () => ({ supabase: { from: () => ({ update: (v: unknown) => { h.update(v); return { eq: async () => h.result } } }), rpc: async () => ({ data: null, error: null }) } }))
vi.mock('@/lib/auth', () => {
  const state = () => ({ user: { id: 'u1' }, profile: h.profile, setProfile: h.setProfile })
  return { useAuthStore: Object.assign((sel?: (s: unknown) => unknown) => (sel ? sel(state()) : state()), { getState: state }) }
})
vi.mock('@/lib/toast', () => ({ useToastStore: () => ({ addToast: h.toast }) }))
vi.mock('@/lib/profile', () => ({ invalidateProfile: vi.fn(async () => undefined) }))
vi.mock('@/lib/trackDbEvent', () => ({ trackDbEvent: vi.fn() }))
vi.mock('@/hooks/useCountries', () => ({ useCountries: () => ({ countries: [], loading: false, getCountryById: () => null }) }))
vi.mock('@/components/media/ImageCropProvider', () => ({ useImageCrop: () => vi.fn() }))
vi.mock('@/components/WorldClubSearch', () => ({ default: () => <p>club search</p> }))
vi.mock('@/components', async () => ({
  Button: () => null, Input: () => null, StorageImage: () => null, PlayingCategorySelector: () => null, DateOfBirthPicker: () => null,
  CountrySelect: ({ label }: { label: string }) => <p>{label}</p>,
  LocationAutocomplete: ({ value, onChange, error }: { value: string; onChange: (v: string) => void; error?: string }) => <><input aria-label="base" value={value} onChange={(e) => onChange(e.target.value)} />{error && <p role="alert">{error}</p>}</>,
  MultiCategorySelector: (await vi.importActual<typeof import('@/components/CategorySelector')>('@/components/CategorySelector')).MultiCategorySelector,
}))
import EditProfileModal from '@/components/EditProfileModal'

const open = (role: 'coach' | 'umpire') => {
  h.profile = h[role]
  const onClose = vi.fn()
  render(<MemoryRouter><EditProfileModal isOpen presentation="screen" role={role} onClose={onClose} /></MemoryRouter>)
  return onClose
}
const name = () => screen.getByLabelText('Full name') as HTMLInputElement
const save = () => fireEvent.click(screen.getByTestId('role-form-save'))
const back = () => fireEvent.click(screen.getByRole('button', { name: 'Back' }))
const draft = (role: string) => loadProfileDraft<{ full_name: string }>('u1', role)

beforeEach(() => {
  localStorage.clear()
  vi.clearAllMocks()
  h.result.error = null
  window.scrollBy = vi.fn() as never
})

describe('the screen', () => {
  it('is a page, not a dialog: one title without the role, one Save, no Cancel, no browser checkbox', () => {
    open('coach')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Edit profile')
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull()
    expect(document.querySelector('input[type=checkbox]')).toBeNull()
    expect(screen.getAllByRole('switch')).toHaveLength(4)
    expect(screen.getAllByRole('heading', { level: 2 }).map((e) => e.textContent)).toEqual(['Photo and name', 'Coaching', 'Availability', 'Location and nationality', 'About', 'Contact', 'Social links'])
  })

  it('an umpire gets the umpiring group and no coaching or availability', () => {
    open('umpire')
    expect(screen.getAllByRole('heading', { level: 2 }).map((e) => e.textContent)).toEqual(['Photo and name', 'Umpiring', 'Location and nationality', 'About', 'Contact', 'Social links'])
  })
})

describe('Back', () => {
  it('leaves at once when nothing changed, and leaves no draft behind', async () => {
    const onClose = open('coach')
    await act(() => new Promise((r) => setTimeout(r, 450)))
    expect(draft('coach')).toBeNull()
    expect(backGuardHoldsSwipe()).toBe(false)
    back()
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('with changes asks first; Keep editing keeps them, Discard leaves and clears the draft', async () => {
    const onClose = open('coach')
    fireEvent.change(name(), { target: { value: 'Sam B' } })
    await waitFor(() => expect(draft('coach')?.full_name).toBe('Sam B'))
    back()
    expect(onClose).not.toHaveBeenCalled()
    const sheet = await screen.findByTestId('discard-changes')
    fireEvent.click(within(sheet).getByRole('button', { name: 'Keep editing' }))
    expect(name().value).toBe('Sam B')
    expect(onClose).not.toHaveBeenCalled()
    back()
    fireEvent.click(await screen.findByTestId('discard-changes-yes'))
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    await act(() => new Promise((r) => setTimeout(r, 450)))
    expect(draft('coach')).toBeNull()
  })

  it('Android Back asks the same question, and a restored draft counts as changes', async () => {
    saveProfileDraft('u1', 'umpire', { full_name: 'Sam C' })
    const onClose = open('umpire')
    expect(name().value).toBe('Sam C')
    act(() => { expect(runBackGuard()).toBe(true) })
    expect(onClose).not.toHaveBeenCalled()
    expect(await screen.findByTestId('discard-changes')).toBeTruthy()
  })

  it('the edge swipe does not move a screen with changes: it opens the question', async () => {
    const root = document.createElement('div'); root.id = 'root'; document.body.appendChild(root)
    h.profile = h.coach
    const onClose = vi.fn()
    render(<MemoryRouter initialEntries={['/dashboard/profile/x']}><IosEdgeBack force /><EditProfileModal isOpen presentation="screen" role="coach" onClose={onClose} /></MemoryRouter>, { container: root })
    fireEvent.change(name(), { target: { value: 'Sam B' } })
    const touch = (x: number) => [{ clientX: x, clientY: 300, identifier: 1, target: root }]
    fireEvent.touchStart(root, { touches: touch(4) })
    fireEvent.touchMove(root, { touches: touch(40) })
    fireEvent.touchMove(root, { touches: touch(900) })
    expect(root.style.transform).toBe('')
    fireEvent.touchEnd(root, { touches: [] })
    expect(await screen.findByTestId('discard-changes')).toBeTruthy()
    expect(onClose).not.toHaveBeenCalled()
    root.remove()
  })
})

describe('the keyboard', () => {
  it('a field under the Save bar scrolls up until it clears it', async () => {
    open('umpire')
    const field = screen.getByLabelText('Languages')
    field.getBoundingClientRect = () => ({ top: 409, bottom: 459 }) as DOMRect
    document.querySelector('[data-keyboard-bar]')!.getBoundingClientRect = () => ({ top: 399, bottom: 476 }) as DOMRect
    fireEvent.focus(field); field.focus()
    await act(() => new Promise((r) => setTimeout(r, 400)))
    expect(window.scrollBy).toHaveBeenLastCalledWith(expect.objectContaining({ top: 72 }))
  })
})

describe('Save', () => {
  it('a missing field keeps the screen open with the message at that field, until it is right', () => {
    const onClose = open('umpire')
    const level = screen.getByLabelText('Umpire level')
    fireEvent.change(level, { target: { value: '' } })
    save()
    expect(onClose).not.toHaveBeenCalled()
    expect(h.update).not.toHaveBeenCalled()
    const alert = screen.getByRole('alert')
    expect(level.getAttribute('aria-invalid')).toBe('true')
    expect(level.getAttribute('aria-describedby')).toBe(alert.id)
    expect(window.scrollBy).toHaveBeenCalled()
    fireEvent.change(level, { target: { value: 'FIH' } })
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('saves the same fields as the dialog, adds a typed language, closes once and clears the draft', async () => {
    const onClose = open('umpire')
    fireEvent.change(screen.getByLabelText('Languages'), { target: { value: 'Dutch' } })
    save(); save()
    await waitFor(() => expect(h.update).toHaveBeenCalledTimes(1))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(h.update.mock.calls[0][0]).toMatchObject({ languages: ['English', 'Dutch'], umpire_level: 'National', category_confirmation_needed: false })
    await act(() => new Promise((r) => setTimeout(r, 450)))
    expect(draft('umpire')).toBeNull()
  })

  it('a save that fails closes, says so, and keeps what was typed for the next opening', async () => {
    h.result.error = { message: 'down' }
    const onClose = open('coach')
    fireEvent.change(name(), { target: { value: 'Sam B' } })
    save()
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith('Your changes weren’t saved. Open Edit profile to check them and try again.', 'error'))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(draft('coach')?.full_name).toBe('Sam B')
  })
})

// Other specializations (design 2026-12-30): up to two more, next to the main one.
describe('a coach\'s other specializations', () => {
  const openCoach = (over: Record<string, unknown>) => {
    h.coach = { ...h.coach, ...over }
    return open('coach')
  }
  const main = () => screen.getByLabelText('Main specialization') as HTMLSelectElement
  const chip = (text: string) => within(screen.getByTestId('other-specializations')).getByText(text) as HTMLButtonElement
  const picked = () => within(screen.getByTestId('other-specializations')).getAllByRole('button').filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent)

  it('shows under the main one, starts from the profile and saves the list tidy', async () => {
    openCoach({ coach_specialization: 'head_coach', coach_specialization_custom: null, coach_other_specializations: ['youth_coach'] })
    expect(picked()).toEqual(['Youth'])
    fireEvent.click(chip('Goalkeepers'))
    save()
    await waitFor(() => expect(h.update).toHaveBeenCalledTimes(1))
    expect(h.update.mock.calls[0][0]).toMatchObject({ coach_specialization: 'head_coach', coach_other_specializations: ['goalkeeper_coach', 'youth_coach'] })
  })

  it('the main one changed to one of the list leaves the list; cleared, the block goes and the list is saved empty', async () => {
    openCoach({ coach_specialization: 'head_coach', coach_specialization_custom: null, coach_other_specializations: ['goalkeeper_coach', 'youth_coach'] })
    fireEvent.change(main(), { target: { value: 'youth_coach' } })
    expect(picked()).toEqual(['Goalkeepers'])
    expect(within(screen.getByTestId('other-specializations')).queryByText('Youth')).toBeNull()
    // Head coach is offered again, and can be picked: there is room.
    expect(chip('Head coach').disabled).toBe(false)
    fireEvent.change(main(), { target: { value: '' } })
    expect(screen.queryByTestId('other-specializations')).toBeNull()
    save()
    await waitFor(() => expect(h.update).toHaveBeenCalledTimes(1))
    expect(h.update.mock.calls[0][0]).toMatchObject({ coach_specialization: null, coach_other_specializations: [] })
  })

  it('"Other" as the main one keeps the block, after the role title', () => {
    openCoach({ coach_specialization: 'other', coach_specialization_custom: 'Video coach', coach_other_specializations: ['head_coach'] })
    expect(picked()).toEqual(['Head coach'])
    const title = screen.getByLabelText('Your role title')
    expect(title.compareDocumentPosition(screen.getByTestId('other-specializations')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('a change counts as unsaved: the draft keeps it, and leaving asks', async () => {
    openCoach({ coach_specialization: 'head_coach', coach_specialization_custom: null, coach_other_specializations: [] })
    fireEvent.click(chip('Youth'))
    await waitFor(() => expect(loadProfileDraft<{ coach_other_specializations: string[] }>('u1', 'coach')?.coach_other_specializations).toEqual(['youth_coach']))
    back()
    expect(await screen.findByTestId('discard-changes-yes')).toBeTruthy()
  })

  it('where the database has no such column yet, the block is not shown and the save does not name it', async () => {
    const { coach_other_specializations: _gone, ...without } = { ...h.coach, coach_specialization: 'head_coach', coach_specialization_custom: null, coach_other_specializations: [] }
    void _gone
    h.coach = without
    open('coach')
    expect(screen.queryByTestId('other-specializations')).toBeNull()
    fireEvent.change(name(), { target: { value: 'Sam Lee Jr' } })
    save()
    await waitFor(() => expect(h.update).toHaveBeenCalledTimes(1))
    expect('coach_other_specializations' in (h.update.mock.calls[0][0] as object)).toBe(false)
  })
})
