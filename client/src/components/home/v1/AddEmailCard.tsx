import { Suspense, useEffect, useState, type ReactNode } from 'react'
import { Mail } from 'lucide-react'
import { SquircleBox } from './primitives'
import { useAccountEmail } from '@/hooks/useAccountEmail'
import { useAuthStore } from '@/lib/auth'
import { isEmailPostponed, postponeEmail } from '@/lib/accountEmail'
import { recordNextStepImpression, trackNextStepAction } from '@/lib/homeInstrumentation'
import { hapticLight } from '@/lib/haptics'
import { lazyWithRetry } from '@/lib/lazyWithRetry'
import { useHomeT } from '@/i18n/ns/home'

const AddEmailSheet = lazyWithRetry(() => import('@/components/settings/AddEmailSheet'))

/**
 * Home, only for a member without an email (founder 2026-12-25): nothing we
 * send reaches them. The other next steps live in Activity, where this one
 * stays, last, after "Not now". `children` is Home's next question: one at a time.
 */
export default function AddEmailCard({ children }: { children?: ReactNode }) {
  const t = useHomeT()
  const userId = useAuthStore((s) => s.user?.id ?? '')
  const { missing, pending } = useAccountEmail()
  const [later, setLater] = useState(() => isEmailPostponed(userId))
  const [open, setOpen] = useState(false)
  const shown = missing && !later
  useEffect(() => { if (shown) recordNextStepImpression('email') }, [shown])
  if (!shown) return <>{children}</>

  const { title, subtitle, cta } = pending
    ? { title: t('nextStep.emailPending.title'), subtitle: t('nextStep.emailPending.subtitle', { email: pending }), cta: t('nextStep.emailPending.cta') }
    : { title: t('nextStep.email.title'), subtitle: t('nextStep.email.subtitle'), cta: t('nextStep.email.cta') }
  return (
    <section aria-label={t('nextStep.ariaLabel')} className="px-4 pt-3" data-testid="home-add-email">
      <SquircleBox className="bg-gradient-to-r from-hockia-primary to-[#3e1696]">
        <button
          type="button"
          onClick={() => { void hapticLight(); trackNextStepAction('email', 'open', 'home_v1'); setOpen(true) }}
          aria-label={t('nextStep.stepAriaWithSubtitle', { title, subtitle, cta })}
          className="flex w-full items-center gap-3 py-4 pl-3.5 pr-3 text-left transition-transform duration-300 ease-[cubic-bezier(0.34,1.36,0.64,1)] active:scale-[0.97]"
        >
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-dashed border-white/50 bg-white/15">
            <Mail className="h-6 w-6 text-white" strokeWidth={1.8} aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 text-body font-semibold text-white">{title}</span>
            <span className="line-clamp-3 break-words text-secondary text-white/75">{subtitle}</span>
          </span>
          <span className="flex h-11 min-w-[58px] shrink-0 items-center justify-center rounded-full bg-white px-4 text-[14px] font-semibold text-hockia-primary">{cta}</span>
        </button>
      </SquircleBox>
      {open && <Suspense fallback={null}><AddEmailSheet open surface="home" onClose={() => setOpen(false)} onNotNow={() => { trackNextStepAction('email', 'dismiss', 'home_v1'); postponeEmail(userId); setLater(true) }} /></Suspense>}
    </section>
  )
}
