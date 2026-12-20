import { useRef } from 'react'
import { EditProfileModal } from '@/components'
import type { StackScreen } from '@/components/nav/PushStack'

type Field = 'level' | 'federation' | 'category' | null

/** Px from the top of the screen to the field it opens at, below its bar. */
function offsetOf(layer: HTMLElement, field: Field): number {
  const el = field ? layer.querySelector(`[data-field="${field}"]`) : null
  if (!el) return 0
  // The first field of a group opens at the group's heading: with the field
  // alone the heading was cut by the bar (iPhone check of 1.3.30, fault 35).
  const target = el.previousElementSibling ? el : el.closest('section') ?? el
  const bar = layer.querySelector<HTMLElement>('[data-form-bar]')?.offsetHeight ?? 0
  return target.getBoundingClientRect().top - layer.getBoundingClientRect().top - bar - 16
}

/**
 * Edit profile as a screen on the phone profile's PushStack, for a coach or an
 * umpire. Null while it is closed (or on desktop, where the dialog opens).
 */
export function useEditProfileScreen({ open, role, field, onClose }: {
  open: boolean
  role: 'coach' | 'umpire'
  field: Field
  onClose: () => void
}): StackScreen | null {
  // A key per opening: opened again while the last one still slides out, it
  // must be a new form, not the one that is leaving.
  const opening = useRef({ open: false, count: 0 })
  if (open && !opening.current.open) opening.current.count += 1
  opening.current.open = open
  if (!open) return null
  return {
    key: `edit-profile-${opening.current.count}`,
    depth: 1,
    back: onClose,
    openAt: (layer) => offsetOf(layer, field),
    node: <EditProfileModal isOpen presentation="screen" role={role} initialField={field} onClose={onClose} />,
  }
}
