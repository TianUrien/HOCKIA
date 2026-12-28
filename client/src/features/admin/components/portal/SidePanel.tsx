/** A panel from the right; on a phone it fills the screen. Escape and a tap outside ask to close. */
import { useContext, useEffect, useId, useRef, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useBodyScrollLock } from '@/hooks/useBodyScrollLock'
import { PortalAccent } from '../../lib/portalAccent'
import { isTopFocusTrap, useFocusTrap } from '@/hooks/useFocusTrap'

export function SidePanel({ title, onClose, busy = false, footer, testId, children }: { title: string; onClose: () => void; /** Working: it cannot be closed. */ busy?: boolean; footer?: ReactNode; testId?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const accent = useContext(PortalAccent)
  useFocusTrap({ containerRef: ref, isActive: true, initialFocusRef: ref })
  useBodyScrollLock(true)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy && isTopFocusTrap(ref.current)) onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose, busy])
  return createPortal(
    <div className="fixed inset-0 z-[80] flex justify-end bg-black/35" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose() }}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId} style={{ '--portal-accent': accent } as CSSProperties} data-testid={testId} className="flex h-full w-full flex-col bg-white text-[#17171C] outline-none sm:max-w-[600px] sm:rounded-l-[28px]">
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6 pt-6 sm:px-8">
          <div className="flex items-start gap-3">
            <h2 id={titleId} className="min-w-0 flex-1 break-words text-[25px] font-bold leading-tight tracking-[-0.02em]">{title}</h2>
            <button type="button" onClick={onClose} disabled={busy} aria-label="Cerrar" className="-mr-2 -mt-1.5 flex h-11 w-11 flex-none items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--portal-accent)]">
              <svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
            </button>
          </div>
          {children}
        </div>
        {footer && <div className="border-t border-[#ECECF1] px-5 pb-[max(16px,env(safe-area-inset-bottom))] pt-4 sm:px-8">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}
