/**
 * Tab switches re-mount every header and feed avatar. A photo this session
 * already showed must paint at once: no grey pulse, no opacity fade
 * (founder, 2026-12-13: "the photo loads at a different second").
 */
import { describe, it, expect, vi } from 'vitest'
import { render, fireEvent } from '@testing-library/react'
import Avatar from '@/components/Avatar'

vi.mock('@/components/ProfileImagePreviewProvider', () => ({
  useProfileImagePreview: () => ({ openPreview: vi.fn() }),
}))

const SRC = 'https://x.supabase.co/storage/v1/object/public/avatars/p1/remount.jpg'

describe('Avatar on re-mount', () => {
  it('fades in the first time, then paints at once', () => {
    const first = render(<Avatar src={SRC} role="player" />)
    const img1 = first.container.querySelector('img') as HTMLImageElement
    expect(img1.className).toContain('opacity-0')
    expect(first.container.querySelector('.animate-pulse')).not.toBeNull()
    fireEvent.load(img1)
    expect(img1.className).toContain('opacity-100')
    first.unmount()

    const second = render(<Avatar src={SRC} role="player" />)
    const img2 = second.container.querySelector('img') as HTMLImageElement
    expect(img2.className).toContain('opacity-100')
    expect(img2.className).not.toContain('transition-opacity')
    expect(second.container.querySelector('.animate-pulse')).toBeNull()
  })

  it('still fades in a photo it has not shown', () => {
    const { container } = render(<Avatar src={`${SRC}?other`} role="player" />)
    expect((container.querySelector('img') as HTMLImageElement).className).toContain('opacity-0')
  })
})
