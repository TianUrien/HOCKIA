/** Every search field has one grey clear button of ours; the WebView's own is hidden (globals.css). */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fireEvent, render, screen } from '@testing-library/react'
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

  it('hides the native cancel button on every search input', () => {
    const css = readFileSync(resolve(__dirname, '../globals.css'), 'utf8')
    expect(css).toMatch(/input\[type='search'\]::-webkit-search-cancel-button[\s\S]*?display: none/)
  })
})
