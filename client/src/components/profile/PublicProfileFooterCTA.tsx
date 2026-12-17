import { Link } from 'react-router-dom'
import { useAuthStore } from '@/lib/auth'
import { useProfileT } from '@/i18n/ns/profile'
import { cn } from '@/lib/utils'

/**
 * Anon-only footer CTA shown at the bottom of public profile pages.
 *
 * Renders nothing if the viewer is logged in — the footer is meant to
 * convert external visitors who arrived from a WhatsApp/email/LinkedIn
 * share, not to nag existing users on their own profile.
 *
 * On the phone a profile keeps its Connect / Message bar fixed at the bottom:
 * the card sits in the space the page leaves for it and ends above it.
 * `aboveActionBar` is false on a page with no such bar (a brand not found).
 */
export default function PublicProfileFooterCTA({ aboveActionBar = true }: { aboveActionBar?: boolean }) {
  const user = useAuthStore((s) => s.user)
  const t = useProfileT()
  if (user) return null

  return (
    <div
      data-testid="public-profile-footer-cta"
      className={cn('mx-auto max-w-3xl px-4 pb-10 lg:mt-10 lg:pb-14', aboveActionBar ? 'max-lg:-mt-[calc(84px+env(safe-area-inset-bottom))] max-lg:pb-[calc(96px+env(safe-area-inset-bottom))]' : 'mt-10')}
    >
      <div className="rounded-card border border-line bg-white p-6 text-center shadow-card">
        <h2 className="text-[20px] font-semibold leading-6 text-ink-1">{t('publicProfileFooterCTA.title')}</h2>
        <p className="mx-auto mt-2 max-w-md text-body text-ink-2">{t('publicProfileFooterCTA.body')}</p>
        <Link
          to="/signup"
          className="mt-5 inline-flex h-[52px] items-center justify-center rounded-full bg-hockia-primary px-8 text-[16px] font-semibold text-white active:scale-[0.97]"
        >
          {t('publicProfileFooterCTA.signUp')}
        </Link>
      </div>
    </div>
  )
}
