import { expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import ConfirmActionModal from '@/components/ConfirmActionModal'

// Inside a sheet "fixed" is measured from the sheet: the box came out cut (iPhone review 2026-12-20).
it('opens at the root of the page, over a sheet', () => {
  const { container } = render(<div style={{ transform: 'translateY(0)' }}><ConfirmActionModal isOpen onConfirm={() => {}} onClose={() => {}} title="Delete comment?" confirmLabel="Delete" /></div>)
  const layer = screen.getByRole('dialog').parentElement!
  expect(container.contains(layer)).toBe(false)
  expect(layer.parentElement).toBe(document.body)
  expect(layer.className).toContain('z-[10000]')
})
