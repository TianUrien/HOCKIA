import type { ReactNode } from 'react'
import { Plus } from 'lucide-react'
import { DetailNavBar } from '@/components/ui/DetailNavBar'
import { useProfileT } from '@/i18n/ns/profile'

/**
 * A profile sub-screen on the phone for content that has no screen design of
 * its own yet (Matches officiated, Followers, Products, Posts, Comments): the
 * bar with Back and one title, then the content from the top. It replaces the
 * old dashboard, which showed its header, profile card and tabs first.
 */
export function ProfileLeaf({ title, onBack, trailing, children, testId }: {
  title: string
  onBack: () => void
  trailing?: ReactNode
  children: ReactNode
  testId: string
}) {
  const t = useProfileT()
  return (
    <div className="min-h-screen bg-white pb-28 lg:hidden" data-testid={testId}>
      <div className="sticky top-0 z-20 bg-white pt-[env(safe-area-inset-top)]">
        <DetailNavBar parent={t('profileLeaf.parent')} title={title} onBack={onBack} trailing={trailing} />
      </div>
      <div className="px-4 pt-3">{children}</div>
    </div>
  )
}

/** The one action in a leaf's bar ("Add", "Invite"), with a 44 pt target. */
export function LeafBarAction({ label, onClick, testId }: { label: string; onClick: () => void; testId?: string }) {
  return (
    <button type="button" onClick={onClick} className="flex h-11 items-center gap-1 px-2 text-[15px] font-semibold text-hockia-primary" data-testid={testId}>
      <Plus className="h-[18px] w-[18px]" strokeWidth={2.2} aria-hidden="true" />
      {label}
    </button>
  )
}
