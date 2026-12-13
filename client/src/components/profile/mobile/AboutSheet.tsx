import { holdInView } from '@/lib/holdInView'
import { useEffect, useRef, useState } from 'react'
import { BottomSheet } from '@/components/ui/BottomSheet'
import { buttonClassName } from '@/components/ui/buttonClasses'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/lib/auth'
import { logger } from '@/lib/logger'
import { invalidateProfile } from '@/lib/profile'
import { hapticSuccess } from '@/lib/haptics'
import { useProfileEditT } from '@/i18n/ns/profileEdit'
import { BIO_MAX, aboutDrafts } from '@/lib/aboutDraft'

interface AboutSheetProps {
  open: boolean
  onClose: () => void
  /** Runs after a successful save, once the sheet is closing. */
  onSaved?: () => void
}

/**
 * The About (bio) editor as a sheet over the member's own profile: "Write a
 * short bio" and About "Edit" open it in place, so the member never leaves
 * the profile (founder's recording 2026-12-13: the round trip through Edit
 * profile flashed a blank frame and left them on another screen).
 */
export function AboutSheet({ open, onClose, onSaved }: AboutSheetProps) {
  const t = useProfileEditT()
  const { user, profile, refreshProfile } = useAuthStore()
  const saved = profile?.bio ?? ''
  const [text, setText] = useState(saved)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const boxRef = useRef<HTMLTextAreaElement>(null)

  // Each open starts from the kept draft, or the saved bio.
  useEffect(() => {
    if (!open || !user) return
    setText(aboutDrafts.get(user.id) ?? saved)
    setError(null)
    // The cursor goes to the end, after the text already there.
    requestAnimationFrame(() => {
      const box = boxRef.current
      if (box) box.setSelectionRange(box.value.length, box.value.length)
    })
    // Only on open: later bio changes come from this sheet's own save.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, user?.id])

  if (!user) return null

  const changed = text.trim() !== saved.trim()

  const close = () => {
    if (saving) return
    if (changed) aboutDrafts.set(user.id, text)
    else aboutDrafts.clear(user.id)
    onClose()
  }

  const save = async () => {
    const bio = text.trim()
    if (bio.length > BIO_MAX) { setError(t('mobileEdit.errors.bioTooLong', { max: BIO_MAX })); return }
    setSaving(true)
    setError(null)
    try {
      const { error: updateError } = await supabase.from('profiles').update({ bio: bio || null } as never).eq('id', user.id)
      if (updateError) throw updateError
      aboutDrafts.clear(user.id)
      // Keep About where the member left it (simulator, 2026-12-13): About ends
      // the profile, and the bio is shorter than the empty "Write a short bio"
      // card, so the page got shorter and WebKit clamped the scroll 44 pt.
      // Hold its height (it may still grow), and follow any re-layout above it
      // (the next-step card changes once a bio exists).
      const about = document.getElementById('about')
      if (about instanceof HTMLElement) {
        // flow-root keeps the empty card's bottom margin inside the section,
        // so the held height counts it (it leaked 8 pt otherwise).
        about.style.display = 'flow-root'
        about.style.minHeight = `${about.offsetHeight}px`
      }
      holdInView(about)
      invalidateProfile({ userId: user.id, reason: 'edit-profile-field' })
      void hapticSuccess()
      onClose()
      onSaved?.()
      await refreshProfile()
    } catch (err) {
      logger.error('[AboutSheet] save failed', err)
      setError(t('mobileEdit.errors.saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  const left = BIO_MAX - text.length

  return (
    <BottomSheet open={open} onClose={close} ariaLabel={t('mobileEdit.titles.about')}>
      <div className="px-5 pb-3 pt-1" data-testid="about-sheet">
        <h2 className="text-title text-ink-1">{t('mobileEdit.titles.about')}</h2>
        <div className="mt-3 flex flex-col gap-4">
          <textarea
            ref={boxRef}
            autoFocus
            value={text}
            maxLength={BIO_MAX}
            rows={7}
            onChange={(e) => setText(e.target.value)}
            aria-label={t('mobileEdit.titles.about')}
            data-testid="about-sheet-text"
            className="w-full rounded-[12px] bg-surface-muted p-3.5 text-[16px] leading-[22px] text-ink-1 placeholder:text-ink-3 focus:bg-white focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-hockia-primary"
            placeholder={t('mobileEdit.sheet.aboutPlaceholder')}
          />
          {left <= 50 && <p className="text-right text-caption text-ink-3">{left}</p>}
          {error && <p role="alert" className="text-secondary text-red-600">{error}</p>}
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving || !changed}
            data-testid="about-sheet-save"
            className={buttonClassName({ variant: 'primary', size: 'large', radius: 'rounded-full', block: true })}
          >
            {saving ? t('mobileEdit.screen.saving') : t('mobileEdit.screen.save')}
          </button>
        </div>
      </div>
    </BottomSheet>
  )
}
