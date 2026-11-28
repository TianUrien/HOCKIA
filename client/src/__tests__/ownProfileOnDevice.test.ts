import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase', () => ({
  AUTH_STORAGE_KEY: 'hockia-auth',
  supabase: {
    auth: { onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })), signOut: vi.fn(async () => ({ error: null })) },
    from: vi.fn(),
    rpc: vi.fn(async () => ({ data: null, error: null })),
    getChannels: vi.fn(() => []),
    removeAllChannels: vi.fn(),
  },
}))

import { readOwnProfile, useAuthStore } from '@/lib/auth'
import type { Profile } from '@/lib/supabase'

const KEY = 'hockia-own-profile-v1'
const me = { id: 'u1', username: 'me', role: 'player', full_name: 'Me' } as unknown as Profile

describe('own profile kept on the device (launch, 2026-11-28)', () => {
  beforeEach(() => localStorage.clear())

  it('is saved when the profile is set, and read back for the same user only', () => {
    useAuthStore.getState().setProfile(me)
    expect(readOwnProfile('u1')?.profile.id).toBe('u1')
    expect(readOwnProfile('someone-else')).toBeNull()
  })

  it('is ignored once it is older than 14 days', () => {
    localStorage.setItem(KEY, JSON.stringify({ id: 'u1', at: Date.now() - 15 * 24 * 60 * 60 * 1000, profile: me }))
    expect(readOwnProfile('u1')).toBeNull()
  })

  it('is ignored when the stored profile does not belong to the user', () => {
    localStorage.setItem(KEY, JSON.stringify({ id: 'u1', at: Date.now(), profile: { ...me, id: 'u2' } }))
    expect(readOwnProfile('u1')).toBeNull()
  })

  it('is removed on sign-out', async () => {
    useAuthStore.getState().setProfile(me)
    expect(localStorage.getItem(KEY)).not.toBeNull()
    await useAuthStore.getState().signOut()
    expect(localStorage.getItem(KEY)).toBeNull()
  })
})
