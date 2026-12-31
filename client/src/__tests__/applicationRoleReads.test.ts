import { beforeEach, describe, expect, it, vi } from 'vitest'

const rpc = vi.fn()
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }))
vi.mock('@/lib/logger', () => ({ logger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn(), info: vi.fn() } }))

import { readApplicationRoles, readExtraRoles, resetRoleReadsForTests } from '@/lib/applicationRoleReads'

const ROW = { application_id: 'a1', applied_as: 'player', is_live: true, facts: { role: 'player' } }
// Braces on purpose: a function returned from beforeEach is run as a cleanup.
beforeEach(() => { rpc.mockReset(); resetRoleReadsForTests() })

describe('the role an application was sent with: a failed read is not "no second role"', () => {
  it('returns the rows, and nothing is asked for no applications', async () => {
    rpc.mockResolvedValue({ data: [ROW], error: null })
    expect(await readApplicationRoles(['a1'])).toEqual([ROW])
    expect(rpc).toHaveBeenCalledWith('get_application_role_facts', { p_application_ids: ['a1'] })
    rpc.mockClear()
    expect(await readApplicationRoles([])).toEqual([])
    expect(rpc).not.toHaveBeenCalled()
  })

  it('empty is empty', async () => {
    rpc.mockResolvedValue({ data: [], error: null })
    expect(await readApplicationRoles(['a1'])).toEqual([])
    expect(rpc).toHaveBeenCalledTimes(1)
  })

  it('tries once more after a failure and gives the rows of the second try', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: '57014', message: 'timeout' } }).mockResolvedValueOnce({ data: [ROW], error: null })
    expect(await readApplicationRoles(['a1'])).toEqual([ROW])
    expect(rpc).toHaveBeenCalledTimes(2)
  })

  it('throws after the second failure, so the screen says it could not load', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '57014', message: 'timeout' } })
    await expect(readApplicationRoles(['a1'])).rejects.toThrow(/get_application_role_facts/)
    expect(rpc).toHaveBeenCalledTimes(2)
  })

  it('a request that never reaches the server is a failure too', async () => {
    rpc.mockImplementation(() => Promise.reject(new Error('network')))
    await expect(readApplicationRoles(['a1'])).rejects.toThrow('network')
    expect(rpc).toHaveBeenCalledTimes(2)
  })

  it('a server without the function knows no second roles: empty, no retry', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } })
    expect(await readApplicationRoles(['a1'])).toEqual([])
    expect(rpc).toHaveBeenCalledTimes(1)
    // And it is not asked again in this visit.
    expect(await readApplicationRoles(['a2'])).toEqual([])
    expect(rpc).toHaveBeenCalledTimes(1)
  })

  it('asks in groups of 200', async () => {
    rpc.mockResolvedValue({ data: [], error: null })
    await readApplicationRoles(Array.from({ length: 450 }, (_, i) => `a${i}`))
    expect(rpc.mock.calls.map(([, arg]) => (arg as { p_application_ids: string[] }).p_application_ids.length)).toEqual([200, 200, 50])
  })
})

describe('the second role of a person: only the mark and the tile depend on it', () => {
  it('fails in silence and asks each person once', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '57014', message: 'timeout' } })
    expect(await readExtraRoles(['p1', 'p1', 'p2'])).toEqual([])
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(rpc).toHaveBeenCalledWith('get_profile_extra_roles', { p_ids: ['p1', 'p2'] })
  })
})
