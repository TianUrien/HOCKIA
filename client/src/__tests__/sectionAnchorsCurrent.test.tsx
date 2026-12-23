import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SectionAnchors } from '@/components/profile/v2/ProfileChrome'

// Founder's iPhone, 18 Dec: "Videos" stayed selected while References and
// Career were on screen. The current chip is the last section whose top has
// reached its place under the chip row.
const tops: Record<string, number> = {}
function section(id: string) {
  const el = document.createElement('div')
  el.id = id
  el.getBoundingClientRect = () => ({ top: tops[id], bottom: tops[id] + 100, left: 0, right: 0, width: 0, height: 100, x: 0, y: tops[id], toJSON: () => ({}) })
  document.body.appendChild(el)
}
const current = () => screen.getAllByRole('button').find((b) => b.getAttribute('aria-current') === 'true')?.getAttribute('data-anchor')

afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks() })

describe('profile section chips follow the page', () => {
  it('a short section that scrolled away is no longer current', () => {
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => { cb(0); return 0 })
    Object.defineProperty(window, 'scrollY', { value: 900, configurable: true })
    Object.defineProperty(document.documentElement, 'scrollHeight', { value: 5000, configurable: true })
    HTMLElement.prototype.scrollTo = vi.fn() as unknown as HTMLElement['scrollTo']
    ;['overview', 'videos', 'references', 'career'].forEach(section)
    Object.assign(tops, { overview: -900, videos: -200, references: 60, career: 400 })
    render(<SectionAnchors items={['overview', 'videos', 'references', 'career'].map((id) => ({ id, label: id }))} />)
    const nav = screen.getByTestId('profile-anchors')
    nav.getBoundingClientRect = () => ({ top: 52, bottom: 110, left: 0, right: 0, width: 0, height: 58, x: 0, y: 52, toJSON: () => ({}) })

    act(() => { window.dispatchEvent(new Event('scroll')) })
    expect(current()).toBe('references')

    Object.assign(tops, { references: -300, career: 90 })
    act(() => { window.dispatchEvent(new Event('scroll')) })
    expect(current()).toBe('career')
  })

  // iPhone, 20 Dec: a tap left the title behind the chips, by the height of the clock.
  it('a tap leaves the title 12 px under the real bars, and that section is the current one', () => {
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => { cb(0); return 0 })
    Object.defineProperty(window, 'scrollY', { value: 1000, configurable: true })
    const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
    ;['overview', 'career'].forEach(section)
    document.getElementById('career')!.style.paddingTop = '24px'
    Object.assign(tops, { overview: -500, career: 600 })
    render(<SectionAnchors items={['overview', 'career'].map((id) => ({ id, label: id }))} />)
    const nav = screen.getByTestId('profile-anchors')
    nav.style.top = '111px'
    nav.getBoundingClientRect = () => ({ top: 111, bottom: 169, left: 0, right: 0, width: 0, height: 58, x: 0, y: 111, toJSON: () => ({}) })
    fireEvent.click(screen.getByRole('button', { name: 'career' }))
    expect(scroll).toHaveBeenCalledWith({ top: 1000 + 600 + 24 - 169 - 12, behavior: 'smooth' })

    // Later, with the title resting at that place, the chip is still right.
    const later = Date.now() + 2000
    vi.spyOn(Date, 'now').mockReturnValue(later)
    tops.career = 169 + 12 - 24
    act(() => { window.dispatchEvent(new Event('scroll')) })
    expect(current()).toBe('career')
    tops.career += 10
    act(() => { window.dispatchEvent(new Event('scroll')) })
    expect(current()).toBe('overview')
  })
})
