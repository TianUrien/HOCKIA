import { expect, it, vi } from 'vitest'
const rpc = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase', () => ({ supabase: { rpc } }))
const extract = vi.hoisted(() => vi.fn())
vi.mock('@/lib/crestColor', () => ({ extractCrestColors: extract }))
import { assignLeague, crestNoticeWritten, keepCrestColours, reviewClaims, saveCrestColours, setClubsApart } from '@/features/admin/api/clubsApi'

it('an answer of nothing, zero or false is an answer, not a failure', async () => {
  rpc.mockResolvedValue({ data: null, error: null })
  await expect(setClubsApart('a', 'b', true)).resolves.toBeNull()
  await expect(saveCrestColours({ kind: 'world_club', id: 'a', crest_url: 'x' }, { color: '#111111', palette: {} } as never)).resolves.toBeNull()
  rpc.mockResolvedValue({ data: 0, error: null })
  await expect(reviewClaims(['a'])).resolves.toBe(0); await expect(assignLeague(1, true, false, ['a'])).resolves.toBe(0)
  rpc.mockResolvedValue({ data: false, error: null })
  await expect(crestNoticeWritten('a')).resolves.toBe(false)
})

it('keeps the colours of a crest for the club and the account, and never fails the save', async () => {
  const file = new File(['x'], 'x.png'); rpc.mockReset().mockResolvedValue({ data: null, error: null })
  extract.mockResolvedValueOnce({ color: '#111111', palette: {} })
  await keepCrestColours('c', 'o', 'u', file)
  expect(rpc.mock.calls.map((c) => c[0])).toEqual(['admin_set_world_club_crest_colors', 'admin_set_crest_colors'])
  expect(rpc.mock.calls[1][1]).toMatchObject({ p_profile_id: 'o', p_crest_url: 'u' })
  extract.mockRejectedValueOnce(new Error('no image')); await expect(keepCrestColours('c', null, 'u', file)).resolves.toBeUndefined()
})
