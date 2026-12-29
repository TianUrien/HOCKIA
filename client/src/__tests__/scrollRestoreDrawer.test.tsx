import { useLayoutEffect, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, render } from '@testing-library/react'
import { BrowserRouter, Route, Routes, useNavigate, type NavigateFunction } from 'react-router-dom'
import { useScrollRestore } from '@/hooks/useScrollRestore'

// Opening the menu pins the body and the window reads 0; that must not replace
// the place the member was at (Back from a menu row landed at the top).
let navigate: NavigateFunction
function Home() { useScrollRestore(); navigate = useNavigate(); return <p>home</p> }
let loaded: (v: boolean) => void
function List() { const [ready, setReady] = useState(false); loaded = setReady; useScrollRestore(ready); navigate = useNavigate(); return <p>list</p> }
function Other() { navigate = useNavigate(); return <p>other</p> }
const settle = (ms = 60) => act(async () => { await new Promise((r) => setTimeout(r, ms)) })
const scrolledTo = async (y: number) => { Object.defineProperty(window, 'scrollY', { value: y, configurable: true }); window.dispatchEvent(new Event('scroll')); await settle() }

describe('useScrollRestore with the menu open', () => {
  afterEach(() => { document.body.style.position = ''; vi.restoreAllMocks() })

  it('keeps the place from before the menu opened', async () => {
    Object.defineProperty(document.documentElement, 'scrollHeight', { value: 4000, configurable: true })
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
    window.history.replaceState({ idx: 0, key: 'home1' }, '', '/home')
    render(<BrowserRouter><Routes><Route path="/home" element={<Home />} /><Route path="/settings" element={<Other />} /></Routes></BrowserRouter>)
    await scrolledTo(560)
    document.body.style.position = 'fixed'
    await scrolledTo(0)
    act(() => navigate('/settings'))
    document.body.style.position = ''
    await settle()
    act(() => navigate(-1))
    await settle() // React renders the return when this ends
    await settle()
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 560 }))
  })
})

describe('useScrollRestore after a touch during the hold (fault 88)', () => {
  afterEach(() => { vi.restoreAllMocks() })

  it('keeps saving, so the next Back lands on the last place, not the first', async () => {
    Object.defineProperty(document.documentElement, 'scrollHeight', { value: 4000, configurable: true })
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
    window.history.replaceState({ idx: 0, key: 'home88' }, '', '/home')
    render(<BrowserRouter><Routes><Route path="/home" element={<Home />} /><Route path="/settings" element={<Other />} /></Routes></BrowserRouter>)
    const openAndBack = async () => {
      act(() => navigate('/settings'))
      await settle()
      Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })
      act(() => navigate(-1))
      await settle()
      await settle()
    }
    await scrolledTo(2067)
    await openAndBack()
    expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ top: 2067 }))
    expect(document.documentElement.style.overflowAnchor).toBe('none')
    act(() => { window.dispatchEvent(new Event('touchstart')) })
    expect(document.documentElement.style.overflowAnchor).toBe('')
    await scrolledTo(950)
    await openAndBack()
    expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ top: 950 }))
  })
})

describe('useScrollRestore on a list that loads again on Back', () => {
  afterEach(() => { vi.restoreAllMocks() })

  it('keeps the place when the short loading page pulls the window up', async () => {
    Object.defineProperty(document.documentElement, 'scrollHeight', { value: 4000, configurable: true })
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
    window.history.replaceState({ idx: 0, key: 'list1' }, '', '/list')
    render(<BrowserRouter><Routes><Route path="/list" element={<List />} /><Route path="/applicants" element={<Other />} /></Routes></BrowserRouter>)
    act(() => loaded(true))
    await settle()
    await scrolledTo(920)
    act(() => navigate('/applicants'))
    await settle()
    act(() => navigate(-1))
    await settle()
    await scrolledTo(185)
    act(() => loaded(true))
    await settle()
    expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ top: 920 }))
  })

  // iPhone 2026-12-19, 4 of 4: the cards arrive above the sections at the foot
  // of the short page, the browser keeps those on screen, and that scroll came
  // before the restore had read the place.
  it('keeps the place when the cards arriving move the window first', async () => {
    Object.defineProperty(document.documentElement, 'scrollHeight', { value: 4000, configurable: true })
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
    let back = false
    function Cards() {
      const [ready, setReady] = useState(false); loaded = setReady
      useLayoutEffect(() => {
        if (!ready || !back) return
        const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => { cb(0); return 0 })
        Object.defineProperty(window, 'scrollY', { value: 3100, configurable: true })
        window.dispatchEvent(new Event('scroll'))
        raf.mockRestore()
      }, [ready])
      useScrollRestore(ready); navigate = useNavigate()
      return <p>cards</p>
    }
    window.history.replaceState({ idx: 0, key: 'cards1' }, '', '/cards')
    render(<BrowserRouter><Routes><Route path="/cards" element={<Cards />} /><Route path="/applicants" element={<Other />} /></Routes></BrowserRouter>)
    act(() => loaded(true))
    await settle()
    await scrolledTo(920)
    act(() => navigate('/applicants'))
    await settle()
    back = true
    act(() => navigate(-1))
    await settle()
    act(() => loaded(true))
    await settle()
    expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ top: 920 }))
  })
})
