import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, renderHook, screen, waitFor } from '@testing-library/react'

const rpc = vi.fn()
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }))
vi.mock('@/lib/logger', () => ({ logger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn(), info: vi.fn() } }))

import { resetBothRolesForTests, useBothRoles } from '@/hooks/useBothRoles'
import { resetRoleReadsForTests } from '@/lib/applicationRoleReads'
import { bothRolesLabel } from '@/lib/identity'
import { MemberPhotoCard } from '@/components/community/photo/MemberPhotoCard'

// Braces on purpose: a function returned from beforeEach is run as a cleanup.
beforeEach(() => { rpc.mockReset(); resetBothRolesForTests(); resetRoleReadsForTests() })

const PEOPLE = [{ id: 'p1', role: 'player' }, { id: 'c1', role: 'coach' }, { id: 'club1', role: 'club' }, { id: 'b1', role: 'brand' }]

describe('who shows two roles in a list', () => {
  it('asks only about players and coaches, once, and answers with who has a second role', async () => {
    rpc.mockResolvedValue({ data: [{ profile_id: 'c1', role: 'player' }], error: null })
    const { result, rerender } = renderHook(({ people }) => useBothRoles(people), { initialProps: { people: PEOPLE } })
    await waitFor(() => expect(result.current.has('c1')).toBe(true))
    expect(result.current.has('p1')).toBe(false)
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(rpc).toHaveBeenCalledWith('get_profile_extra_roles', { p_ids: ['c1', 'p1'] })
    // The same people again (a new array, another page of the grid): not asked twice.
    rerender({ people: [...PEOPLE] })
    rerender({ people: [...PEOPLE, { id: 'p2', role: 'player' }] })
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(2))
    expect(rpc).toHaveBeenLastCalledWith('get_profile_extra_roles', { p_ids: ['p2'] })
  })

  it('a failed read or a server without two roles leaves the list as today', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } })
    const first = renderHook(() => useBothRoles(PEOPLE))
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(1))
    expect(first.result.current.size).toBe(0)
    // A server without the function is not asked again in this visit.
    renderHook(() => useBothRoles([{ id: 'p9', role: 'player' }]))
    await new Promise((r) => setTimeout(r, 20))
    expect(rpc).toHaveBeenCalledTimes(1)
  })

  it('nobody to ask about, nothing asked', () => {
    renderHook(() => useBothRoles([{ id: 'club1', role: 'club' }]))
    expect(rpc).not.toHaveBeenCalled()
  })
})

describe('the mark on the Community card', () => {
  const member = (role: string) => ({ id: 'm', full_name: 'Sample Person', role, avatar_url: null }) as never
  it('goes under the name with the main role first, only for a person', () => {
    const { rerender } = render(<MemberPhotoCard member={member('coach')} photoUrl={null} bothRoles onOpen={() => {}} />)
    expect(screen.getByTestId('two-roles-mark').textContent).toContain(bothRolesLabel('coach'))
    rerender(<MemberPhotoCard member={member('player')} photoUrl={null} bothRoles onOpen={() => {}} />)
    expect(screen.getByTestId('two-roles-mark').textContent).toContain('Player & coach')
    rerender(<MemberPhotoCard member={member('player')} photoUrl={null} onOpen={() => {}} />)
    expect(screen.queryByTestId('two-roles-mark')).toBeNull()
    rerender(<MemberPhotoCard member={member('club')} photoUrl={null} bothRoles onOpen={() => {}} />)
    expect(screen.queryByTestId('two-roles-mark')).toBeNull()
  })
})
