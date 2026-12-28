import { Link } from 'react-router-dom'

const TABS = [
  { key: 'summary', label: 'Resumen', to: '/admin/opportunities' },
  { key: 'list', label: 'Lista de oportunidades', to: '/admin/opportunities/list' },
] as const

/** The two halves of Oportunidades. */
export function OpportunityTabs({ here }: { here: (typeof TABS)[number]['key'] }) {
  return (
    <nav aria-label="Oportunidades" className="mb-6 flex flex-wrap gap-2.5">
      {TABS.map((tab) => (
        <Link
          key={tab.key} to={tab.to} aria-current={tab.key === here ? 'page' : undefined}
          className={`inline-flex h-11 items-center rounded-full px-5 text-[15.5px] font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9] ${tab.key === here ? 'bg-[#F1EAFD] text-[#6C2BD9]' : 'border border-[#E6E6EB] bg-white text-[#3F3F49]'}`}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  )
}
