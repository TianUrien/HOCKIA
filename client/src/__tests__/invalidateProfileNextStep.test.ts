import { beforeEach, describe, expect, it, vi } from 'vitest'

const fetchProfile = vi.fn().mockResolvedValue(undefined)
vi.mock('@/lib/auth', () => ({ useAuthStore: { getState: () => ({ user: { id: 'me' }, fetchProfile }) } }))
vi.mock('@/lib/logger', () => ({ logger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn(), info: vi.fn() } }))

import { invalidateProfile } from '@/lib/profile'
import { queryClient } from '@/lib/queryClient'

// iPhone check of 1.3.30, fault 23: "Write a short bio" stayed on the member's
// own profile after the bio was saved, because the next step is kept a minute.
describe('invalidateProfile', () => {
  beforeEach(() => { queryClient.clear(); fetchProfile.mockClear() })

  it('reads the next step again for every role profile, shown or not', async () => {
    const read = vi.fn().mockResolvedValue({ pct: 40, parts: [] })
    await queryClient.fetchQuery({ queryKey: ['profile-completeness', 'me'], queryFn: read, staleTime: 60_000 })
    await queryClient.fetchQuery({ queryKey: ['profile-completeness', 'me', 40], queryFn: read, staleTime: 60_000 })
    expect(read).toHaveBeenCalledTimes(2)

    await invalidateProfile({ userId: 'me', reason: 'edit-profile-field' })
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(4))
    expect(fetchProfile).toHaveBeenCalledWith('me', { force: true })
  })

  it('leaves other cached reads alone', async () => {
    const other = vi.fn().mockResolvedValue(1)
    await queryClient.fetchQuery({ queryKey: ['weekly-visibility'], queryFn: other, staleTime: 60_000 })
    await invalidateProfile({ userId: 'me' })
    expect(other).toHaveBeenCalledTimes(1)
  })
})
