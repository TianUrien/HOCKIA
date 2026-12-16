import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ProfileActionBar } from '@/components/profile/v2/ProfileActionBar'

describe('ProfileActionBar labels', () => {
  it('shows the short label and keeps the full one as the accessible name', () => {
    render(<ProfileActionBar buttons={[{ key: 'a', label: 'Agregar conexión', shortLabel: 'Conectar', tone: 'primary' }, { key: 'b', label: 'Mensaje', tone: 'secondary' }]} />)
    expect(screen.getByRole('button', { name: 'Agregar conexión' }).textContent).toContain('Conectar')
    expect(screen.getByRole('button', { name: 'Mensaje' }).getAttribute('aria-label')).toBeNull()
  })
})
