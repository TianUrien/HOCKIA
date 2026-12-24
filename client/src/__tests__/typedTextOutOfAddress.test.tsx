/**
 * Fault 78, the root fix: what a member types into a search box never sits in
 * the page address. Google Analytics builds its own events from the address
 * and Sentry's visit recordings store it, and neither gives us a hook, so the
 * text travels in the history entry's state (lib/typedText).
 *
 * Design's conditions (2026-12-24): back, forward and reload keep the text;
 * an incoming `?q=` link still works and is cleaned before anything reads it;
 * only the typed text leaves the address (tabs, filters and sort stay).
 */
import { act, render, screen } from '@testing-library/react'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { beforeEach, describe, expect, it } from 'vitest'
import { TypedTextOutOfAddress } from '@/components/TypedTextOutOfAddress'
import { useSearchParamsWithTypedText } from '@/hooks/useSearchParamsWithTypedText'
import { hasTypedText, moveTypedTextOutOfAddress, splitTypedText, stateWithTypedText, typedTextOfState } from '@/lib/typedText'
import { liveParamsWithTypedText, toWithTypedText } from '@/lib/typedTextParams'

describe('the pieces', () => {
  it('splits an address into what stays and what was typed', () => {
    expect(splitTypedText('?q=maria%20lopez&type=people&sort=recent')).toEqual({ search: '?type=people&sort=recent', typed: { q: 'maria lopez' } })
    expect(splitTypedText('?query=ana%40example.com')).toEqual({ search: '', typed: { query: 'ana@example.com' } })
    expect(splitTypedText('?tab=open')).toEqual({ search: '?tab=open', typed: {} })
    // An empty box still leaves the address.
    expect(splitTypedText('?q=&type=people')).toEqual({ search: '?type=people', typed: {} })
    expect(hasTypedText('?q=')).toBe(true)
    expect(hasTypedText('?tab=open')).toBe(false)
  })

  it('keeps the rest of a state, and removes the key when the box is empty', () => {
    expect(stateWithTypedText({ from: '/search' }, { q: 'ana' })).toEqual({ from: '/search', typedText: { q: 'ana' } })
    expect(stateWithTypedText({ from: '/search', typedText: { q: 'ana' } }, {})).toEqual({ from: '/search' })
    expect(stateWithTypedText({ typedText: { q: 'ana' } }, {})).toBeNull()
    expect(typedTextOfState({ typedText: { q: 'ana', other: 'x' } })).toEqual({ q: 'ana' })
    expect(typedTextOfState('nope')).toEqual({})
  })

  it('builds navigate() arguments with a clean address', () => {
    expect(toWithTypedText('/search', '  maria  ')).toEqual(['/search', { state: { typedText: { q: 'maria' } } }])
    expect(toWithTypedText('/search', '')).toEqual(['/search', { state: null }])
    expect(toWithTypedText('/admin/directory', 'ana@example.com', { param: 'query' })).toEqual(['/admin/directory', { state: { typedText: { query: 'ana@example.com' } } }])
    expect(toWithTypedText('/community', 'ana', { state: { from: '/search' } })).toEqual(['/community', { state: { from: '/search', typedText: { q: 'ana' } } }])
  })
})

describe('an address that arrives with typed text', () => {
  beforeEach(() => { window.history.replaceState(null, '', '/') })

  it('is cleaned before anything else reads it, and the text is kept for the router', () => {
    window.history.replaceState({ key: 'k1', usr: { from: '/home' } }, '', '/search?q=maria%20lopez&type=people#top')
    moveTypedTextOutOfAddress()
    expect(window.location.pathname + window.location.search + window.location.hash).toBe('/search?type=people#top')
    expect(window.history.state).toEqual({ key: 'k1', usr: { from: '/home', typedText: { q: 'maria lopez' } } })
    // The screens read it back as the same parameter.
    expect(liveParamsWithTypedText().get('q')).toBe('maria lopez')
    expect(liveParamsWithTypedText().get('type')).toBe('people')
  })

  it('leaves every other address alone', () => {
    window.history.replaceState({ key: 'k2' }, '', '/opportunities?tab=open&sort=recent')
    moveTypedTextOutOfAddress()
    expect(window.location.search).toBe('?tab=open&sort=recent')
    expect(window.history.state).toEqual({ key: 'k2' })
  })
})

