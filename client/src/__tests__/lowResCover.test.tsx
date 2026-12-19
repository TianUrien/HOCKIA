/**
 * Batch C (2026-10-21): covers narrower than 600 px fall back to the
 * crest-gradient cover; a club without a crest gets the violet initials tile.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { MIN_COVER_WIDTH, isLowResCover } from '@/lib/coverQuality'
import { CrestTile, RoleCover } from '@/components/opportunities/RoleCover'

describe('isLowResCover', () => {
  it('flags only measured widths under 600', () => {
    expect(MIN_COVER_WIDTH).toBe(600)
    expect(isLowResCover(599)).toBe(true)
    expect(isLowResCover(600)).toBe(false)
    expect(isLowResCover(0)).toBe(false)
    expect(isLowResCover(null)).toBe(false)
  })
})

describe('RoleCover', () => {
  const loadWith = (img: HTMLImageElement, width: number) => {
    Object.defineProperty(img, 'naturalWidth', { value: width, configurable: true })
    fireEvent.load(img)
  }

  it('keeps a photo that is wide enough', () => {
    const { container } = render(<RoleCover coverUrl="https://x.test/big.jpg" palette={null} />)
    loadWith(container.querySelector('img') as HTMLImageElement, 1200)
    expect(screen.getByTestId('role-cover').getAttribute('data-cover')).toBe('photo')
  })

  it('falls back to the generated cover for a photo under 600 px', () => {
    const { container } = render(<RoleCover coverUrl="https://x.test/small.jpg" crestUrl="https://x.test/crest.png" palette={null} />)
    loadWith(container.querySelector('img') as HTMLImageElement, 320)
    expect(screen.getByTestId('role-cover').getAttribute('data-cover')).not.toBe('photo')
    expect(container.querySelector('img')).toBeNull()
  })

  it('keeps a small photo of a person: avatars were stored at 512 px', () => {
    const { container } = render(<RoleCover coverUrl="https://x.test/person.jpg" palette={null} keepSmallPhoto />)
    loadWith(container.querySelector('img') as HTMLImageElement, 512)
    expect(screen.getByTestId('role-cover').getAttribute('data-cover')).toBe('photo')
    expect(container.querySelector('img')).not.toBeNull()
  })

  it('shows the fallback when the photo is missing or fails to load', () => {
    const fallback = <span data-testid="person-fallback" />
    const { container, rerender } = render(<RoleCover coverUrl="https://x.test/gone.jpg" palette={null} keepSmallPhoto photoFallback={fallback} />)
    expect(screen.queryByTestId('person-fallback')).toBeNull()
    fireEvent.error(container.querySelector('img') as HTMLImageElement)
    expect(container.querySelector('img')).toBeNull()
    expect(screen.getByTestId('person-fallback')).toBeInTheDocument()
    // The next person starts clean.
    rerender(<RoleCover coverUrl="https://x.test/next.jpg" palette={null} keepSmallPhoto photoFallback={fallback} />)
    expect(container.querySelector('img')).not.toBeNull()
    expect(screen.queryByTestId('person-fallback')).toBeNull()
    rerender(<RoleCover coverUrl={null} palette={null} keepSmallPhoto photoFallback={fallback} />)
    expect(screen.getByTestId('person-fallback')).toBeInTheDocument()
  })

  it('the applicant page opts in to both', () => {
    const source = readFileSync(resolve(__dirname, '../components/club/ApplicantReviewScreen.tsx'), 'utf8')
    const hero = source.slice(source.indexOf('<RoleCover'), source.indexOf('height: HERO_HEIGHT'))
    expect(hero).toContain('coverUrl={p.avatar_url}')
    expect(hero).toContain('keepSmallPhoto')
    expect(hero).toContain('photoFallback={')
  })
})

describe('CrestTile without a crest', () => {
  it('is the club Avatar / Placeholder (shield on the club gradient), never initials', () => {
    render(<CrestTile src={null} name="[QA] Club Test" size={48} radius={14} />)
    expect(screen.getByTestId('role-placeholder').getAttribute('data-role')).toBe('club')
    expect(screen.getByTestId('role-placeholder-icon')).toBeInTheDocument()
    expect(screen.queryByText('CT')).not.toBeInTheDocument()
  })
})
