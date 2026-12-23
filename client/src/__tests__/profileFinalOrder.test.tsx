/**
 * A profile opens once (cold club profile, 2026-12-17): its sections appear
 * together in their final order, and its cover keeps the club's colour until a
 * photo is decoded, never black and never a photo that is taken away.
 */
import { act, render, renderHook, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ClubHero } from '@/components/profile/v2/ClubHero'
import { ProfileHero } from '@/components/profile/v2/ProfileHero'
import { SECTIONS_WAIT_MS, useSectionsReady } from '@/hooks/useSectionsReady'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))

describe('useSectionsReady', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('waits for the reads, then stays ready through a refresh', () => {
    const { result, rerender } = renderHook(({ pending }) => useSectionsReady('a', pending), { initialProps: { pending: true } })
    expect(result.current).toBe(false)
    rerender({ pending: false })
    expect(result.current).toBe(true)
    rerender({ pending: true })
    expect(result.current).toBe(true)
  })

  it('shows what there is after the limit', () => {
    const { result } = renderHook(() => useSectionsReady('a', true))
    act(() => { vi.advanceTimersByTime(SECTIONS_WAIT_MS - 1) })
    expect(result.current).toBe(false)
    act(() => { vi.advanceTimersByTime(1) })
    expect(result.current).toBe(true)
  })

  it('waits again for another profile', () => {
    const { result, rerender } = renderHook(({ id, pending }) => useSectionsReady(id, pending), { initialProps: { id: 'a', pending: false } })
    rerender({ id: 'b', pending: true })
    expect(result.current).toBe(false)
  })
})

describe('profile covers', () => {
  let images: Array<{ src: string; naturalWidth: number; onload?: () => void; onerror?: () => void }> = []
  beforeEach(() => {
    images = []
    vi.stubGlobal('Image', class { src = ''; naturalWidth = 1200; onload?: () => void; onerror?: () => void; constructor() { images.push(this) } })
  })
  afterEach(() => { vi.unstubAllGlobals() })
  const club = (photos: string[]) => (
    <MemoryRouter><ClubHero photos={photos} crestUrl="https://x.test/c.png" crestColor="#1d4ed8" name="Club" leagueLines={[]} placeLine={null} recruiting={false} owner={false} onShare={() => {}} /></MemoryRouter>
  )
  const finish = (i: number, width: number) => act(() => { images[i].naturalWidth = width; images[i].onload?.() })

  it('keeps the club colour until the photo is in, then fades it in', () => {
    render(club(['https://x.test/wait.jpg']))
    const hero = screen.getByTestId('club-hero')
    expect(hero.style.backgroundImage).toContain('gradient')
    expect(hero.className).not.toContain('bg-ink-1')
    expect(screen.queryByTestId('cover-photo')).toBeNull()
    finish(0, 1200)
    expect(screen.getByTestId('cover-photo').className).toContain('hockia-cover-in')
  })

  it('never puts up a low-resolution or broken photo', () => {
    render(club(['https://x.test/small.jpg', 'https://x.test/broken.jpg', 'https://x.test/good.jpg']))
    expect(images).toHaveLength(1)
    finish(0, 320)
    expect(screen.queryByTestId('cover-photo')).toBeNull()
    act(() => { images[1].onerror?.() })
    expect(screen.queryByTestId('cover-photo')).toBeNull()
    finish(2, 1200)
    expect(screen.getByTestId('cover-photo').getAttribute('src')).toContain('good.jpg')
  })

  it('a person without photos shows no figure while the gallery is still being read', () => {
    const hero = (pending: boolean) => <MemoryRouter><ProfileHero photos={[]} photosPending={pending} name="Ana" roleLine="Player" place={null} role="player" owner={false} onShare={() => {}} /></MemoryRouter>
    const { rerender } = render(hero(true))
    expect(screen.queryByTestId('role-placeholder')).toBeNull()
    rerender(hero(false))
    expect(screen.getByTestId('role-placeholder')).toBeInTheDocument()
  })
})
