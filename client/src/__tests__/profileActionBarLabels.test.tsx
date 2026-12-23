import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ProfileActionBar } from '@/components/profile/v2/ProfileActionBar'
import enBrands from '@/locales/en/brands.json'
import enProfile from '@/locales/en/profile.json'
import enWorld from '@/locales/en/world.json'
import esBrands from '@/locales/es/brands.json'
import esProfile from '@/locales/es/profile.json'
import esWorld from '@/locales/es/world.json'

describe('ProfileActionBar labels', () => {
  it('shows the short label and keeps the full one as the accessible name', () => {
    render(<ProfileActionBar buttons={[{ key: 'a', label: 'Solicitud enviada', shortLabel: 'Enviada', tone: 'secondary' }, { key: 'b', label: 'Mensaje', tone: 'secondary' }]} />)
    expect(screen.getByRole('button', { name: 'Solicitud enviada' }).textContent).toContain('Enviada')
    expect(screen.getByRole('button', { name: 'Mensaje' }).getAttribute('aria-label')).toBeNull()
  })

  it('uses the accessible name when one is given', () => {
    render(<ProfileActionBar buttons={[{ key: 'a', label: 'Agregar conexión', shortLabel: 'Conectar', accessibleName: 'Conectar con Ana', tone: 'primary' }]} />)
    expect(screen.getByRole('button', { name: 'Conectar con Ana' }).textContent).toContain('Conectar')
  })

  // Voice control finds a button by the words on it (WCAG 2.5.3, label in name).
  it.each([
    ['en', enProfile, enWorld, enBrands],
    ['es', esProfile, esWorld, esBrands],
  ] as const)('every accessible name contains the visible words (%s)', (_lang, profile, world, brands) => {
    const player = profile.playerProfileV2.action
    const umpire = profile.umpireProfileV2.action
    const club = world.club.profile
    const invite = brands.ambassadorInvite
    const pairs: [string, string][] = [
      ...[player, umpire, club].flatMap((a): [string, string][] => [[a.addFriendShort, a.addFriendNamed], [a.requestedShort, a.requested]]),
      [player.shortlistedShort, player.shortlistedNamed],
      [invite.labelShort, invite.label],
      [invite.labelSentShort, invite.labelSent],
    ]
    for (const [visible, name] of pairs) expect(name.toLowerCase()).toContain(visible.toLowerCase())
  })
})
