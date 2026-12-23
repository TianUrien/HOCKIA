import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ auth: { user: null as null | { id: string }, loading: false }, native: false }))
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/auth', () => ({ useAuthStore: (pick: (s: typeof h.auth) => unknown) => pick(h.auth) }))
vi.mock('@/lib/isNative', () => ({ get IS_NATIVE() { return h.native } }))

import { VisitorBar } from '@/components/public/VisitorBar'

const show = () => render(<MemoryRouter initialEntries={['/community?role=player']}><VisitorBar /></MemoryRouter>)

describe('VisitorBar', () => {
  beforeEach(() => { h.auth = { user: null, loading: false }; h.native = false })

  it('gives a visitor the home page, log in and join, both back to this page', () => {
    show()
    expect(screen.getByRole('link', { name: 'Hockia, go home' })).toHaveAttribute('href', '/')
    expect(screen.getByRole('link', { name: 'Log in' })).toHaveAttribute('href', '/signin?next=%2Fcommunity%3Frole%3Dplayer')
    expect(screen.getByRole('link', { name: 'Join free' })).toHaveAttribute('href', '/signup?next=%2Fcommunity%3Frole%3Dplayer')
  })

  it('stays away from members, from the wait for the session and from the apps', () => {
    h.auth = { user: { id: 'u1' }, loading: false }
    expect(show().container).toBeEmptyDOMElement()
    h.auth = { user: null, loading: true }
    expect(show().container).toBeEmptyDOMElement()
    h.auth = { user: null, loading: false }
    h.native = true
    expect(show().container).toBeEmptyDOMElement()
  })
})
