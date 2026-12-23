import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The card shows one neutral state until its cover is final, then fades once.
const s = vi.hoisted(() => ({ photos: { data: undefined as string[] | undefined, isPending: true }, colors: new Map<string, string | null>() }))
vi.mock('@/hooks/useMemberPhotos', () => ({ useMemberPhotos: () => s.photos }))
vi.mock('@/hooks/useClubCrestColors', () => ({ useClubCrestColors: () => s.colors }))
vi.mock('@/hooks/useRolePrefetch', () => ({ useRolePrefetch: () => ({ ref: () => {}, handlers: {} }) }))

import { RoleCoverCard } from '@/components/home/v1/RoleCoverCard'

const ui = () => <RoleCoverCard size="rail" clubId="c" clubName="Club" crestUrl="https://x/crest.png" title="Midfielder" subtitle="Club" onOpen={() => {}} />
const card = () => screen.getByTestId('role-cover')
const photo = () => card().querySelector<HTMLImageElement>('img[src*="photo"]')
const load = (width: number) => {
  const img = photo()!
  Object.defineProperty(img, 'naturalWidth', { value: width, configurable: true })
  fireEvent.load(img)
}

describe('Opportunity card: one calm state, then one fade', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('IntersectionObserver', undefined)
    s.photos = { data: undefined, isPending: true }
    s.colors = new Map()
  })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

  it('stays neutral until the photo has loaded', () => {
    s.photos = { data: ['https://x/photo.jpg'], isPending: false }
    s.colors = new Map([['c', '#1177bb']])
    render(ui())
    expect(card()).toHaveClass('opacity-0')
    load(1200)
    expect(card()).toHaveClass('opacity-100', 'duration-200')
    expect(photo()).not.toBeNull()
  })

  it('never shows a photo that is too small, and goes straight to the club colours', () => {
    s.photos = { data: ['https://x/photo.jpg'], isPending: false }
    const { rerender } = render(ui())
    load(400)
    expect(photo()).toBeNull()
    expect(card()).toHaveClass('opacity-0') // the colour is still being read: no violet
    s.colors = new Map([['c', '#1177bb']])
    rerender(ui())
    expect(card()).toHaveClass('opacity-100')
  })

  it('settles on the club colours when the photo is slow, and does not swap later', () => {
    s.photos = { data: ['https://x/photo.jpg'], isPending: false }
    s.colors = new Map([['c', '#1177bb']])
    const { rerender } = render(ui())
    act(() => { vi.advanceTimersByTime(1500) })
    expect(card()).toHaveClass('opacity-100')
    rerender(ui())
    expect(photo()).toBeNull()
  })

  it('keeps the colour it settled on when the crest colour arrives after the wait', () => {
    s.photos = { data: ['https://x/photo.jpg'], isPending: false }
    const { rerender } = render(ui())
    act(() => { vi.advanceTimersByTime(1500) })
    const background = () => card().querySelector<HTMLElement>('button > span')!.style.backgroundImage
    const settled = background()
    expect(settled).not.toBe('')
    s.colors = new Map([['c', '#1177bb']])
    rerender(ui())
    expect(background()).toBe(settled)
  })

  it('shows colours it already knows at once, without a fade', () => {
    s.photos = { data: [], isPending: false }
    s.colors = new Map([['c', '#1177bb']])
    render(ui())
    expect(card()).toHaveClass('opacity-100')
    expect(card()).not.toHaveClass('duration-200')
  })
})
