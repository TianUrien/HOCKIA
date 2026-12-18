import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SectionAnchors } from '@/components/profile/v2/ProfileChrome'

// Founder's iPhone, 18 Dec: "Videos" stayed selected while References and
// Career were on screen. The current chip is the last section whose top has
// passed under the chip row.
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
})
