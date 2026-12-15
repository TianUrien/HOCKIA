/** Form headers line up with the detail headers, and no bar loses its height to the notch. */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { CancelSaveBar } from '@/components/profile/mobile/formScreenUi'
import { DetailNavBar } from '@/components/ui/DetailNavBar'

const look = (el: HTMLElement) => ['h-[52px]'].filter((c) => el.parentElement!.classList.contains(c))
  .concat([...el.classList].filter((c) => /^(font-|text-|leading-|tracking-)/.test(c)).sort())

describe('form header', () => {
  it('has the height and title style of the detail header', () => {
    render(<MemoryRouter><DetailNavBar parent="Profile" title="Detail" /><CancelSaveBar title="Form" onCancel={vi.fn()} onSave={vi.fn()} /></MemoryRouter>)
    const form = look(screen.getByRole('heading', { name: 'Form' }))
    expect(form).toContain('h-[52px]')
    expect(form).toEqual(look(screen.getByRole('heading', { name: 'Detail' })))
  })

  it('names the spinner while saving', () => {
    render(<CancelSaveBar title="Form" onCancel={vi.fn()} onSave={vi.fn()} saving />)
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled()
  })
})

it('a fixed-height bar with the top inset on the same element uses box-content', () => {
  const root = join(process.cwd(), 'src')
  const bad: string[] = []
  for (const f of readdirSync(root, { recursive: true }) as string[]) {
    if (!f.endsWith('.tsx') || f.includes('__tests__')) continue
    for (const m of readFileSync(join(root, f), 'utf8').matchAll(/"([^"\n]*\bpt-\[env\(safe-area-inset-top\)\][^"\n]*)"/g)) {
      if (/(^|\s)h-(\d|\[\d)/.test(m[1]) && !/\bbox-content\b/.test(m[1])) bad.push(`${f}: ${m[1]}`)
    }
  }
  expect(bad).toEqual([])
})
