import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { BrowserRouter, Link, MemoryRouter, Route, Routes } from 'react-router-dom'
import IosEdgeBack from '@/components/nav/IosEdgeBack'
import { barsAreHidden, keepBars } from '@/hooks/useHideOnScroll'
import { focusQuietly } from '@/lib/focusQuietly'
import { takeStill } from '@/lib/screenStills'
import { SPRING, springFrames } from '@/lib/spring'
import { DetailNavBar } from '@/components/ui/DetailNavBar'
import { currentDetailBack, dropScreenStills, edgeBackAllowed, edgeBackCommits, registerDetailBack, resolveBack, setStillsDropper } from '@/lib/edgeBack'
import { dropKeptRole, patchKeptApplication, patchKeptRole, settleKeptApplications } from '@/hooks/useClubRoles'
import { patchRoleApplicantStatus } from '@/hooks/useRoleApplicants'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/spring', async (orig) => ({ ...(await orig<typeof import('@/lib/spring')>()), prefersReducedMotion: () => false }))

describe('edgeBackAllowed: detail screens only (founder, 2026-12-12)', () => {
  it('never on the root tabs', () => {
    for (const p of ['/home', '/community', '/community/clubs', '/opportunities', '/inbox', '/inbox/activity', '/messages', '/messages/']) expect(edgeBackAllowed(p)).toBe(false)
  })
  it('on a chat opened from elsewhere, never on the bare list (fault 89)', () => {
    for (const q of ['?conversation=abc', '?new=abc', '?tab=x&conversation=abc']) expect(edgeBackAllowed('/messages', q)).toBe(true)
    for (const q of ['', '?conversation=', '?tab=requests']) expect(edgeBackAllowed('/messages', q)).toBe(false)
    expect(edgeBackAllowed('/home', '?conversation=abc')).toBe(false)
  })
  it('never on entry, sign-in, onboarding or the gates', () => {
    for (const p of ['/', '/signin', '/signup/email', '/auth/callback', '/complete-profile', '/brands/onboarding', '/terms', '/oauth/consent', '/juniors-waitlist']) expect(edgeBackAllowed(p)).toBe(false)
  })
  it('on detail screens', () => {
    for (const p of ['/opportunities/abc', '/messages/123', '/players/someone', '/settings', '/community/questions/9', '/dashboard/profile/references']) expect(edgeBackAllowed(p)).toBe(true)
  })
})

describe('edgeBackCommits', () => {
  it('past 35 % of the width, or a flick', () => {
    expect(edgeBackCommits(140, 900, 393)).toBe(true) // 35.6 %
    expect(edgeBackCommits(130, 900, 393)).toBe(false)
    expect(edgeBackCommits(60, 80, 393)).toBe(true) // 0.75 px/ms
    expect(edgeBackCommits(60, 600, 393)).toBe(false)
    expect(edgeBackCommits(20, 10, 393)).toBe(false) // a twitch
    expect(edgeBackCommits(-80, 50, 393)).toBe(false)
  })
})

describe('registerDetailBack', () => {
  it('the latest mounted detail bar owns the swipe', () => {
    const a = vi.fn(); const b = vi.fn()
    const offA = registerDetailBack(a); const offB = registerDetailBack(b)
    currentDetailBack()?.back()
    expect(b).toHaveBeenCalled()
    offB(); currentDetailBack()?.back()
    expect(a).toHaveBeenCalled()
    offA()
    expect(currentDetailBack()).toBeNull()
  })
})

describe('IosEdgeBack', () => {
  afterEach(() => { document.body.innerHTML = '' })
  const app = (path: string) => {
    const root = document.createElement('div'); root.id = 'root'; document.body.appendChild(root)
    return render(
      <MemoryRouter initialEntries={['/opportunities', path]} initialIndex={1}>
        <IosEdgeBack force />
        <Routes>
          <Route path="/opportunities" element={<p>Opportunities list</p>} />
          <Route path="/opportunities/:id" element={<><DetailNavBar parent="Opportunities" fallbackPath="/opportunities" /><p>Role detail</p></>} />
        </Routes>
      </MemoryRouter>,
      { container: root },
    )
  }
  let now = 0
  const swipe = (fromX: number, dx: number, ms: number, dy = 0) => {
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    fireEvent.touchStart(document, { touches: [{ clientX: fromX, clientY: 400 }] })
    now += ms
    fireEvent.touchMove(document, { touches: [{ clientX: fromX + dx, clientY: 400 + dy }] })
    fireEvent.touchEnd(document, { touches: [] })
  }

  it('a flick from the edge goes back; from mid-screen, vertical or short it does not', async () => {
    app('/opportunities/abc')
    swipe(200, 300, 100) // not from the edge
    swipe(10, 5, 100, 200) // vertical
    swipe(10, 40, 600) // short and slow: springs back
    await waitFor(() => expect(document.querySelector('[data-still]')).toBeNull())
    expect(screen.getByText('Role detail')).toBeTruthy()
    swipe(10, 300, 100)
    expect(await screen.findByText('Opportunities list', undefined, { timeout: 4000 })).toBeTruthy()
  })

  it('a chat opened from a camp goes back to it (fault 89)', async () => {
    const root = document.createElement('div'); root.id = 'root'; document.body.appendChild(root)
    render(
      <MemoryRouter initialEntries={['/offers/1', '/messages?conversation=abc']} initialIndex={1}>
        <IosEdgeBack force />
        <Routes>
          <Route path="/offers/:id" element={<p>Camp</p>} />
          <Route path="/messages" element={<><DetailNavBar parent="Camp" fallbackPath="/inbox" /><p>Chat</p></>} />
        </Routes>
      </MemoryRouter>,
      { container: root },
    )
    swipe(10, 300, 100)
    expect(await screen.findByText('Camp', undefined, { timeout: 4000 })).toBeTruthy()
  })

  it('does nothing on a root tab', () => {
    app('/opportunities')
    swipe(10, 300, 100)
    expect(screen.getByText('Opportunities list')).toBeTruthy()
  })
})

