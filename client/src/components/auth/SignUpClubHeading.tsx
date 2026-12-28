import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AuthHeading } from '@/components/auth/authUi'
import { WorldCrest } from '@/components/world/WorldUi'
import { useWorldT } from '@/i18n/ns/world'
import { qk } from '@/lib/queryKeys'
import { fetchWorldClub } from '@/lib/worldDirectory'

/**
 * "You're registering <club>" and the club's own heading. The usual heading
 * when the club cannot be registered any more, or cannot be read: creating the
 * account works the same.
 */
export default function SignUpClubHeading({ clubId, fallback }: { clubId: string; fallback: ReactNode }) {
  const t = useWorldT()
  const { data, isPending } = useQuery({ queryKey: qk.worldClub(null, clubId), queryFn: () => fetchWorldClub(clubId) })
  const club = data?.club
  if (!isPending && (!club || club.claimed)) return fallback
  return (
    <>
      <div className="mb-6 flex min-h-[68px] items-center gap-3 rounded-[20px] bg-surface-muted px-4 py-3" data-testid="registering-club" aria-busy={!club}>
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] bg-white">
          {club && <WorldCrest src={club.crest} plain />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] leading-5 text-ink-2">{t('registerClub.registering')}</p>
          {club
            ? <p className="break-words text-[17px] font-semibold leading-[22px] text-ink-1">{club.name}</p>
            : <span className="mt-1 block h-4 w-2/3 animate-pulse rounded bg-surface-muted-pressed motion-reduce:animate-none" />}
        </div>
      </div>
      <AuthHeading title={t('registerClub.accountTitle')} subtitle={t('registerClub.accountSubtitle')} />
    </>
  )
}
