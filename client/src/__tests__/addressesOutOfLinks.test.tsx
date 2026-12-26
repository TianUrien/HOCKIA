import { readFileSync } from 'node:fs'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { sanitizePath, sanitizeUrl } from '@/lib/analyticsSanitizers'
import { scrubBreadcrumb, scrubUrl } from '@/lib/sentryScrub'
import JuniorsWaitlistPage from '@/pages/JuniorsWaitlistPage'
import VerifyEmail from '@/pages/VerifyEmail'

vi.mock('@/lib/supabase', () => ({ SUPABASE_URL: 'https://supabase.test', supabase: { auth: {} } }))
vi.mock('@/components/ResendVerificationButton', () => ({ default: ({ email }: { email: string }) => <button>resend to {email}</button> }))

const ADDRESS = 'person+a@test.com'
const encoded = encodeURIComponent(btoa(ADDRESS))

describe('an email address never travels in one of our links', () => {
  afterEach(() => { window.history.replaceState(null, '', '/'); localStorage.clear() })

  it('analytics and Sentry get the page without it, in the real shape of both links', () => {
    for (const link of [`/juniors-waitlist?e=${encoded}`, `/juniors-waitlist#e=${encoded}`]) {
      expect(sanitizePath(link)).toBe('/juniors-waitlist')
      expect(sanitizeUrl(`https://inhockia.com${link}`)).toBe('https://inhockia.com/juniors-waitlist')
      expect(scrubUrl(`https://inhockia.com${link}`)).toBe('https://inhockia.com/juniors-waitlist')
    }
    expect(sanitizePath(`/verify-email?email=${encodeURIComponent(ADDRESS)}&reason=unverified_signin`)).toBe('/verify-email?reason=unverified_signin')
    const crumb = scrubBreadcrumb({ category: 'navigation', data: { pathname: '/juniors-waitlist', search: `?e=${encoded}&utm_source=x` } })
    expect(JSON.stringify(crumb)).not.toContain(encoded)
    expect(crumb.data?.search).toBe('?utm_source')
  })

  it.each([['the old link', '?utm_source=x&e='], ['the new link', '?utm_source=x#e=']])('%s fills the field and leaves the address bar', (_name, start) => {
    window.history.replaceState({ idx: 3 }, '', `/juniors-waitlist${start}${encoded}`)
    render(<JuniorsWaitlistPage />)
    expect(screen.getByLabelText('Email')).toHaveValue(ADDRESS)
    expect(window.location.href).toMatch(/\/juniors-waitlist\?utm_source=x$/)
    expect(window.history.state).toEqual({ idx: 3 })
  })

  it('a link without an address, or with a broken one, leaves the field empty', () => {
    window.history.replaceState(null, '', '/juniors-waitlist#e=%%%')
    render(<JuniorsWaitlistPage />)
    expect(screen.getByLabelText('Email')).toHaveValue('')
  })

  it('verify email reads the address from the sign-in page, and still from an older link', () => {
    const show = (entry: Parameters<typeof MemoryRouter>[0]['initialEntries']) => render(<MemoryRouter initialEntries={entry}><VerifyEmail /></MemoryRouter>)
    const view = show([{ pathname: '/verify-email', search: '?reason=unverified_signin', state: { email: ADDRESS } }])
    expect(screen.getAllByText(new RegExp(ADDRESS.replace('+', '\\+'))).length).toBeGreaterThan(0)
    view.unmount()
    show([`/verify-email?email=${encodeURIComponent(ADDRESS)}&reason=unverified_signin`])
    expect(screen.getAllByText(new RegExp(ADDRESS.replace('+', '\\+'))).length).toBeGreaterThan(0)
  })

  it('the email and the sign-in page build no address into a page address', () => {
    const email = readFileSync('../supabase/functions/notify-age-gate/index.ts', 'utf8')
    expect(email.match(/juniors-waitlist#e=/g)).toHaveLength(2)
    expect(email).not.toMatch(/juniors-waitlist\?/)
    expect(readFileSync('src/pages/AuthScreen.tsx', 'utf8')).not.toMatch(/[?&]email=/)
  })
})
