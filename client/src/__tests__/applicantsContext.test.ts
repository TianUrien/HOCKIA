import { describe, expect, it, vi } from 'vitest'

// CI runs without Supabase env vars: the hook module imports the client.
vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke: vi.fn() }, auth: { refreshSession: vi.fn() } } }))

import { applicantsContextFor } from '@/hooks/useDiscover'

describe('Hockia AI applicants context (2026-11-30)', () => {
  it('is sent from an opening applicants screen and an applicant under it', () => {
    expect(applicantsContextFor('/dashboard/opportunities/abc-123/applicants')).toEqual({ applicants_context: { opportunity_id: 'abc-123' } })
    expect(applicantsContextFor('/dashboard/opportunities/abc-123/applicants/app-9')).toEqual({ applicants_context: { opportunity_id: 'abc-123' } })
  })
  it('is not sent anywhere else', () => {
    for (const p of ['/community', '/dashboard/opportunities/abc-123/edit', '/opportunities/abc-123', '/dashboard/profile']) {
      expect(applicantsContextFor(p)).toEqual({})
    }
  })
})
