/** Dónde está cada cosa: the same list as the search, by section (founder approved 2026-12-28). */
import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { Card } from '../components/portal/PortalParts'
import { SECTIONS } from '../lib/portal'
import { MAP_NAME, PLACES, placeState } from '../lib/portalMap'

/** The menu's order, down each column. */
const COLUMNS = [SECTIONS.slice(0, 3), SECTIONS.slice(3, 6), SECTIONS.slice(6)]

export function AdminMap() {
  useEffect(() => { document.title = `${MAP_NAME} | Hockia Admin` }, [])
  return (
    <div className="text-[#17171C]" data-testid="admin-map">
      <h1 className="text-[28px] font-bold tracking-[-0.02em] sm:text-[32px]">{MAP_NAME}</h1>
      <p className="mb-6 mt-1.5 text-[16.5px] text-[#5B5B66]">Lo principal del portal. Toca para ir directo. El resto aparece en el buscador.</p>
      <div className="grid grid-cols-1 items-start gap-[18px] lg:grid-cols-3">
        {COLUMNS.map((sections) => (
          <div key={sections[0].key} className="grid min-w-0 grid-cols-1 gap-[18px]">
            {sections.map((section) => (
              <Card key={section.key} className="!pb-2">
                <h2 className="pb-2.5 text-xl font-bold tracking-[-0.01em]">{section.label}</h2>
                <ul>
                  {PLACES.filter((p) => p.section === section.key && !p.searchOnly).map((place) => (
                    <li key={place.name} className="border-t border-[#ECECF1]">
                      <Link to={place.to} state={placeState(place)} className="flex min-h-[46px] items-center gap-3 py-2.5 text-[16.5px] leading-snug focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9]">
                        <span className="min-w-0 flex-1">{place.name}</span>
                        <ChevronRight className="h-5 w-5 flex-none text-[#8A8A96]" aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </Card>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