describe('resolveBack: which screen a back goes to', () => {
  const behind = new Map([[0, '/dashboard/profile?tab=x'], [1, '/settings'], [2, '/dashboard/club/edit?from=settings']])
  it('by steps, only when that screen was kept', () => {
    expect(resolveBack(-1, 3, behind)).toBe(-1)
    expect(resolveBack(-1, 5, behind)).toBeNull()
  })
  it('by path, the nearest entry; with a query it must match whole', () => {
    expect(resolveBack('/settings', 3, behind)).toBe(-2)
    expect(resolveBack('/dashboard/profile', 3, behind)).toBe(-3)
    expect(resolveBack('/dashboard/club/edit?from=settings', 3, behind)).toBe(-1)
    expect(resolveBack('/dashboard/club/edit?from=x', 3, behind)).toBeNull()
  })
  it('a back only the screen knows shows nothing', () => expect(resolveBack(null, 3, behind)).toBeNull())
})

// The swipe uncovered a blank page (iPhone 2026-12-19).
describe('the previous screen under the finger', () => {
  let root: HTMLElement
  let now = 0
  let unmount = () => {}
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0) => fireEvent[type](document, { touches: type === 'touchEnd' ? [] : [{ clientX: x, clientY: 400 }] })
  const layers = () => document.querySelectorAll('[data-still]')
  const under = () => document.querySelector<HTMLElement>('[data-testid="edge-back-under"]')
  beforeEach(() => {
    now = 0
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((fn) => window.setTimeout(() => { now += 16; fn(now) }, 0) as unknown as number)
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => window.clearTimeout(id))
    window.scrollTo = vi.fn() as never
    window.history.replaceState(null, '', '/opportunities')
    root = document.createElement('div'); root.id = 'root'; document.body.appendChild(root)
    ;({ unmount } = render(
      <BrowserRouter>
        <IosEdgeBack force />
        <Routes>
          <Route path="/opportunities" element={<div id="list"><p>Opportunities list</p><i data-glass className="border border-white/20 bg-white/20" /><input type="radio" name="kind" defaultChecked /><Link to="/opportunities/a">Open</Link></div>} />
          <Route path="/opportunities/:id" element={<><DetailNavBar parent="Opportunities" /><p>Role detail</p></>} />
        </Routes>
      </BrowserRouter>, { container: root }))
    keepBars(true)
    fireEvent.click(screen.getByText('Open'))
    keepBars(false)
  })
  afterEach(() => { unmount(); vi.restoreAllMocks(); document.body.innerHTML = '' })

  it('is there while the finger moves, as a copy nobody can take for the page', () => {
    touch('touchStart', 5); touch('touchMove', 60)
    expect(under()?.textContent).toContain('Opportunities list')
    expect(under()?.querySelector('#list, [name]')).toBeNull()
    expect(root.textContent).toContain('Role detail')
    expect(root.style.transform).toBe('')
  })

  it('a swipe not finished leaves the screen as it was', async () => {
    touch('touchStart', 5); touch('touchMove', 60); now += 900; touch('touchEnd')
    await waitFor(() => expect(layers()).toHaveLength(0))
    expect(window.location.pathname).toBe('/opportunities/a')
  })

  it('goes back at the release, and the copies leave once the real screen is drawn', async () => {
    touch('touchStart', 5); now += 50; touch('touchMove', 400); touch('touchEnd')
    await waitFor(() => expect(root.textContent).toContain('Opportunities list'))
    expect(window.location.pathname).toBe('/opportunities')
    await waitFor(() => expect(layers()).toHaveLength(0))
    expect(now).toBeLessThan(1200)
  })

  it('a touch on the copy does nothing, then the real screen has the bars it was left with', async () => {
    touch('touchStart', 5); now += 50; touch('touchMove', 400); touch('touchEnd')
    expect(layers().length).toBeGreaterThan(0)
    touch('touchStart', 200)
    // fireEvent answers false when the event was prevented: no click follows.
    expect(touch('touchEnd')).toBe(false)
    await waitFor(() => expect(layers()).toHaveLength(0))
    expect(window.location.pathname).toBe('/opportunities')
    expect(document.activeElement).toBe(root)
    expect(barsAreHidden()).toBe(true)
  })

  it('a tap near the edge leaves nothing behind', () => {
    touch('touchStart', 5); touch('touchEnd')
    expect(layers()).toHaveLength(0)
  })

  // Closing an opportunity uncovered an empty page (iPhone 2026-12-19).
  it('a list changed since shows its own places, with nothing to read in them', () => {
    dropScreenStills()
    for (const x of [60, 80]) { touch('touchStart', 5); touch('touchMove', x) }
    expect(under()?.childElementCount).toBeGreaterThan(0)
    const words = [...under()!.querySelectorAll('span')].filter((el) => !el.firstElementChild)
    expect(words.map((el) => el.textContent)).toEqual(['Opportunities list', 'Open'])
    for (const el of words) { expect(el.style.color).toBe('transparent'); expect(el).toHaveClass('bg-gray-200') }
    expect(under()!.querySelector<HTMLElement>('[data-glass]')!.style.visibility).toBe('hidden')
  })
})

