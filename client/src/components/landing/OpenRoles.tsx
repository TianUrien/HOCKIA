import { Link } from 'react-router-dom'
import { Shield } from 'lucide-react'
import { getImageUrl } from '@/lib/imageUrl'
import { useLandingT } from '@/i18n/ns/landing'
import { roleText, type LandingRole } from '@/lib/landingRoles'

/**
 * Open opportunities as a list: crest, position, club, team and place, start.
 * With a mouse, the row under the pointer stays lit and the others step back.
 * Every row has a minimum height, so the shapes shown while loading take the
 * same space as the real ones.
 */
const ROW = 'grid min-h-[112px] grid-cols-[56px_1fr] items-center gap-x-4 py-5 lg:grid-cols-[72px_1.1fr_1.3fr_1.2fr_96px] lg:gap-x-8'

function Role({ role, onOpen }: { role: LandingRole; onOpen: () => void }) {
  const t = useLandingT()
  const { position, detail, starts } = roleText(role)
  return (
    <li className="border-t border-night-line transition-opacity duration-200 last:border-b motion-reduce:transition-none lg:[@media(hover:hover)]:group-hover/list:opacity-40 lg:[@media(hover:hover)]:hover:!opacity-100">
      <Link
        to={`/opportunities/${role.id}`}
        onClick={onOpen}
        data-testid="open-role"
        className={`${ROW} rounded-lg active:opacity-70 focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-4 focus-visible:ring-offset-night`}
      >
        <span className="flex h-14 w-14 items-center justify-center self-start overflow-hidden rounded-[25%] bg-white p-1.5 lg:h-[72px] lg:w-[72px] lg:self-center">
          {role.crestUrl
            ? <img src={getImageUrl(role.crestUrl, 'avatar-md') ?? undefined} alt="" width={72} height={72} loading="lazy" decoding="async" className="h-full w-full object-contain" />
            : <Shield aria-hidden="true" className="h-7 w-7 text-night" />}
        </span>
        <span className="min-w-0 lg:contents">
          <span className="block font-display text-[28px] font-bold leading-8 tracking-[-0.035em] text-night-ink [overflow-wrap:anywhere] lg:text-[32px] lg:leading-9 xl:text-[44px] xl:leading-[48px]">{position}</span>
          <span className="mt-1 block text-[16px] font-semibold leading-[22px] text-night-ink lg:mt-0 lg:text-[18px] lg:leading-6"><span className="sr-only">{t('open.at')}</span>{role.clubName}</span>
          <span className="block text-[15px] leading-[22px] text-night-muted lg:text-[17px] lg:leading-6">{detail}</span>
          <span className="block text-[15px] leading-[22px] text-night-muted lg:text-right lg:text-[16px]">{starts && <><span className="lg:sr-only">{t('open.starts')}</span>{starts}</>}</span>
        </span>
      </Link>
    </li>
  )
}

/** `roles` null = still loading. */
export default function OpenRoles({ roles, onOpen }: { roles: LandingRole[] | null; onOpen: () => void }) {
  if (!roles) {
    return (
      <div aria-hidden="true" data-testid="roles-loading">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="border-t border-night-line last:border-b">
            <div className={ROW}>
              <span className="h-14 w-14 rounded-[25%] bg-night-raised lg:h-[72px] lg:w-[72px]" />
              <span className="h-8 w-40 rounded-lg bg-night-raised" />
            </div>
          </div>
        ))}
      </div>
    )
  }
  return (
    <ul role="list" className="group/list">
      {roles.map((r) => <Role key={r.id} role={r} onOpen={onOpen} />)}
    </ul>
  )
}
