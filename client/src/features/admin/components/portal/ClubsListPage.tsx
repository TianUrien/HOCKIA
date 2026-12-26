/** Clubes: the frame its lists share: heading, what was just done, loading and failing. */
import { useEffect, type ReactNode } from 'react'
import { BackTo, PageState } from './PortalParts'

export function ClubsListPage({ title, intro, action, notice, error, ready, failed, retry, testId, children }: { title: string; intro: string; action?: ReactNode; notice: string | null; error: string | null; ready: boolean; failed: boolean; retry: () => void; testId: string; children: ReactNode }) {
  useEffect(() => { document.title = `${title} | Hockia Admin` }, [title])
  return (
    <div className="text-[#17171C]" data-testid={testId}>
      <BackTo to="/admin/world" label="Clubes" />
      <div className="mb-6 flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div className="min-w-0 flex-1 basis-[320px]">
          <h1 className="text-[28px] font-bold leading-tight tracking-[-0.02em] sm:text-[32px]">{title}</h1>
          <p className="mt-1.5 text-[16.5px] text-[#5B5B66]">{intro}</p>
        </div>
        {action}
      </div>
      <p role="status" className={notice ? 'mb-4 rounded-2xl bg-[#F1EAFD] px-5 py-3.5 text-[16px]' : 'sr-only'}>{notice}</p>
      {error && <p role="alert" className="mb-4 rounded-2xl bg-[#FDE4E4] px-5 py-3.5 text-[16px] font-semibold text-[#B01818]">{error}</p>}
      {/* A failed read never leaves an old list as if it were today's. */}
      {!ready || failed ? <PageState failed={failed} retry={retry} /> : <div className="grid grid-cols-1 gap-[18px]">{children}</div>}
    </div>
  )
}
