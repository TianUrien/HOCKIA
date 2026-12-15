import type { ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useProfileEditT } from '@/i18n/ns/profileEdit'

/**
 * Pieces shared by the D2 owner screens (Figma D2.3 Passports & permits,
 * D2.4 Open to play): the Cancel · title · Save bar, grey grouped cards with
 * hairline dividers, and the small uppercase section labels.
 */
export function CancelSaveBar({ title, onCancel, onSave, saving, saveDisabled }: {
  title: string
  onCancel: () => void
  onSave: () => void
  saving?: boolean
  saveDisabled?: boolean
}) {
  const t = useProfileEditT()
  return (
    <div className="sticky top-0 z-20 bg-white pt-[env(safe-area-inset-top)]">
      {/* Same height and title style as DetailNavBar, so titles sit level from screen to screen. */}
      <div className="relative flex h-[52px] items-center justify-between px-4">
        <button type="button" onClick={onCancel} className="h-11 min-w-11 text-left text-body text-hockia-primary">{t('mobileForm.cancel')}</button>
        <h1 className="pointer-events-none absolute inset-x-[88px] truncate text-center font-display text-[17px] font-bold leading-[21px] tracking-[-0.02em] text-ink-1">{title}</h1>
        {/* "Guardando…" would run into a centred title: a spinner keeps the width. */}
        <button type="button" onClick={onSave} disabled={saving || saveDisabled} aria-label={saving ? t('mobileForm.saving') : undefined} className={cn('flex h-11 min-w-11 items-center justify-end text-body font-semibold text-hockia-primary', saveDisabled && !saving && 'opacity-40')}>
          {saving ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : t('mobileForm.save')}
        </button>
      </div>
    </div>
  )
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return <p className="text-caption font-semibold uppercase tracking-[0.04em] text-ink-2">{children}</p>
}

export function GroupCard({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('flex flex-col divide-y divide-line overflow-hidden rounded-card bg-surface-grouped px-4', className)}>{children}</div>
}
