import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { trackDbEvent } from '@/lib/trackDbEvent'

/**
 * "Who viewed your profile" opened by a link: the daily notice (push and
 * bell), Home's cards and the club menu send `?section=viewers`, Home's brand
 * card `?viewers=1`. Notices already delivered keep their old address, so both
 * are read on arrival. The address is cleaned as it is read: closing the sheet
 * leaves the member on their profile and Back does not open it again.
 */
export function useViewersDeepLink(profileId: string | null): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(false)
  const { pathname, search, hash } = useLocation()
  const navigate = useNavigate()

  useEffect(() => {
    if (!profileId) return
    const params = new URLSearchParams(search)
    const fromHome = params.get('viewers') === '1'
    const fromSection = params.get('section') === 'viewers'
    if (!fromHome && !fromSection) return
    setOpen(true)
    trackDbEvent('profile_viewers_view', 'profile', profileId, { source: fromHome ? 'home' : 'link' })
    params.delete('viewers')
    if (fromSection) params.delete('section')
    // The notice's address carries ?tab=profile, which is this same screen.
    if (params.get('tab') === 'profile') params.delete('tab')
    navigate({ pathname, search: params.toString(), hash }, { replace: true })
  }, [profileId, pathname, search, hash, navigate])

  return [open, setOpen]
}
