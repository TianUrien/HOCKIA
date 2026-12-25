/**
 * Herramientas: where the founder searches, fixes and sends. Links only, no
 * numbers (new admin portal, founder approved 2026-12-24).
 *
 * With ?seccion=<key> it lists the pages of the old portal that belong to a
 * section whose new page is not built yet, so nothing becomes unreachable
 * while the portal is rebuilt slice by slice.
 */
import { useEffect } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { SECTIONS, TOOL_GROUPS, type OldPage } from '../lib/portal'

function Rows({ items }: { items: OldPage[] }) {
  return (
    <div className="rounded-[20px] border border-[#E6E6EB] bg-white px-5 py-2.5 sm:px-6">
      {items.map((item, i) => (
        <Link key={item.path} to={item.path} className={`flex min-h-11 items-center gap-4 py-[15px] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9] ${i > 0 ? 'border-t border-[#ECECF1]' : ''}`}>
          <span className="min-w-0 flex-1">
            <span className="block text-[17px] font-bold text-[#17171C]">{item.label}</span>
            <span className="mt-[3px] block text-[15.5px] text-[#5B5B66]">{item.detail}</span>
          </span>
          <ChevronRight className="h-5 w-5 flex-none text-[#8A8A96]" aria-hidden="true" />
        </Link>
      ))}
    </div>
  )
}

export function AdminSettings() {
  const [params] = useSearchParams()
  // A section whose new page is not built yet, or one that still has pages
  // of the old portal (its new page links here until slice D removes them).
  const section = SECTIONS.find((s) => s.key === params.get('seccion') && (s.to.includes('seccion=') || s.old.length > 0))
  const built = section ? !section.to.includes('seccion=') : false
  const title = section ? section.label : 'Herramientas'

  useEffect(() => { document.title = `${title} | Hockia Admin` }, [title])

  if (section) {
    return (
      <div className="text-[#17171C]" data-testid="admin-section-waiting">
        <h1 className="text-[28px] font-bold tracking-[-0.02em] sm:text-[32px]">{section.label}</h1>
        <p className="mb-6 mt-1.5 text-[16.5px] text-[#5B5B66]">
          {built
            ? 'Las páginas de antes de esta sección. Siguen funcionando igual.'
            : section.old.length > 0
              ? 'La página nueva todavía no está lista. Mientras tanto, estas son las páginas de antes.'
              : 'La página nueva todavía no está lista.'}
        </p>
        {section.old.length > 0 && <Rows items={section.old} />}
      </div>
    )
  }

  return (
    <div className="text-[#17171C]" data-testid="admin-tools">
      <h1 className="text-[28px] font-bold tracking-[-0.02em] sm:text-[32px]">Herramientas</h1>
      <p className="mb-6 mt-1.5 text-[16.5px] text-[#5B5B66]">Para buscar, corregir y enviar. Aquí no hay métricas.</p>
      {TOOL_GROUPS.map((group, i) => (
        <div key={group.title}>
          <h2 className={`mb-3.5 text-xl font-bold tracking-[-0.01em] ${i === 0 ? '' : 'mt-7'}`}>{group.title}</h2>
          <Rows items={group.items} />
        </div>
      ))}
    </div>
  )
}
