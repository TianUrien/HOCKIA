import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import NativeVideosSection from '@/components/media/NativeVideosSection'
import { neverArrived } from '@/lib/unfinishedVideo'

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString()
const video = (title: string, status: string, hours: number) => ({
  id: title, title, status, description: null, visibility: 'public', playback_id: null, thumbnail_url: null, duration_seconds: null, created_at: hoursAgo(hours),
})
const rows = vi.hoisted(() => ({ value: [] as unknown[] }))
vi.mock('@/lib/supabase', () => {
  const builder: Record<string, unknown> = {}
  for (const name of ['select', 'eq', 'in', 'order']) builder[name] = () => builder
  builder.then = (resolve: (r: unknown) => unknown) => resolve({ data: rows.value, error: null })
  return { supabase: { from: () => builder, functions: { invoke: vi.fn() } } }
})
vi.mock('@/components/media/NativeVideoPlayer', () => ({ default: () => <div data-testid="player" /> }))
vi.mock('@/components/media/UploadVideoModal', () => ({ default: () => null }))

describe('a video whose file never arrived', () => {
  it('is only one still waiting two hours after the longest link', () => {
    expect(neverArrived(video('a', 'pending_upload', 8.1))).toBe(true)
    expect(neverArrived(video('a', 'pending_upload', 7.9))).toBe(false)
    for (const status of ['uploaded', 'processing', 'ready', 'errored', 'removed']) expect(neverArrived(video('a', status, 900)), status).toBe(false)
    expect(neverArrived({ status: 'pending_upload', created_at: null })).toBe(false)
    expect(neverArrived({ status: null, created_at: hoursAgo(900) })).toBe(false)
  })

  it('does not stay as "Processing" in the list of its owner', async () => {
    rows.value = [video('Old one', 'pending_upload', 30), video('Going now', 'pending_upload', 1), video('Being prepared', 'processing', 30), video('Failed', 'errored', 30)]
    render(<NativeVideosSection playerUserId="p" readOnly={false} />)
    expect(await screen.findByText('Going now')).toBeInTheDocument()
    expect(screen.getByText('Being prepared')).toBeInTheDocument()
    expect(screen.getByText('Failed')).toBeInTheDocument()
    expect(screen.queryByText('Old one')).toBeNull()
  })

  it('leaves the empty state when it was the only one', async () => {
    rows.value = [video('Old one', 'pending_upload', 30)]
    render(<NativeVideosSection playerUserId="p" readOnly={false} />)
    expect(await screen.findByText("Add your highlight reel")).toBeInTheDocument()
    expect(screen.queryByText('Old one')).toBeNull()
  })
})
