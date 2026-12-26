import { expect, it, vi } from 'vitest'
const rpc = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase', () => ({ supabase: { rpc } }))
import { assignLeague, crestNoticeWritten, reviewClaims, saveCrestColours, setClubsApart } from '@/features/admin/api/clubsApi'

it('an answer of nothing, zero or false is an answer, not a failure', async () => {
  rpc.mockResolvedValue({ data: null, error: null })
  await expect(setClubsApart('a', 'b', true)).resolves.toBeNull()
  await expect(saveCrestColours({ kind: 'world_club', id: 'a', crest_url: 'x' }, { color: '#111111', palette: {} } as never)).resolves.toBeNull()
  rpc.mockResolvedValue({ data: 0, error: null })
  await expect(reviewClaims(['a'])).resolves.toBe(0); await expect(assignLeague(1, true, false, ['a'])).resolves.toBe(0)
  rpc.mockResolvedValue({ data: false, error: null })
  await expect(crestNoticeWritten('a')).resolves.toBe(false)
})
