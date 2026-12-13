import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import IosEdgeBack from '@/components/nav/IosEdgeBack'
import { DetailNavBar } from '@/components/ui/DetailNavBar'
import { currentDetailBack, edgeBackAllowed, edgeBackCommits, registerDetailBack } from '@/lib/edgeBack'

vi.mock('@/lib/spring', async (orig) => ({ ...(await orig<typeof import('@/lib/spring')>()), prefersReducedMotion: () => false }))

describe('edgeBackAllowed: detail screens only (founder, 2026-12-12)', () => {
  it('never on the root tabs', () => {
    for (const p of ['/home', '/community', '/community/clubs', '/opportunities', '/inbox', '/inbox/activity', '/messages', '/messages/']) expect(edgeBackAllowed(p)).toBe(false)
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
    currentDetailBack()?.()
    expect(b).toHaveBeenCalled()
    offB(); currentDetailBack()?.()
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
    expect(screen.getByText('Role detail')).toBeTruthy()
    swipe(10, 300, 100)
    expect(await screen.findByText('Opportunities list', undefined, { timeout: 4000 })).toBeTruthy()
  })

  it('does nothing on a root tab', () => {
    app('/opportunities')
    swipe(10, 300, 100)
    expect(screen.getByText('Opportunities list')).toBeTruthy()
  })
})
