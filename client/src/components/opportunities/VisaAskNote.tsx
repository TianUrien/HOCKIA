import { useAuthStore } from '@/lib/auth'
import { useCountries } from '@/hooks/useCountries'
import { useWorkPermits } from '@/hooks/useWorkPermits'
import { visaAskNote } from '@/lib/visaAsk'
import { Info } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * The neutral note on an application to an opportunity that takes "an EU
 * passport or a visa" (design 2026-12-30): it asks the applicant to say which
 * one they have, or tells them the club can see the permit on their profile.
 * It never blocks. Render it only for such an opportunity: it reads the
 * applicant's own permits, which nobody else needs.
 */
export function VisaAskNote({ vacancy, className }: {
  vacancy: { work_visa_ok?: boolean | null; location_country?: string | null }
  className?: string
}) {
  const profile = useAuthStore((s) => s.profile)
  const { countries } = useCountries()
  // Permits are a player's; if they cannot be read the note shows its first version.
  const { permits } = useWorkPermits(profile?.role === 'player' ? profile.id : null)
  const text = visaAskNote(vacancy, profile, countries, permits)
  if (!text) return null
  return (
    <div className={cn('flex items-start gap-2.5 bg-surface-muted px-3.5 py-3 text-[14px] leading-[19px] text-ink-2', className)} role="note" data-testid="apply-visa-ask">
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-ink-2" strokeWidth={1.8} aria-hidden="true" />
      <p>{text}</p>
    </div>
  )
}
