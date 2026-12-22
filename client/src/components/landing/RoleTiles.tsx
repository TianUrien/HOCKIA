import { useLandingT } from '@/i18n/ns/landing'
import { EDGE } from './Row'
import { roleAnchor, ROLES, type Role } from './roles'

/**
 * Five doors, one per role, each with its object of the game (3D, made in
 * Blender for this page; the cards are the umpires' real ones: green triangle,
 * yellow square, red circle). Each leads to that role's banner further down.
 */
export default function RoleTiles({ onOpen }: { onOpen: (role: Role) => void }) {
  const t = useLandingT()
  return (
    <nav aria-label={t('tiles.label')}>
      <ul role="list" className={`flex gap-2.5 overflow-x-auto [scrollbar-width:none] lg:grid lg:grid-cols-5 lg:gap-5 [&::-webkit-scrollbar]:hidden ${EDGE}`}>
        {ROLES.map((role) => (
          <li key={role} className="w-[104px] shrink-0 lg:w-auto">
            <a
              href={`#${roleAnchor(role)}`}
              onClick={() => onOpen(role)}
              className="group/tile flex h-full flex-col items-center rounded-[22px] bg-surface-muted px-2 pb-3 pt-1.5 text-center transition-colors duration-200 hover:bg-surface-muted-pressed focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary lg:h-[112px] lg:flex-row lg:justify-between lg:rounded-[28px] lg:py-0 lg:pl-5 lg:pr-1 xl:pl-6 xl:pr-2 lg:text-left"
            >
              <span className="order-2 text-[14px] font-semibold leading-[18px] text-ink-1 lg:order-none lg:font-display lg:text-[clamp(18px,1.6vw,23px)] lg:font-bold lg:leading-[1.1] lg:tracking-[-0.025em]">{t(`tiles.${role}`)}</span>
              <img src={`/landing/role-${role}.webp`} alt="" width={132} height={132} decoding="async" className="h-[76px] w-[76px] transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-safe:[@media(hover:hover)]:group-hover/tile:-rotate-6 motion-safe:[@media(hover:hover)]:group-hover/tile:scale-110 lg:h-[88px] lg:w-[88px] xl:h-[108px] xl:w-[108px]" />
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}
