import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { WorldClub } from '@/features/admin/types'

const api = vi.hoisted(() => ({
  getAllCountries: vi.fn(), getWorldProvinces: vi.fn(), getWorldLeagues: vi.fn(), createWorldClub: vi.fn(), updateWorldClub: vi.fn(), deleteReplacedCrest: vi.fn(), crestInUse: vi.fn(),
}))
vi.mock('@/features/admin/api/adminApi', () => api)
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
import { EditWorldClubModal } from '@/features/admin/components/EditWorldClubModal'

const club = {
  id: 'c1', club_id: 'club_one', club_name: 'Club One', country_id: 1, province_id: 9, province_name: 'Victoria',
  men_league_id: 11, men_league_name: 'Premier League', women_league_id: 12, women_league_name: 'Vic League 1',
  avatar_url: null, is_claimed: true, created_at: '2026-01-01', updated_at: '2026-01-01',
} as unknown as WorldClub
const show = () => render(<EditWorldClubModal isOpen onClose={vi.fn()} onSaved={vi.fn()} club={club} />)
const save = () => fireEvent.click(screen.getByRole('button', { name: /save/i }))
const saved = () => api.updateWorldClub.mock.calls[0][1]

describe('the club editor keeps what the club has', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.getAllCountries.mockResolvedValue([{ id: 1, name: 'Australia', flag_emoji: '' }, { id: 2, name: 'Ireland', flag_emoji: '' }])
    api.getWorldProvinces.mockImplementation(async (c: number) => (c === 1 ? [{ id: 8, name: 'Western Australia' }, { id: 9, name: 'Victoria' }] : []))
    api.getWorldLeagues.mockImplementation(async (_c: number, p: number | null) => (p === 9 ? [{ id: 11, name: 'Premier League', tier: 1 }, { id: 12, name: 'Vic League 1', tier: 2 }] : []))
    api.updateWorldClub.mockResolvedValue({})
  })

  it('opened and saved, the region and both leagues are the same', async () => {
    show()
    expect(await screen.findByLabelText(/Region/)).toHaveValue('9')
    expect(await screen.findByLabelText(/Women's League/)).toHaveValue('12')
    expect(screen.getByLabelText(/^Men's League/)).toHaveValue('11')
    save()
    await waitFor(() => expect(api.updateWorldClub).toHaveBeenCalled())
    expect(saved()).toMatchObject({ country_id: 1, province_id: 9, men_league_id: 11, women_league_id: 12 })
  })

  it('when the lists do not load, it still shows and saves them', async () => {
    api.getWorldProvinces.mockRejectedValue(new Error('offline'))
    api.getWorldLeagues.mockRejectedValue(new Error('offline'))
    show()
    expect(await screen.findByRole('option', { name: 'Victoria' })).toBeInTheDocument()
    expect(await screen.findByRole('option', { name: 'Vic League 1' })).toBeInTheDocument()
    save()
    await waitFor(() => expect(api.updateWorldClub).toHaveBeenCalled())
    expect(saved()).toMatchObject({ province_id: 9, men_league_id: 11, women_league_id: 12 })
  })

  it('another region clears the leagues, another country clears both', async () => {
    show()
    fireEvent.change(await screen.findByLabelText(/Region/), { target: { value: '8' } })
    await screen.findAllByText('No leagues available for this location')
    save()
    await waitFor(() => expect(api.updateWorldClub).toHaveBeenCalled())
    expect(saved()).toMatchObject({ province_id: 8, men_league_id: null, women_league_id: null })
    api.updateWorldClub.mockClear()
    fireEvent.change(screen.getByLabelText(/Country/), { target: { value: '2' } })
    await screen.findByText(/doesn't have regions/)
    await waitFor(() => expect(screen.getByRole('button', { name: /save/i })).toBeEnabled())
    save()
    await waitFor(() => expect(api.updateWorldClub).toHaveBeenCalled())
    expect(saved()).toMatchObject({ country_id: 2, province_id: null, men_league_id: null, women_league_id: null })
  })

  describe('the crest that is replaced', () => {
    const crest = 'https://x.supabase.co/storage/v1/object/public/world-club-logos/c1/1.png'
    const open = () => render(<EditWorldClubModal isOpen onClose={vi.fn()} onSaved={vi.fn()} club={{ ...club, avatar_url: crest } as WorldClub} />)
    const choice = () => screen.queryByRole('checkbox', { name: /Borrar ahora el archivo/ })

    it('keeps its file unless the admin asks', async () => {
      open()
      expect(choice()).toBeNull()
      fireEvent.click(await screen.findByRole('button', { name: /Remove/ }))
      expect(choice()).not.toBeChecked()
      save()
      await waitFor(() => expect(saved()).toMatchObject({ avatar_url: null }))
      expect(api.deleteReplacedCrest).not.toHaveBeenCalled()
    })

    it('is deleted when asked, after saving, and a failure is said', async () => {
      api.crestInUse.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
      api.deleteReplacedCrest.mockResolvedValue(false)
      open()
      fireEvent.click(await screen.findByRole('button', { name: /Remove/ }))
      fireEvent.click(choice()!)
      save()
      expect(await screen.findByText(/el archivo del escudo anterior no se borró/)).toBeInTheDocument()
      expect(api.deleteReplacedCrest).toHaveBeenCalledWith(crest)
      expect(api.crestInUse).toHaveBeenCalledWith(crest, 'c1')
      // Asked before saving: saving already changes the account's photo.
      expect(api.crestInUse.mock.invocationCallOrder[0]).toBeLessThan(api.updateWorldClub.mock.invocationCallOrder[0])
      save()
      expect(await screen.findByText(/una cuenta lo usaba como foto/)).toBeInTheDocument()
      expect(api.deleteReplacedCrest).toHaveBeenCalledTimes(1)
    })
  })
})
