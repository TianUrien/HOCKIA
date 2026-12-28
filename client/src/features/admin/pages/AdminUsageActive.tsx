/** Uso > Los que más entran (new admin portal, slice C). Names and counts; nothing anyone wrote. */
import { useState } from 'react'
import { getUsageActive } from '../api/portalApi'
import { MIN_CASES, n } from '../lib/portal'
import { ACTIVE_FILTERS, DETAIL_EXPLAIN as WHY, activeDid, activeList, daysSection, didLine, persons, times, type ActiveData, type ActiveRole } from '../lib/usageDetails'
import { BackToUsage, DataTable, PageState, PersonName, RowBars, TitledCard, Todo, Unread } from '../components/portal/PortalParts'
import { usePortalRead } from '../hooks/usePortalRead'

export function AdminUsageActive() {
  const { data, failed, retry } = usePortalRead(getUsageActive, 'Los que más entran')
  return (
    <div className="text-[#17171C]" data-testid="admin-usage-active">
      <BackToUsage />
      <h1 className="text-[28px] font-bold tracking-[-0.02em] sm:text-[32px]">Los que más entran</h1>
      <p className="mb-5 mt-1.5 text-[16.5px] text-[#5B5B66]">Cuántos días abrió Hockia cada persona, de los últimos 30.</p>
      {data ? <div className="grid grid-cols-1 gap-[18px]"><Days d={data.days} /><People people={data.people} /></div> : <PageState failed={failed} retry={retry} />}
    </div>
  )
}

function Days({ d }: { d: ActiveData['days'] }) {
  if (!d) return <Unread label="Cuánto entran" />
  const card = daysSection(d)
  return (
    <TitledCard label="Cuánto entran" title={card.title} explanation={WHY.days}>
      <p className="mb-2 mt-1 text-[16px] leading-[1.45] text-[#5B5B66]">{card.detail}</p>
      <RowBars fit rows={card.rows} of={d.opened >= MIN_CASES ? d.opened : undefined} />
    </TitledCard>
  )
}

function People({ people }: { people: ActiveData['people'] }) {
  const [role, setRole] = useState<ActiveRole | null>(null)
  if (!people) return <Unread label="Quiénes son" />
  const card = activeList(people, role)
  // Clubs do not apply: with their filter, no column for it.
  const applies = role !== 'club'
  return (
    <TitledCard label="Quiénes son" title={card.title} explanation={WHY.active}>
      <div role="group" aria-label="Ver por rol" className="mt-3.5 flex flex-wrap gap-2.5">
        {ACTIVE_FILTERS.map((f) => (
          <button key={f.label} type="button" onClick={() => setRole(f.key)} aria-pressed={role === f.key}
            className={`inline-flex h-11 items-center rounded-full px-5 text-[15.5px] font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9] ${role === f.key ? 'bg-[#F1EAFD] text-[#6C2BD9]' : 'border border-[#E6E6EB] bg-white text-[#3F3F49]'}`}>{f.label}</button>
        ))}
      </div>
      {card.rows.length > 0 && (
        <DataTable caption={card.title} head={['Nombre', 'Días que entró', ...(applies ? ['Se postuló'] : []), 'Le escribió a']} wideOnly={[2, 3]} rows={card.rows.map((p) => ({
          key: p.id,
          cells: [
            <PersonName key="name" id={p.id} name={p.name} underOnPhone={didLine(p)} />,
            n(p.days), ...(applies ? [<span key="a" className="font-normal">{times(p.applied)}</span>] : []), <span key="w" className="font-normal">{persons(p.wrote_to)}</span>,
          ],
        }))} />
      )}
      <Todo label="Qué hacen" text={activeDid(card.rows, role)} />
    </TitledCard>
  )
}
