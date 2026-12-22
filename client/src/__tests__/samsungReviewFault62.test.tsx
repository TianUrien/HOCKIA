/**
 * Fault 62, the Samsung review of the store build (2026-12-22):
 *   1. city suggestions inside a bottom sheet are part of the flow, so the
 *      sheet cannot cut them off, and the Google attribution stays under them
 *   2. the tab bar leaves while a keyboard is up, also where the keyboard
 *      shrinks the whole window (the Android app)
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/hooks/useGooglePlaces', () => ({
  useGooglePlaces: () => ({
    isLoaded: true,
    loadError: null,
    getAutocompletePredictions: async () => ['Madrid', 'Madrid Centro', 'Madridejos', 'Madrigal', 'Madrona'].map((mainText, i) => ({ placeId: `p${i}`, description: `${mainText}, Spain`, mainText, secondaryText: 'Spain' })),
    getPlaceDetails: async () => null,
  }),
}))
vi.mock('@/hooks/useCountries', () => ({ useCountries: () => ({ countries: [], getCountryByCode: () => null }) }))

import { LocationAutocomplete } from '@/components'
import { InSheetContext } from '@/components/ui/sheetContext'
import { isEditing, keyboardIsOpen } from '@/lib/keyboardOpen'

const field = (placement?: 'overlay' | 'inline') => (
  <LocationAutocomplete label="Base" value="" isSelected={false} onChange={vi.fn()} onLocationSelect={vi.fn()} onLocationClear={vi.fn()} suggestionsPlacement={placement} />
)
const search = async () => {
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Madr' } })
  await act(async () => { await vi.advanceTimersByTimeAsync(350) })
  return screen.getByRole('listbox').parentElement as HTMLElement
}

describe('city suggestions (fault 62, 1)', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('inside a sheet: in the flow, all five reachable by scroll, attribution outside the scrolling list', async () => {
    render(<InSheetContext.Provider value>{field()}</InSheetContext.Provider>)
    const box = await search()
    expect(box.getAttribute('data-placement')).toBe('inline')
    expect(box.className).not.toContain('absolute')
    const list = screen.getByRole('listbox')
    expect(screen.getAllByRole('option')).toHaveLength(5)
    expect(list.className).toContain('overflow-y-auto')
    const google = screen.getByAltText(/google/i)
    expect(box.contains(google)).toBe(true)
    expect(list.contains(google)).toBe(false)
  })

  it('on a page: floats over the content as before', async () => {
    render(field())
    const box = await search()
    expect(box.getAttribute('data-placement')).toBe('overlay')
    expect(box.className).toContain('absolute')
  })

  it('a screen can still choose for itself', async () => {
    render(<InSheetContext.Provider value>{field('overlay')}</InSheetContext.Provider>)
    expect((await search()).getAttribute('data-placement')).toBe('overlay')
  })
})

describe('is a keyboard up (fault 62, 2)', () => {
  it('the visual viewport shrinks inside the window (iPhone Safari, Chrome)', () => {
    expect(keyboardIsOpen({ windowHeight: 852, visualHeight: 520, fullHeight: 852, editing: true })).toBe(true)
  })
  it('the whole window shrinks while a field is edited (the Android app)', () => {
    expect(keyboardIsOpen({ windowHeight: 520, visualHeight: 520, fullHeight: 832, editing: true })).toBe(true)
  })
  it('a shorter window with no field in use is not a keyboard', () => {
    expect(keyboardIsOpen({ windowHeight: 520, visualHeight: 520, fullHeight: 832, editing: false })).toBe(false)
  })
  it('a browser bar coming and going is not a keyboard', () => {
    expect(keyboardIsOpen({ windowHeight: 776, visualHeight: 776, fullHeight: 832, editing: true })).toBe(false)
  })
  it('no keyboard: the full window', () => {
    expect(keyboardIsOpen({ windowHeight: 832, visualHeight: 832, fullHeight: 832, editing: true })).toBe(false)
    expect(keyboardIsOpen({ windowHeight: 832, visualHeight: null, fullHeight: 832, editing: true })).toBe(false)
  })
  it('what counts as editing', () => {
    const el = (html: string) => { const d = document.createElement('div'); d.innerHTML = html; return d.firstElementChild }
    expect(isEditing(el('<input type="search">'))).toBe(true)
    expect(isEditing(el('<textarea></textarea>'))).toBe(true)
    expect(isEditing(el('<input type="checkbox">'))).toBe(false)
    expect(isEditing(el('<input readonly>'))).toBe(false)
    expect(isEditing(el('<button>x</button>'))).toBe(false)
    expect(isEditing(null)).toBe(false)
  })
})