describe('springFrames: the slide handed to the system', () => {
  it('starts at the finger, never turns back, and ends in place in under half a second', () => {
    for (const v of [0, 2, 8]) {
      const frames = springFrames(0.4, 1, { ...SPRING.sheetClose, v })
      expect(frames[0]).toBe(0.4)
      expect(frames.at(-1)).toBe(1)
      expect(frames.length).toBeLessThan(40)
    }
    const still = springFrames(0.4, 1, SPRING.sheetClose)
    expect([...still].sort((a, b) => a - b)).toEqual(still)
  })
})

describe('what drops the copies (UX lead, 2026-12-19)', () => {
  it('an opportunity saved, closed or deleted, and a decision on an applicant', () => {
    const drop = vi.fn()
    setStillsDropper(drop)
    for (const change of [
      () => patchKeptRole('r1', { status: 'closed' }),
      () => dropKeptRole('r1'),
      () => settleKeptApplications('r1', ['pending'], 'no_response'),
      () => patchKeptApplication('a1', 'rejected'),
      () => patchRoleApplicantStatus('r1', 'a1', 'shortlisted'),
    ]) {
      drop.mockClear()
      change()
      expect(drop).toHaveBeenCalled()
    }
    setStillsDropper(null)
  })

  it('not a like, a comment, a shortlist, a connection or a sent application', () => {
    const sources = import.meta.glob(['../hooks/usePostInteractions.ts', '../hooks/useSavedProfiles.ts', '../hooks/useFriendship.ts', '../hooks/friendshipEdgeCache.ts', '../lib/submitApplication.ts'], { query: '?raw', import: 'default', eager: true })
    expect(Object.keys(sources)).toHaveLength(5)
    for (const source of Object.values(sources)) expect(source).not.toContain('dropScreenStills')
  })
})

describe('photos in a copy', () => {
  it('one that is not ready in the copy is drawn from the screen, at its size', () => {
    const draw = vi.fn()
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: draw } as never)
    const root = document.createElement('div')
    const photo = (ready: boolean) => {
      const img = document.createElement('img')
      img.className = ready ? 'ready' : 'late'
      for (const [k, v] of Object.entries({ complete: true, naturalWidth: 160, naturalHeight: 80, offsetWidth: 20, offsetHeight: 20 })) Object.defineProperty(img, k, { value: v })
      img.getBoundingClientRect = () => new DOMRect(10, 10, 20, 20)
      // What the browser says of the clone.
      img.cloneNode = () => { const b = document.createElement('img'); b.className = img.className; Object.defineProperty(b, 'complete', { value: ready }); return b }
      root.appendChild(img)
      return img
    }
    photo(true)
    const late = photo(false)
    const { node } = takeStill(root)
    expect(node.querySelector('img.ready')).not.toBeNull()
    expect(node.querySelector('img.late')).toBeNull()
    const canvas = node.querySelector<HTMLCanvasElement>('canvas.late')!
    expect([canvas.width, canvas.height, canvas.style.width, canvas.style.height]).toEqual([40, 20, '20px', '20px'])
    expect(draw).toHaveBeenCalledWith(late, 0, 0, 40, 20)
    context.mockRestore()
  })
})

describe('focusQuietly', () => {
  it('no focus ring by touch; by keyboard the browser decides', () => {
    const button = document.createElement('button')
    const focus = vi.spyOn(button, 'focus')
    fireEvent.touchStart(document)
    focusQuietly(button)
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true, focusVisible: false })
    fireEvent.keyDown(document, { key: 'Tab' })
    focusQuietly(button)
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true })
  })
  it('a field keeps its ring after a touch', () => {
    fireEvent.touchStart(document)
    for (const html of ['<input>', '<textarea></textarea>', '<select></select>', '<div contenteditable="true"></div>']) {
      const box = document.createElement('div')
      box.innerHTML = html
      const field = box.firstElementChild as HTMLElement
      const focus = vi.spyOn(field, 'focus')
      focusQuietly(field)
      expect(focus, html).toHaveBeenLastCalledWith({ preventScroll: true })
    }
  })
})