function Probe() {
  const location = useLocation()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParamsWithTypedText()
  return (
    <>
      <output data-testid="address">{location.pathname + location.search}</output>
      <output data-testid="q">{params.get('q') ?? ''}</output>
      <output data-testid="type">{params.get('type') ?? ''}</output>
      <output data-testid="from">{String((location.state as { from?: string } | null)?.from ?? '')}</output>
      <button onClick={() => { const next = new URLSearchParams(params); next.set('q', 'maria'); setParams(next, { replace: true }) }}>type</button>
      <button onClick={() => { const next = new URLSearchParams(params); next.delete('q'); setParams(next, { replace: true }) }}>clear</button>
      <button onClick={() => { const next = new URLSearchParams(params); next.set('type', 'clubs'); setParams(next, { replace: true }) }}>tab</button>
      <button onClick={() => navigate('/players/id/1')}>open</button>
      <button onClick={() => navigate(-1)}>back</button>
      <button onClick={() => navigate('/community?q=old-link&sort=recent')}>old link</button>
    </>
  )
}

const show = (entries: Parameters<typeof MemoryRouter>[0]['initialEntries']) => render(
  <MemoryRouter initialEntries={entries}>
    <TypedTextOutOfAddress />
    <Routes><Route path="*" element={<Probe />} /></Routes>
  </MemoryRouter>,
)
const click = (name: string) => act(() => { screen.getByRole('button', { name }).click() })
const text = (id: string) => screen.getByTestId(id).textContent

describe('a screen with a search box', () => {
  it('typing never changes the address; a tab or filter still does', () => {
    show([{ pathname: '/search', search: '?type=people', state: { from: '/home' } }])
    click('type')
    expect(text('address')).toBe('/search?type=people')
    expect(text('q')).toBe('maria')
    // What the entry already held is kept.
    expect(text('from')).toBe('/home')
    click('tab')
    expect(text('address')).toBe('/search?type=clubs')
    expect(text('q')).toBe('maria')
    click('clear')
    expect(text('address')).toBe('/search?type=clubs')
    expect(text('q')).toBe('')
  })

  it('opening a result and coming back finds the same text and tab', () => {
    show(['/search?type=people'])
    click('type')
    click('open')
    expect(text('address')).toBe('/players/id/1')
    expect(text('q')).toBe('')
    click('back')
    expect(text('address')).toBe('/search?type=people')
    expect(text('q')).toBe('maria')
  })

  it('an old link followed inside the app works, and its text leaves the address', () => {
    show(['/home'])
    click('old link')
    expect(text('address')).toBe('/community?sort=recent')
    expect(text('q')).toBe('old-link')
    // It replaced the entry: back goes to where the member was, not to the raw link.
    click('back')
    expect(text('address')).toBe('/home')
  })

  it('an entry that starts with the text in its address reads the same', () => {
    show(['/search?q=ana&type=people'])
    expect(text('address')).toBe('/search?type=people')
    expect(text('q')).toBe('ana')
    expect(text('type')).toBe('people')
  })
})

describe('nothing in the app builds an address with typed text', () => {
  const files: string[] = []
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name)
      if (statSync(path).isDirectory()) { if (name !== '__tests__') walk(path) }
      else if (/\.tsx?$/.test(name)) files.push(path)
    }
  }
  walk(join(process.cwd(), 'src'))

  it('no `?q=` or `?query=` followed by a value', () => {
    const offenders = files.filter((path) => /[?&](q|query)=\$\{|[?&](q|query)=['"`]\s*\+/.test(readFileSync(path, 'utf8')))
    expect(offenders.map((path) => path.split('/src/')[1])).toEqual([])
  })

  it('the boot step is the first import of main.tsx', () => {
    const main = readFileSync(join(process.cwd(), 'src/main.tsx'), 'utf8')
    expect(main.trimStart().startsWith("import './lib/typedTextBoot'")).toBe(true)
  })
})
