import { useState } from 'react'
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
})
