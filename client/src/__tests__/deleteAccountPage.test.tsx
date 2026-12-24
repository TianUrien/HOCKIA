import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import en from '@/locales/en/site.json'
import es from '@/locales/es/site.json'

const chooseLanguage = vi.fn<(language: string) => Promise<void>>(async () => {})
vi.mock('@/i18n/saveLanguage', () => ({ chooseLanguage: (l: string) => chooseLanguage(l) }))
// The real auth store builds the database client at import, which needs the
// environment that CI's unit job does not have. The page only asks "signed in?".
const auth = vi.hoisted(() => ({ user: null as { id: string } | null }))
vi.mock('@/lib/auth', () => ({ useAuthStore: (pick: (s: { user: { id: string } | null }) => unknown) => pick(auth) }))

import DeleteAccountPage from '@/pages/DeleteAccountPage'

const renderPage = () => render(<MemoryRouter initialEntries={['/delete-account']}><DeleteAccountPage /></MemoryRouter>)

describe('/delete-account, the public page Google Play links to', () => {
  it('shows both ways to delete, with one Primary to Settings and an email with the subject filled in', () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: 'Delete your Hockia account' })).toBeInTheDocument()
    // Signed out: sign in first, then back to Settings, not Home.
    expect(screen.getByTestId('delete-account-settings')).toHaveAttribute('href', '/signin?next=%2Fsettings')
    expect(screen.getByTestId('delete-account-email')).toHaveAttribute('href', 'mailto:team@inhockia.com?subject=Delete%20my%20account')
    // The address in the text is a link too, so it can be copied or tapped.
    expect(screen.getByRole('link', { name: 'team@inhockia.com' })).toHaveAttribute('href', expect.stringContaining('mailto:team@inhockia.com'))
    expect(screen.getByText(/We never ask for a copy of an identity document/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy-policy')
  })

  it('sends a signed-in member straight to Settings', () => {
    auth.user = { id: 'u1' }
    renderPage()
    expect(screen.getByTestId('delete-account-settings')).toHaveAttribute('href', '/settings')
    auth.user = null
  })

  it('lists what is deleted and what may stay', () => {
    renderPage()
    const items = (block: Record<string, string>) => Object.entries(block).filter(([k]) => k !== 'title').map(([, v]) => v)
    const deleted = items(en.deleteAccount.deleted)
    const kept = items(en.deleteAccount.kept)
    expect(deleted).toHaveLength(4)
    expect(kept).toHaveLength(5)
    for (const item of [...deleted, ...kept]) expect(screen.getByText(item)).toBeInTheDocument()
  })

  it('offers the other language at the top, 44 high', async () => {
    renderPage()
    const button = screen.getByTestId('delete-account-language')
    expect(button).toHaveTextContent('Español')
    expect(button.className).toContain('min-h-[44px]')
    await userEvent.click(button)
    expect(chooseLanguage).toHaveBeenCalledWith('es')
  })

  it('has every text in Spanish too, with the same shape', () => {
    const shape = (o: unknown): unknown => o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, shape(v)])) : 'text'
    expect(shape(es.deleteAccount)).toEqual(shape(en.deleteAccount))
    expect(es.deleteAccount.email.subject).toBe('Eliminar mi cuenta')
    expect(es.deleteAccount.inApp.step3).toContain('ELIMINAR')
  })
})
