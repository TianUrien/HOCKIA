/** Every search field has one grey clear button of ours; the WebView's own is hidden (globals.css). */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { SearchClearButton } from '@/components/ui/SearchClearButton'

describe('search clear button', () => {
  it('shows only with text and clears on tap', () => {
    const onClear = vi.fn()
    const { rerender } = render(<SearchClearButton value="" onClear={onClear} />)
    expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull()
    rerender(<SearchClearButton value="mont" onClear={onClear} />)
    const button = screen.getByRole('button', { name: 'Clear search' })
    expect(button.className).toContain('text-ink-3')
    fireEvent.click(button)
    expect(onClear).toHaveBeenCalledOnce()
  })

  it('keeps the field focused when tapped, so the keyboard stays up', () => {
    const Field = () => {
      const [value, setValue] = useState('mont')
      return (<div><input type="search" aria-label="q" value={value} onChange={(e) => setValue(e.target.value)} /><SearchClearButton value={value} onClear={() => setValue('')} /></div>)
    }
    render(<Field />)
    const input = screen.getByLabelText('q')
    input.focus()
    const button = screen.getByRole('button', { name: 'Clear search' })
    expect(fireEvent.mouseDown(button)).toBe(false) // default prevented: focus does not move
    expect(fireEvent.pointerDown(button)).toBe(false)
    fireEvent.click(button)
    expect(document.activeElement).toBe(input)
    expect((input as HTMLInputElement).value).toBe('')
  })

  it('an empty field keeps its whole width for the placeholder', () => {
    // pr-11 makes room for the clear button; it only shows with text, so an
    // empty field drops back to normal padding and the placeholder is not cut.
    const files = ['../pages/CommunityPage', '../pages/MessagesPage', 'inbox/InboxMessages', 'search/SearchV2Screen', 'search/SearchBar', 'search/SearchOverlay', 'community/QuestionsListView', 'ClubClaimStep', 'AddReferenceModal', 'WorldSearchDropdown', 'NewMessageModal', 'home/PostComposerModal', 'brands/AddAmbassadorModal', 'profile/PublicConnectionsPage', 'community/BrandListView']
    for (const f of files) {
      const src = readFileSync(resolve(__dirname, `../components/${f}.tsx`), 'utf8')
      const withClear = src.match(/ pr-11 [^"`']*/g) ?? []
      expect(withClear.length, f).toBeGreaterThan(0)
      for (const cls of withClear) expect(cls, f).toContain('placeholder-shown:pr-3')
    }
  })

  it('the composer person search uses the standard focus colour, not amber', () => {
    const src = readFileSync(resolve(__dirname, '../components/home/PostComposerModal.tsx'), 'utf8')
    expect(src).not.toMatch(/#EA580C/i)
  })

  it('hides the native cancel button on every search input', () => {
    const css = readFileSync(resolve(__dirname, '../globals.css'), 'utf8')
    expect(css).toMatch(/input\[type='search'\]::-webkit-search-cancel-button[\s\S]*?display: none/)
  })
  it('every member-facing search field uses the shared clear button', () => {
    // Hand-made clear buttons took focus on tap and closed the iPhone keyboard
    // (Community search, founder's iPhone, 18 Dec). Admin pages and the two
    // fields whose x means something else (country picker, linked-club unlink) are out.
    const root = resolve(__dirname, '..')
    const skip = ['features/admin/', 'components/CountrySelect.tsx', 'components/WorldClubSearch.tsx']
    const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
      const p = join(dir, n)
      if (statSync(p).isDirectory()) return n === '__tests__' ? [] : walk(p)
      return p.endsWith('.tsx') ? [p] : []
    })
    const missing = walk(root)
      .map((p) => relative(root, p))
      .filter((rel) => !skip.some((s) => rel.startsWith(s)))
      .filter((rel) => { const src = readFileSync(join(root, rel), 'utf8'); return src.includes('type="search"') && !src.includes('SearchClearButton') })
    expect(missing).toEqual([])
  })

  it('the Messages search on the phone shows the Search key', () => {
    const src = readFileSync(resolve(__dirname, '../components/inbox/InboxMessages.tsx'), 'utf8')
    expect(src).toContain('enterKeyHint="search"')
  })
})
