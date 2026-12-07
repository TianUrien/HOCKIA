import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

const recover = vi.hoisted(() => vi.fn().mockResolvedValue(false))
vi.mock('@/lib/swUpdate', () => ({ recoverFromStaleChunk: recover }))
vi.mock('@sentry/react', () => ({ captureException: vi.fn() }))
// The help line reads the signed-in member (Supabase client): not under test.
vi.mock('@/components/HockiaHelpLine', () => ({ HockiaHelpLine: () => null }))

import { ErrorBoundary } from '@/components/ErrorBoundary'

function Boom({ message }: { message: string }): never {
  throw new Error(message)
}

// A page file replaced by a newer release reached a route's own fallback,
// whose Reload button brought back the same old build (JAVASCRIPT-REACT-CV).
describe('ErrorBoundary and a page file replaced by a release', () => {
  afterEach(() => { recover.mockClear() })

  it('shows the update screen instead of the route fallback, and starts waiting for the new version', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(
      <ErrorBoundary fallback={<p>Something went wrong</p>}>
        <Boom message="Failed to fetch dynamically imported module: https://inhockia.com/assets/MessagesPage-abc.js" />
      </ErrorBoundary>,
    )
    expect(screen.getByText('Hockia has just been updated')).toBeInTheDocument()
    expect(screen.queryByText('Something went wrong')).not.toBeInTheDocument()
    expect(recover).toHaveBeenCalledWith(expect.objectContaining({ requireUpdate: true }))
  })

  it('keeps the route fallback for any other error and does not touch the service worker', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(
      <ErrorBoundary fallback={<p>Something went wrong</p>}>
        <Boom message="Cannot read properties of undefined" />
      </ErrorBoundary>,
    )
    expect(screen.getByText('Something went wrong')).toBeInTheDocument()
    expect(recover).not.toHaveBeenCalled()
  })
})
