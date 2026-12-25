/**
 * New admin portal: the frame every decision sheet shares. The title and the
 * close button stay on top, the action stays at the bottom, and a thin line
 * shows above the action while there is more to read under it.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { BottomSheet } from '@/components/ui/BottomSheet'

interface Props { open: boolean; title: string; busy?: boolean; onClose: () => void; children: ReactNode; footer?: ReactNode }

export function PortalSheet({ open, title, busy = false, onClose, children, footer }: Props) {
  const endRef = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState(false)
  const hasFooter = Boolean(footer)

  useEffect(() => {
    const end = endRef.current
    if (!open || !hasFooter || !end || typeof IntersectionObserver === 'undefined') { setMore(false); return }
    const observer = new IntersectionObserver(([entry]) => setMore(!entry.isIntersecting))
    observer.observe(end)
    return () => observer.disconnect()
  }, [open, hasFooter])

  return (
    <BottomSheet open={open} onClose={() => { if (!busy) onClose() }} ariaLabel={title} initialFocus="panel">
      <div className="px-6 text-[#17171C] sm:px-7">
        <div className="sticky top-0 z-10 -mx-6 flex items-start gap-3 bg-white px-6 pb-2 pt-1 sm:-mx-7 sm:px-7">
          <h3 className="min-w-0 flex-1 break-words pt-1.5 text-[22px] font-bold leading-tight tracking-[-0.01em]">{title}</h3>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Cerrar" className="-mr-2 flex h-11 w-11 flex-none items-center justify-center rounded-full text-[#3F3F49] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9]">
            <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
        <div className="pb-5">{children}</div>
        {footer && (
          <div className={`sticky bottom-0 z-10 -mx-6 border-t bg-white px-6 pb-4 pt-3 sm:-mx-7 sm:px-7 ${more ? 'border-[#E6E6EB]' : 'border-transparent'}`} data-more={more || undefined}>
            {footer}
          </div>
        )}
        <div ref={endRef} className="h-px" aria-hidden="true" />
      </div>
    </BottomSheet>
  )
}

/** The sheet's one action. Grey until everything it needs is there. */
export function SheetButton({ children, onClick, disabled, danger }: { children: ReactNode; onClick: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex h-[52px] w-full items-center justify-center rounded-full px-6 text-[16.5px] font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${
        disabled ? 'bg-[#ECECF1] text-[#6B6B76]' : danger ? 'bg-[#B01818] text-white focus-visible:ring-[#B01818]' : 'bg-[#6C2BD9] text-white focus-visible:ring-[#6C2BD9]'
      }`}
    >
      {children}
    </button>
  )
}
