import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/auth', () => ({ useAuthStore: (pick: (s: { profile: null }) => unknown) => pick({ profile: null }) }))

import UploadVideoModal from '@/components/media/UploadVideoModal'

const show = (kind: 'highlight' | 'full_match') => render(<UploadVideoModal isOpen kind={kind} onClose={() => {}} onUploaded={() => {}} />)

/** The limits of video-create-upload: 10 minutes for a highlight, 2 hours for a full match. */
describe('the limits a member reads before choosing a video', () => {
  it('a full match says two hours', () => {
    show('full_match')
    expect(screen.getByText('MP4, MOV or WebM. Up to 1 GB and 2 hours.')).toBeInTheDocument()
  })
  it('a highlight says ten minutes', () => {
    show('highlight')
    expect(screen.getByText('MP4, MOV or WebM. Up to 1 GB and 10 minutes.')).toBeInTheDocument()
  })
})
